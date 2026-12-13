// Exportar uma nota em PDF (A4), com o texto selecionável: títulos, parágrafos,
// negrito/itálico/sublinhado, marca-texto, links, listas, citação, tabela,
// linha divisória, imagens do GED e os gráficos/fluxos (SVG) do resumo de
// reunião. Vídeos viram o link. Usa a fonte padrão do PDF (Helvetica).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { Note } from "../db/notes";
import { formatDateTime } from "./format";
import { isRichNote, plainToHtml, richHtml } from "./richNote";
import { sanitizeNoteHtml } from "./richSanitize";

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  mark?: boolean;
  link?: string;
}
export type Block =
  | { kind: "p" | "h2" | "h3" | "quote"; runs: Run[]; center?: boolean }
  | { kind: "li"; runs: Run[]; depth: number; marker: string }
  | { kind: "img"; src: string | null; docId: string | null; alt: string }
  | { kind: "table"; rows: { header: boolean; cells: Run[][] }[] }
  | { kind: "hr" }
  | { kind: "video"; url: string };

// ---------- HTML → blocos ----------

function inlineRuns(node: Node, style: Omit<Run, "text"> = {}, out: Run[] = []): Run[] {
  for (const c of [...node.childNodes]) {
    if (c.nodeType === Node.TEXT_NODE) {
      const t = (c.textContent ?? "").replace(/\s+/g, " ");
      if (t) out.push({ text: t, ...style });
      continue;
    }
    if (c.nodeType !== Node.ELEMENT_NODE) continue;
    const el = c as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") out.push({ text: "\n", ...style });
    else if (tag === "img" || tag === "iframe") continue;
    else {
      const next = { ...style };
      if (tag === "strong" || tag === "b") next.bold = true;
      if (tag === "em" || tag === "i") next.italic = true;
      if (tag === "u") next.underline = true;
      if (tag === "mark") next.mark = true;
      if (tag === "a") {
        next.link = el.getAttribute("href") ?? undefined;
        next.underline = true;
      }
      inlineRuns(el, next, out);
    }
  }
  return out;
}

const trimRuns = (runs: Run[]): Run[] => {
  const r = runs.map((x) => ({ ...x }));
  if (r[0]) r[0].text = r[0].text.replace(/^ +/, "");
  if (r.length) r[r.length - 1]!.text = r[r.length - 1]!.text.replace(/ +$/, "");
  return r.filter((x) => x.text);
};

