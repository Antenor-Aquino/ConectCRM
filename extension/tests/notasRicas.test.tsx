// @vitest-environment jsdom
// Notas com texto rico: formato, limpeza do HTML, resumo de reunião rico e PDF.
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { htmlToText, isRichNote, noteBodyText, noteInlineDocIds, plainToHtml, RICH_PREFIX } from "../src/lib/richNote";
import { sanitizeNoteHtml } from "../src/lib/richSanitize";
import { labeled, panoramaSvg, parseSummary, stepsFlowSvg, summaryHtml } from "../src/lib/meetingSummary";
import { readFileSync } from "node:fs";
import { buildNotePdf, noteBlocks } from "../src/lib/notePdf";
import { PDFDocument, PDFName } from "pdf-lib";
import { typeRich } from "./fixtures/richEditor";

const calls: { method: string; params: unknown }[] = [];
let notes: unknown[] = [];
vi.mock("../src/rpc/client", () => ({
  call: vi.fn(async (method: string, params: unknown) => {
    calls.push({ method, params });
    if (method === "notes.list") return notes;
    return undefined;
  }),
  DATA_CHANGED_EVENT: "data-changed",
  TRASH_EVENT: "trash",
}));
(globalThis as unknown as { chrome?: unknown }).chrome ??= { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };

import { NotesPanel } from "../src/dashboard/ui/NotesPanel";

afterEach(cleanup);

describe("formato da nota rica", () => {
  it("texto simples → HTML (links e imagens do GED) e HTML → texto", () => {
    const html = plainToHtml("Ligar para a Rozi\nhttps://exemplo.com/x\n\n[imagem:doc-1]\nFim <b>");
    expect(html).toBe('<p>Ligar para a Rozi<br><a href="https://exemplo.com/x">https://exemplo.com/x</a></p><img data-doc-id="doc-1" alt="imagem"><p><br>Fim &lt;b&gt;</p>');
    const body = `${RICH_PREFIX}<h2>Reunião</h2><p><strong>Pauta:</strong> contrato &amp; boletos</p><ul><li><p>Item 1</p></li></ul><img data-doc-id="doc-2"><table><tr><td>a</td><td>b</td></tr></table>`;
    expect(isRichNote(body)).toBe(true);
    expect(noteBodyText(body)).toBe("Reunião\nPauta: contrato & boletos\n- Item 1\n[imagem]a | b |");
    expect(noteInlineDocIds(body)).toEqual(["doc-2"]);
    expect(noteInlineDocIds("texto [imagem:x] e [imagem:y]")).toEqual(["x", "y"]);
    expect(htmlToText("<p>a</p><p>b</p>")).toBe("a\nb");
  });

  it("limpeza: tira script e eventos; mantém GED, gráficos (data:image) e vídeo do YouTube", () => {
    const out = sanitizeNoteHtml(
      '<p onclick="x()">oi<script>alert(1)</script></p><img src="https://mal.com/a.png" data-doc-id="d1"><img src="data:image/svg+xml;base64,PHN2Zy8+"><iframe src="https://www.youtube-nocookie.com/embed/abc"></iframe><iframe src="https://mal.com/x"></iframe><a href="https://ok.com">ok</a>',
    );
    expect(out).not.toMatch(/script|onclick|mal\.com/);
    expect(out).toContain('data-doc-id="d1"');
    expect(out).toContain("data:image/svg+xml;base64");
    expect(out).toContain("youtube-nocookie.com/embed/abc");
    expect(out).toContain('target="_blank"');
  });
});

const answer = JSON.stringify({
  titulo: "Pendências da FACESF",
  participantes: ["Antenor", "Juliana"],
  resumo: "Revisamos os tickets.",
  clima: "tenso",
  climaMotivo: "Cliente cobrou retorno atrasado",
  decisoes: ["Migração: concluir até dezembro"],
  pontosRelevantes: ["Turmas: configuradas"],
  pontosAtencao: ["Relatório do vestibular: atrasado"],
  demandas: ["Relatório de inscritos"],
  proximosPassos: [
    { acao: "Planilhas: validar com o Camilo", responsavel: "Antenor", prazo: "2026-12-10" },
    { acao: "Fechamento: cobrar as notas", responsavel: "Carlos", prazo: null },
    { acao: "Histórico: reabrir o ticket", responsavel: "Juliana", prazo: null },
  ],
  devolutivas: ["Retorno sobre a migração"],
  reclamacoes: ["Sem retorno há um mês"],
  sugestoes: [],
  proximaReuniao: { data: "2026-12-15", hora: "14:30", assunto: "Retorno" },
});

describe("resumo de reunião rico", () => {
  it("títulos, rótulos em negrito, atenção marcada, tabela, gráfico e fluxo", () => {
    const s = parseSummary(answer);
    const html = summaryHtml(s, "reuniao.txt");
    expect(html).toContain("<h2>Resumo executivo — Pendências da FACESF</h2>");
    expect(html).toContain("<blockquote><p>Revisamos os tickets.</p></blockquote>");
    expect(html).toContain("<strong>Clima da reunião:</strong> Tenso — Cliente cobrou retorno atrasado");
    expect(html).toContain("<mark><strong>Relatório do vestibular:</strong> atrasado</mark>");
    expect(html).toContain("<h3>Próximos passos</h3><table>");
    expect(html).toContain("<td><p><strong>Planilhas:</strong> validar com o Camilo</p></td><td><p>Antenor</p></td><td><p>2026-12-10</p></td>");
    expect((html.match(/data:image\/svg\+xml;base64/g) ?? []).length).toBe(2);
    expect(html).not.toContain("<h3>Sugestões</h3>");
    expect(html).toContain("<mark><strong>Próxima reunião:</strong> 15/12/2026 às 14:30 — Retorno</mark>");
    expect(panoramaSvg(s)).toContain("Clima da reunião");
    expect(stepsFlowSvg(s)).toContain("Fluxo dos próximos passos");
    // Passa pela limpeza sem perder nada importante.
    const clean = sanitizeNoteHtml(html);
    expect(clean).toContain("<table>");
    expect((clean.match(/data:image\/svg\+xml;base64/g) ?? []).length).toBe(2);
  });
});

