// @vitest-environment jsdom
// "Melhorar com IA" no editor de notas: prompt, limpeza da resposta, mídias
// preservadas e a janela de sugestão (Substituir / Refazer / Cancelar).
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanImproved, improveNote, improvePrompt, protectMedia, restoreMedia } from "../src/lib/noteImprove";
import { richText, typeRich } from "./fixtures/richEditor";

const gen = vi.fn<(ai: unknown, prompt: string) => Promise<string>>();
vi.mock("../src/lib/ai", async (orig) => ({
  ...(await orig<typeof import("../src/lib/ai")>()),
  loadAiSettings: async () => ({ provider: "claude", apiKey: "x" }),
  aiConfigured: () => true,
  aiGenerate: (ai: unknown, prompt: string) => gen(ai, prompt),
}));
vi.mock("../src/rpc/client", () => ({
  call: vi.fn(async (method: string) => (method === "notes.list" ? [] : undefined)),
  DATA_CHANGED_EVENT: "data-changed",
  TRASH_EVENT: "trash",
}));
(globalThis as unknown as { chrome?: unknown }).chrome ??= { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };

import { NotesPanel } from "../src/dashboard/ui/NotesPanel";

afterEach(() => {
  cleanup();
  gen.mockReset();
});

describe("melhorar texto com IA (funções)", () => {
  it("imagens e vídeos não vão para a IA e voltam no lugar (ou no fim)", () => {
    const html = '<p>Antes</p><img data-doc-id="d1"><p>Meio</p><div data-youtube-video=""><iframe src="https://youtube.com/x"></iframe></div>';
    const p = protectMedia(html);
    expect(p.html).toBe("<p>Antes</p>[[MIDIA_1]]<p>Meio</p>[[MIDIA_2]]");
    expect(restoreMedia(p.html, p.media)).toBe(html);
    expect(restoreMedia("<p>Só texto</p>[[MIDIA_2]]", p.media)).toBe('<p>Só texto</p><div data-youtube-video=""><iframe src="https://youtube.com/x"></iframe></div><img data-doc-id="d1">');
  });

  it("prompt: corrigir × melhorar, pedido do usuário e versão anterior", () => {
    expect(improvePrompt("<p>x</p>", "corrigir")).toMatch(/CORRIJA/);
    const p = improvePrompt("<p>x</p>", "melhorar", { previous: "<p>v1</p>", instruction: "mais curto" });
    expect(p).toMatch(/MELHORE/);
    expect(p).toMatch(/Pedido do usuário para esta versão: mais curto/);
    expect(p).toMatch(/DIFERENTE/);
    expect(p).toContain("<p>v1</p>");
    expect(improvePrompt("<p>x</p>", "melhorar")).not.toMatch(/DIFERENTE/);
  });

  it("limpa a resposta: cercas, <body>, texto puro e negrito em markdown", () => {
    expect(cleanImproved("```html\n<body><p>Oi</p></body>\n```")).toBe("<p>Oi</p>");
    expect(cleanImproved("Linha 1\nLinha 2\n\n**Fim** <ok>")).toBe("<p>Linha 1<br>Linha 2</p><p><strong>Fim</strong> &lt;ok&gt;</p>");
  });

  it("improveNote junta tudo e recusa resposta vazia", async () => {
    const fake = vi.fn(async (_ai: unknown, prompt: string) => (prompt.includes("[[MIDIA_1]]") ? "<p>Texto bom</p>[[MIDIA_1]]" : ""));
    const out = await improveNote({} as never, '<p>texto ruim</p><img data-doc-id="d1">', "corrigir", {}, fake as never);
    expect(out).toBe('<p>Texto bom</p><img data-doc-id="d1">');
    await expect(improveNote({} as never, "<p>x</p>", "corrigir", {}, (async () => "```\n```") as never)).rejects.toThrow(/não devolveu texto/);
  });
});

describe("melhorar texto com IA (tela)", () => {
  it("mostra a sugestão; Refazer pede outra versão; Substituir troca o texto", async () => {
    render(<NotesPanel entityType="deal" entityId="c1" title="FACESF" />);
    await waitFor(() => expect(document.querySelector("[data-rich-improve]")).toBeTruthy());
    typeRich("reuniao com o cliente foi otima");
    gen.mockResolvedValueOnce("<p>Reunião com o cliente foi <strong>ótima</strong>.</p>");
    await act(async () => fireEvent.click(document.querySelector("[data-rich-improve]")!));
    await waitFor(() => expect(document.querySelector("[data-improve-suggestion]")?.textContent).toBe("Reunião com o cliente foi ótima."));
    expect(gen.mock.calls[0]![1]).toMatch(/MELHORE/);
    expect(gen.mock.calls[0]![1]).toContain("reuniao com o cliente foi otima");
    // O texto da nota ainda não mudou.
    expect(richText()).toBe("reuniao com o cliente foi otima");

    // Refazer com um pedido: a IA recebe a versão anterior e o pedido.
    gen.mockResolvedValueOnce("<p>A reunião com o cliente foi excelente.</p>");
    fireEvent.change(document.querySelector("[data-improve-instruction]")!, { target: { value: "mais formal" } });
    await act(async () => fireEvent.click(document.querySelector("[data-improve-redo]")!));
    await waitFor(() => expect(document.querySelector("[data-improve-suggestion]")?.textContent).toBe("A reunião com o cliente foi excelente."));
    expect(gen.mock.calls[1]![1]).toMatch(/DIFERENTE/);
    expect(gen.mock.calls[1]![1]).toContain("mais formal");
    expect(gen.mock.calls[1]![1]).toContain("<strong>ótima</strong>");

    // Só corrigir o português.
    gen.mockResolvedValueOnce("<p>Reunião com o cliente foi ótima</p>");
    await act(async () => fireEvent.click(document.querySelector('[data-improve-mode="corrigir"]')!));
    await waitFor(() => expect(document.querySelector("[data-improve-suggestion]")?.textContent).toBe("Reunião com o cliente foi ótima"));
    expect(gen.mock.calls[2]![1]).toMatch(/CORRIJA/);

    await act(async () => fireEvent.click(document.querySelector("[data-improve-apply]")!));
    expect(document.querySelector("[data-improve-dialog]")).toBeNull();
    expect(richText()).toBe("Reunião com o cliente foi ótima");
  });

  it("Cancelar fecha sem mexer no texto; nota vazia não chama a IA", async () => {
    render(<NotesPanel entityType="deal" entityId="c1" title="FACESF" />);
    await waitFor(() => expect(document.querySelector("[data-rich-improve]")).toBeTruthy());
    await act(async () => fireEvent.click(document.querySelector("[data-rich-improve]")!));
    expect(gen).not.toHaveBeenCalled();
    expect(document.body.textContent).toMatch(/Escreva o texto da nota/);

    typeRich("texto original");
    gen.mockResolvedValueOnce("<p>Texto novo</p>");
    await act(async () => fireEvent.click(document.querySelector("[data-rich-improve]")!));
    await waitFor(() => expect(document.querySelector("[data-improve-suggestion]")).toBeTruthy());
    const cancel = [...document.querySelectorAll("[data-improve-dialog] button")].find((b) => b.textContent === "Cancelar")!;
    await act(async () => fireEvent.click(cancel));
    expect(document.querySelector("[data-improve-dialog]")).toBeNull();
    expect(richText()).toBe("texto original");
  });
});