/** HTML da nota → blocos para o PDF. */
export function noteBlocks(html: string): Block[] {
  const dom = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const out: Block[] = [];
  const imgsIn = (el: Element) =>
    [...el.querySelectorAll("img")].forEach((img) => out.push({ kind: "img", src: img.getAttribute("src"), docId: img.getAttribute("data-doc-id"), alt: img.getAttribute("alt") ?? "" }));
  const videosIn = (el: Element) => [...el.querySelectorAll("iframe")].forEach((f) => out.push({ kind: "video", url: f.getAttribute("src") ?? "" }));
  const para = (el: Element, kind: "p" | "h2" | "h3" | "quote") => {
    const runs = trimRuns(inlineRuns(el));
    if (runs.length) out.push({ kind, runs, center: (el.getAttribute("style") ?? "").includes("center") });
    imgsIn(el);
    videosIn(el);
  };
  const list = (el: Element, depth: number) => {
    const ordered = el.tagName.toLowerCase() === "ol";
    [...el.children].forEach((li, i) => {
      if (li.tagName.toLowerCase() !== "li") return;
      const own = document.createElement("div");
      for (const c of [...li.childNodes]) if (!(c.nodeType === Node.ELEMENT_NODE && /^(ul|ol)$/i.test((c as Element).tagName))) own.appendChild(c.cloneNode(true));
      out.push({ kind: "li", runs: trimRuns(inlineRuns(own)), depth, marker: ordered ? `${i + 1}.` : depth % 2 ? "–" : "•" });
      imgsIn(own);
      for (const sub of [...li.children]) if (/^(ul|ol)$/i.test(sub.tagName)) list(sub, depth + 1);
    });
  };
  const walk = (parent: Element, quote = false) => {
    for (const c of [...parent.childNodes]) {
      if (c.nodeType === Node.TEXT_NODE) {
        const t = (c.textContent ?? "").trim();
        if (t) out.push({ kind: quote ? "quote" : "p", runs: [{ text: t }] });
        continue;
      }
      if (c.nodeType !== Node.ELEMENT_NODE) continue;
      const el = c as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === "p" || tag === "pre") para(el, quote ? "quote" : "p");
      else if (tag === "h1" || tag === "h2") para(el, "h2");
      else if (/^h[3-6]$/.test(tag)) para(el, "h3");
      else if (tag === "ul" || tag === "ol") list(el, 0);
      else if (tag === "blockquote") walk(el, true);
      else if (tag === "hr") out.push({ kind: "hr" });
      else if (tag === "img") out.push({ kind: "img", src: el.getAttribute("src"), docId: el.getAttribute("data-doc-id"), alt: el.getAttribute("alt") ?? "" });
      else if (tag === "iframe") out.push({ kind: "video", url: el.getAttribute("src") ?? "" });
      else if (tag === "table") {
        const rows = [...el.querySelectorAll("tr")].map((tr) => {
          const cells = [...tr.children].filter((x) => /^(td|th)$/i.test(x.tagName));
          return { header: cells.length > 0 && cells.every((x) => x.tagName.toLowerCase() === "th"), cells: cells.map((x) => trimRuns(inlineRuns(x))) };
        });
        if (rows.length) out.push({ kind: "table", rows });
      } else walk(el, quote);
    }
  };
  walk(dom.body);
  return out;
}

// ---------- Desenho ----------

/** Imagem pronta para o PDF (PNG ou JPEG). */
export type LoadedImage = { bytes: Uint8Array; type: "png" | "jpg" };
export type ImageLoader = (b: Extract<Block, { kind: "img" }>) => Promise<LoadedImage | null>;

const A4: [number, number] = [595.28, 841.89];
const M = 48;
const GRAY = rgb(0.4, 0.43, 0.47);
const TEXT = rgb(0.06, 0.09, 0.16);
const LINK = rgb(0.21, 0.25, 0.96);
const BRAND = rgb(0.27, 0.37, 1);
const REPLACE: Record<string, string> = { "→": "->", "←": "<-", "⇒": "=>", "✓": "v", "✔": "v", "☐": "[ ]", "☑": "[x]", "−": "-", " ": " ", "​": "" };

interface Fonts {
  r: PDFFont;
  b: PDFFont;
  i: PDFFont;
  bi: PDFFont;
}

/** Arquivos da fonte do PDF (Inter: normal, negrito, itálico, negrito itálico). */
export type FontFiles = { r: Uint8Array; b: Uint8Array; i: Uint8Array; bi: Uint8Array };