describe("rótulos com markdown da IA", () => {
  it("**Rótulo:** detalhe vira negrito, sem os asteriscos", () => {
    expect(labeled("**Atraso da migração:** o cliente aguardava retorno")).toBe("<strong>Atraso da migração:</strong> o cliente aguardava retorno");
    expect(labeled("**Prazo dos arquivos**: link por 3 dias")).toBe("<strong>Prazo dos arquivos:</strong> link por 3 dias");
    expect(labeled("Perseus Pay: reenviar para o **Ziel**")).toBe("<strong>Perseus Pay:</strong> reenviar para o <strong>Ziel</strong>");
    expect(labeled("Sem rótulo **solto")).toBe("Sem rótulo solto");
    // Notas já salvas com os asteriscos aparecem com negrito.
    expect(noteBodyText(`${RICH_PREFIX}<li><mark>**Atraso:** o cliente</mark></li>`)).toBe("- Atraso: o cliente");
  });
});

describe("PDF da nota", () => {
  it("com a fonte Inter embutida (acentos ok; emoji some)", async () => {
    const dir = "../node_modules/@fontsource/inter/files/";
    const f = (n: string) => new Uint8Array(readFileSync(`${dir}inter-latin-${n}.woff`));
    const fonts = { r: f("400-normal"), b: f("700-normal"), i: f("400-italic"), bi: f("700-italic") };
    const bytes = await buildNotePdf(
      { body: `${RICH_PREFIX}<h2>Ação e migração</h2><p><mark><strong>Prazo dos arquivos:</strong> o link fica 3 dias</mark> 😀 → fim</p>`, created_at: "2026-12-07T10:00:00Z" },
      { title: "FACESF" },
      async () => null,
      fonts,
    );
    const doc = await PDFDocument.load(bytes);
    const fontNames = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => (o as unknown as { get?: (k: PDFName) => unknown }).get?.(PDFName.of("BaseFont"))?.toString())
      .filter(Boolean) as string[];
    expect(fontNames.some((n) => /Inter/.test(n))).toBe(true);
    expect(fontNames.some((n) => /Helvetica/.test(n))).toBe(false);
    expect(doc.getPageCount()).toBe(1);
  });

  it("monta os blocos e gera um PDF válido (com imagem e tabela)", async () => {
    const html = summaryHtml(parseSummary(answer), "reuniao.txt");
    const blocks = noteBlocks(html);
    expect(blocks.map((b) => b.kind)).toContain("table");
    expect(blocks.filter((b) => b.kind === "img")).toHaveLength(2);
    expect(blocks.find((b) => b.kind === "h2")).toBeTruthy();
    // PNG 1x1.
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const bytes = await buildNotePdf({ body: `${RICH_PREFIX}${html}<p>Emoji 😀 e seta → fim</p>`, created_at: "2026-12-07T10:00:00Z" }, { title: "FACESF", author: "Antenor" }, async () => ({ bytes: png, type: "png" }));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);
    // Nota antiga (texto simples) também exporta.
    const plain = await buildNotePdf({ body: "Linha 1\n[imagem:x]\nLinha 2", created_at: "2026-12-07T10:00:00Z" }, {}, async () => null);
    expect(plain.length).toBeGreaterThan(500);
  });
});

describe("notas no cartão (tela)", () => {
  it("salva como texto rico; mostra formatado; tem o botão de PDF", async () => {
    notes = [{ id: "n1", body: `${RICH_PREFIX}<h2>Título</h2><p><strong>Importante</strong> e normal</p>`, pinned: 0, created_at: "2026-12-07T10:00:00Z", created_by: null, updated_at: "2026-12-07T10:00:00Z", edited_at: null, documents: [] }];
    render(<NotesPanel entityType="deal" entityId="c1" title="FACESF" />);
    await waitFor(() => expect(document.querySelector("[data-note-rich-view] h2")?.textContent).toBe("Título"));
    expect(document.querySelector("[data-note-rich-view] strong")?.textContent).toBe("Importante");
    expect(document.querySelector("[data-note-pdf]")).toBeTruthy();
    expect(document.querySelector("[data-rich-toolbar]")).toBeTruthy();
    typeRich("Nova nota com <strong>negrito</strong>");
    await act(async () => fireEvent.click(document.querySelector("[data-note-save]")!));
    await waitFor(() => expect(calls.some((c) => c.method === "notes.add")).toBe(true));
    const body = (calls.find((c) => c.method === "notes.add")!.params as { body: string }).body;
    expect(body).toBe(`${RICH_PREFIX}<p>Nova nota com <strong>negrito</strong></p>`);
  });
});
