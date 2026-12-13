// Notas com texto rico (HTML): guardadas com o prefixo RICH_PREFIX. Notas
// antigas são texto simples com marcadores "[imagem:<documento>]". Este
// arquivo não usa DOM (também roda no banco/worker): só converte e limpa.
export const RICH_PREFIX = "<!--rich-->";

export const isRichNote = (body: string | null | undefined): boolean => !!body && body.startsWith(RICH_PREFIX);

/** Negrito em markdown que a IA deixou no texto ("**Rótulo:**") vira negrito de verdade. */
export const fixMarkdownBold = (html: string): string => html.replace(/\*\*([^*<>]{1,120}?)\*\*/g, "<strong>$1</strong>");

/** HTML da nota rica (sem o prefixo). */
export const richHtml = (body: string): string => (isRichNote(body) ? fixMarkdownBold(body.slice(RICH_PREFIX.length)) : body);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]}'"])/g;

/** Texto simples (com marcadores de imagem) → HTML: parágrafos, links e imagens do GED. */
export function plainToHtml(text: string): string {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return blocks
    .map((b) => {
      const parts = b.split(/(\[imagem:[\w-]+\])/);
      const html = parts
        .map((p) => {
          const m = p.match(/^\[imagem:([\w-]+)\]$/);
          if (m) return `</p><img data-doc-id="${m[1]}" alt="imagem"><p>`;
          return esc(p).replace(URL_RE, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, "<br>");
        })
        .join("");
      return `<p>${html}</p>`.replace(/<p>(<br>)*<\/p>/g, "");
    })
    .join("");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML → texto (histórico, busca, Copiloto, copiar): blocos viram linhas; imagem vira "[imagem]". */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<img[^>]*>/gi, "[imagem]")
    .replace(/<iframe[^>]*src="([^"]*)"[^>]*>[\s\S]*?<\/iframe>/gi, "[vídeo: $1]")
    .replace(/<\/p>\s*<\/li>/gi, "</li>")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h[1-6]|li|blockquote|tr|div|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m),
    )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texto de qualquer nota (rica ou simples). */
export function noteBodyText(body: string): string {
  return isRichNote(body) ? htmlToText(richHtml(body)) : body;
}

/** Atividade a partir da nota: 1ª linha com texto = título; o resto = descrição. */
export function noteToActivity(body: string): { title: string; description: string } {
  const lines = noteBodyText(body)
    .replace(/\[imagem(:[\w-]+)?\]/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""));
  const i = lines.findIndex((l) => l.trim());
  if (i < 0) return { title: "", description: "" };
  return { title: lines[i]!.trim().replace(/^[-•]\s+/, ""), description: lines.slice(i + 1).join("\n").trim() };
}

/** Documentos do GED mostrados dentro do texto (imagens). */
export function noteInlineDocIds(body: string): string[] {
  const re = isRichNote(body) ? /data-doc-id="([\w-]+)"/g : /\[imagem:([\w-]+)\]/g;
  return [...new Set([...body.matchAll(re)].map((m) => m[1]!))];
}