export async function buildNotePdf(
  note: Pick<Note, "body" | "created_at">,
  opts: { title?: string | null; author?: string | null },
  loadImage: ImageLoader,
  fonts?: FontFiles | null,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Nota${opts.title ? ` — ${opts.title}` : ""}`);
  pdf.setProducer("ConectCRM");
  // Inter (a fonte do CRM), embutida só com as letras usadas; sem ela, a padrão do PDF (Helvetica).
  let f: Fonts;
  let charset: Set<number> | null = null;
  if (fonts) {
    pdf.registerFontkit(fontkit);
    f = {
      r: await pdf.embedFont(fonts.r, { subset: true }),
      b: await pdf.embedFont(fonts.b, { subset: true }),
      i: await pdf.embedFont(fonts.i, { subset: true }),
      bi: await pdf.embedFont(fonts.bi, { subset: true }),
    };
    charset = new Set(f.r.getCharacterSet());
  } else
    f = {
      r: await pdf.embedFont(StandardFonts.Helvetica),
      b: await pdf.embedFont(StandardFonts.HelveticaBold),
      i: await pdf.embedFont(StandardFonts.HelveticaOblique),
      bi: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
    };
  const ok = new Map<string, boolean>();
  /** Só caracteres que a fonte tem (o resto vira equivalente ou some: emoji, por exemplo). */
  const safe = (t: string) =>
    [...t]
      .map((ch) => {
        if (REPLACE[ch] !== undefined) return REPLACE[ch];
        let good = ok.get(ch);
        if (good === undefined) {
          if (charset) good = charset.has(ch.codePointAt(0)!);
          else
            try {
              f.r.encodeText(ch);
              good = true;
            } catch {
              good = false;
            }
          ok.set(ch, good);
        }
        return good ? ch : "";
      })
      .join("");
  const fontOf = (r: Run) => (r.bold && r.italic ? f.bi : r.bold ? f.b : r.italic ? f.i : f.r);

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - M;
  const W = A4[0] - 2 * M;
  const newPage = () => {
    page = pdf.addPage(A4);
    y = A4[1] - M;
  };
  const need = (h: number) => {
    if (y - h < M + 20) newPage();
  };

  /** Quebra as runs em linhas de até `width`. */
  type Seg = Run & { w: number; font: PDFFont };
  const layout = (runs: Run[], size: number, width: number, force?: Partial<Run>): Seg[][] => {
    const lines: Seg[][] = [[]];
    let lineW = 0;
    const push = (seg: Seg) => {
      lines[lines.length - 1]!.push(seg);
      lineW += seg.w;
    };
    for (const run0 of runs) {
      const run = { ...run0, ...force };
      const font = fontOf(run);
      for (const part of safe(run.text).split(/(\n| +)/)) {
        if (!part) continue;
        if (part === "\n") {
          lines.push([]);
          lineW = 0;
          continue;
        }
        const isSpace = /^ +$/.test(part);
        if (isSpace && lineW === 0) continue;
        let w = font.widthOfTextAtSize(part, size);
        if (!isSpace && lineW + w > width && lineW > 0) {
          // tira o espaço do fim da linha
          const cur = lines[lines.length - 1]!;
          if (cur.length && /^ +$/.test(cur[cur.length - 1]!.text)) cur.pop();
          lines.push([]);
          lineW = 0;
        }
        if (!isSpace && w > width) {
          // palavra maior que a linha: quebra por caracteres
          let chunk = "";
          for (const ch of part) {
            if (font.widthOfTextAtSize(chunk + ch, size) > width && chunk) {
              push({ ...run, text: chunk, w: font.widthOfTextAtSize(chunk, size), font });
              lines.push([]);
              lineW = 0;
              chunk = "";
            }
            chunk += ch;
          }
          if (chunk) push({ ...run, text: chunk, w: font.widthOfTextAtSize(chunk, size), font });
          continue;
        }
        w = font.widthOfTextAtSize(part, size);
        push({ ...run, text: part, w, font });
      }
    }
    return lines.filter((l, i) => l.length || i < lines.length - 1);
  };
  const drawLine = (segs: Seg[], x: number, baseY: number, size: number, color = TEXT) => {
    // Primeiro o marca-texto da linha inteira, depois o texto (senão o fundo de uma palavra cobre a anterior).
    let mx = x;
    for (const s of segs) {
      if (s.mark) page.drawRectangle({ x: mx, y: baseY - size * 0.28, width: s.w, height: size * 1.2, color: rgb(0.996, 0.94, 0.54) });
      mx += s.w;
    }
    let cx = x;
    for (const s of segs) {
      page.drawText(s.text, { x: cx, y: baseY, size, font: s.font, color: s.link ? LINK : color });
      if (s.underline && s.text.trim()) page.drawLine({ start: { x: cx, y: baseY - 1.5 }, end: { x: cx + s.w, y: baseY - 1.5 }, thickness: 0.5, color: s.link ? LINK : color });
      cx += s.w;
    }
  };
  const paragraph = (runs: Run[], size: number, lh: number, x: number, width: number, o: { center?: boolean; color?: ReturnType<typeof rgb>; force?: Partial<Run> } = {}) => {
    for (const line of layout(runs, size, width, o.force)) {
      need(lh);
      const lw = line.reduce((n, s) => n + s.w, 0);
      drawLine(line, o.center ? x + (width - lw) / 2 : x, y - size, size, o.color);
      y -= lh;
    }
  };

  // Cabeçalho
  if (opts.title) paragraph([{ text: opts.title, bold: true }], 15, 19, M, W);
  paragraph([{ text: `Nota de ${formatDateTime(note.created_at)}${opts.author ? ` · ${opts.author}` : ""}` }], 9, 13, M, W, { color: GRAY });
  y -= 4;
  page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 1, color: BRAND });
  y -= 14;

  const html = isRichNote(note.body) ? sanitizeNoteHtml(richHtml(note.body)) : plainToHtml(note.body);
  for (const b of noteBlocks(html)) {
    if (b.kind === "p") {
      paragraph(b.runs, 10.5, 15, M, W, { center: b.center });
      y -= 4;
    } else if (b.kind === "h2") {
      y -= 8;
      need(40);
      paragraph(b.runs, 15, 20, M, W, { force: { bold: true }, center: b.center });
      y -= 4;
    } else if (b.kind === "h3") {
      y -= 6;
      need(36);
      paragraph(b.runs, 12.5, 17, M, W, { force: { bold: true }, center: b.center });
      y -= 2;
    } else if (b.kind === "quote") {
      const top = y;
      const startPage = page;
      paragraph(b.runs, 10.5, 15, M + 12, W - 16, { color: rgb(0.2, 0.25, 0.33) });
      if (page === startPage) page.drawRectangle({ x: M, y: y + 3, width: 3, height: top - y - 3, color: BRAND });
      y -= 6;
    } else if (b.kind === "li") {
      const indent = 14 + b.depth * 16;
      const markW = f.r.widthOfTextAtSize(b.marker, 10.5) + 5;
      need(15);
      page.drawText(safe(b.marker), { x: M + indent - markW, y: y - 10.5, size: 10.5, font: f.r, color: TEXT });
      paragraph(b.runs.length ? b.runs : [{ text: " " }], 10.5, 15, M + indent, W - indent);
      y -= 1;
    } else if (b.kind === "hr") {
      need(14);
      y -= 6;
      page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.6, color: rgb(0.85, 0.86, 0.89) });
      y -= 8;
    } else if (b.kind === "video") {
      paragraph([{ text: "Vídeo: " , bold: true }, { text: b.url.replace("youtube-nocookie.com/embed/", "youtube.com/watch?v="), link: b.url, underline: true }], 10.5, 15, M, W);
      y -= 4;
    } else if (b.kind === "img") {
      const img = await loadImage(b).catch(() => null);
      if (!img) {
        paragraph([{ text: `[imagem${b.alt ? `: ${b.alt}` : ""}]`, italic: true }], 9.5, 14, M, W, { color: GRAY });
        continue;
      }
      let emb: PDFImage;
      try {
        emb = img.type === "png" ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
      } catch {
        continue;
      }
      const scale = Math.min(1, W / emb.width, 360 / emb.height);
      const w = emb.width * scale;
      const h = emb.height * scale;
      need(h + 8);
      y -= 4;
      page.drawImage(emb, { x: M, y: y - h, width: w, height: h });
      y -= h + 8;
    } else if (b.kind === "table") {
      const cols = Math.max(...b.rows.map((r) => r.cells.length));
      // Coluna "#" (só números) fica estreita; as outras dividem o resto.
      const narrow = b.rows.every((r, i) => (r.header && i === 0) || /^\d{1,3}$/.test((r.cells[0] ?? []).map((x) => x.text).join("").trim()));
      const firstW = narrow && cols > 1 ? 26 : W / cols;
      const colW = (c: number) => (c === 0 ? firstW : (W - firstW) / Math.max(1, cols - 1));
      const size = 9.5;
      const lh = 12.5;
      y -= 2;
      const all = b.rows.map((row) => {
        const laid = Array.from({ length: cols }, (_, c) => layout(row.cells[c] ?? [], size, colW(c) - 8, row.header ? { bold: true } : undefined));
        return { row, laid, h: Math.max(...laid.map((l) => l.length)) * lh + 8 };
      });
      for (const [ri, { row, laid, h }] of all.entries()) {
        // Cabeçalho não fica sozinho no fim da página: vai junto com a 1ª linha.
        need(row.header && all[ri + 1] ? h + all[ri + 1]!.h : h);
        let x = M;
        for (let c = 0; c < cols; c++) {
          page.drawRectangle({ x, y: y - h, width: colW(c), height: h, borderColor: rgb(0.82, 0.84, 0.87), borderWidth: 0.6, color: row.header ? rgb(0.95, 0.96, 0.97) : undefined });
          laid[c]!.forEach((line, k) => drawLine(line, x + 4, y - 4 - size - k * lh + 1, size));
          x += colW(c);
        }
        y -= h;
      }
      y -= 8;
    }
  }

  // Rodapé com página
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const t = `${opts.title ? `${safe(opts.title).slice(0, 80)} · ` : ""}página ${i + 1} de ${pages.length}`;
    p.drawText(t, { x: M, y: 24, size: 8, font: f.r, color: GRAY });
  });
  return pdf.save();
}

// ---------- No navegador: imagens e download ----------

/** PNG/JPEG direto; SVG, WebP, GIF etc. viram PNG num canvas. */
async function toPdfImage(blob: Blob): Promise<LoadedImage | null> {
  if (blob.type === "image/png") return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "png" };
  if (blob.type === "image/jpeg") return { bytes: new Uint8Array(await blob.arrayBuffer()), type: "jpg" };
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("imagem"));
      i.src = url;
    });
    const scale = blob.type === "image/svg+xml" ? 2 : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 600) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 300) * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
    return png ? { bytes: new Uint8Array(await png.arrayBuffer()), type: "png" } : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Inter (latin: inclui os acentos do português), servida junto com a extensão. */
async function loadPdfFonts(): Promise<FontFiles> {
  const [r, b, i, bi] = await Promise.all(
    [
      import("@fontsource/inter/files/inter-latin-400-normal.woff?url"),
      import("@fontsource/inter/files/inter-latin-700-normal.woff?url"),
      import("@fontsource/inter/files/inter-latin-400-italic.woff?url"),
      import("@fontsource/inter/files/inter-latin-700-italic.woff?url"),
    ].map(async (m) => new Uint8Array(await (await fetch((await m).default)).arrayBuffer())),
  );
  return { r: r!, b: b!, i: i!, bi: bi! };
}

export async function exportNotePdf(note: Note, opts: { title?: string | null; author?: string | null }): Promise<void> {
  const { fetchVersion } = await import("./documentFiles");
  const fonts = await loadPdfFonts().catch(() => null);
  const byId = new Map(note.documents.map((d) => [d.id, d]));
  const bytes = await buildNotePdf(note, opts, async (b) => {
    if (b.docId) {
      const d = byId.get(b.docId);
      return d ? toPdfImage((await fetchVersion(d.version_id, "inline")).blob) : null;
    }
    if (b.src?.startsWith("data:")) return toPdfImage(await (await fetch(b.src)).blob());
    return null;
  }, fonts);
  const stamp = formatDateTime(note.created_at).replace(/[/:]/g, "-").replace(/\s+/g, " ");
  const name = `Nota${opts.title ? ` - ${opts.title}` : ""} - ${stamp}`.replace(/[\\/:*?"<>|]/g, "-").slice(0, 150);
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.pdf` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
