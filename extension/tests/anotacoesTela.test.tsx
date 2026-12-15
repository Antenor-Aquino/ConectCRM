// @vitest-environment jsdom
// Anotações: criar nota e lista pela caixa "Criar uma nota…", fixar, cor, marcadores, arquivar e abrir para editar.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { annotationsMock } from "./fixtures/annotationsMock";

let mock = annotationsMock();
vi.mock("../src/rpc/client", () => ({ call: (m: string, p: unknown) => mock.call(m, p), DATA_CHANGED_EVENT: "data-changed", TRASH_EVENT: "trash" }));
vi.mock("../src/lib/documentFiles", () => ({ createDocumentsFrom: vi.fn(), fetchVersion: vi.fn(async () => ({ blob: new Blob() })) }));

import { AnnotationsView } from "../src/dashboard/annotations/AnnotationsView";

// Botão "Gravar áudio" lê a configuração da IA no chrome.storage.
(globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const q = (sel: string) => document.querySelector(sel) as HTMLElement;
const qa = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[];

beforeEach(() => {
  mock = annotationsMock({
    labels: [{ id: "l1", name: "PowerCubus" }],
    annotations: [
      { id: "a1", title: "Wagner Interelos", body: "PowerCubus", labels: [{ id: "l1", name: "PowerCubus", color: null }] },
      { id: "a2", title: "Pendências ClaudiaCRM", kind: "list", color: "blossom", items: [{ id: "i1", text: "Contrato", done: 0, position: 0 }, { id: "i2", text: "Freshdesk", done: 1, position: 1 }] },
    ],
  });
});
afterEach(cleanup);

describe("Anotações (tela)", () => {
  it("cria nota de texto e lista; clicar fora salva", async () => {
    render(<AnnotationsView />);
    await settle();
    expect(qa("[data-annotation]").map((e) => e.dataset.annotation)).toEqual(["Wagner Interelos", "Pendências ClaudiaCRM"]);
    // Texto
    fireEvent.click(q("[data-annotation-new]"));
    fireEvent.change(q("[data-annotation-title]"), { target: { value: "Anotações Gerais" } });
    fireEvent.change(q("[data-annotation-body]"), { target: { value: "Ver com Nilza o contrato" } });
    fireEvent.mouseDown(document.body);
    await settle();
    expect(mock.list.find((a) => a.title === "Anotações Gerais")).toMatchObject({ body: "Ver com Nilza o contrato", kind: "text" });
    expect(qa("[data-annotation]")[0]!.dataset.annotation).toBe("Anotações Gerais");
    // Lista: Enter cria o próximo item
    fireEvent.click(q("[data-annotation-new-list]"));
    await settle();
    fireEvent.change(q("[data-annotation-title]"), { target: { value: "Escolas Prospectar" } });
    const first = q("[data-annotation-checklist] textarea") as HTMLTextAreaElement;
    fireEvent.change(first, { target: { value: "Fadelito" } });
    fireEvent.keyDown(first, { key: "Enter" });
    await settle();
    const rows = qa("[data-annotation-checklist] textarea") as HTMLTextAreaElement[];
    expect(rows).toHaveLength(2);
    fireEvent.change(rows[1]!, { target: { value: "Raízes Educação" } });
    fireEvent.click(q("[data-annotation-close]"));
    await settle();
    expect(mock.list.find((a) => a.title === "Escolas Prospectar")!.items.map((i) => i.text)).toEqual(["Fadelito", "Raízes Educação"]);
    // Vazia não salva
    const before = mock.list.length;
    fireEvent.click(q("[data-annotation-new]"));
    fireEvent.click(q("[data-annotation-close]"));
    await settle();
    expect(mock.list).toHaveLength(before);
  });

  it("fixar, cor, concluir item no cartão, arquivar e editar pela janela", async () => {
    render(<AnnotationsView />);
    await settle();
    const card = (t: string) => qa("[data-annotation]").find((e) => e.dataset.annotation === t)!;
    fireEvent.click(card("Pendências ClaudiaCRM").querySelector("[data-annotation-card-pin]")!);
    await settle();
    expect(screen.getByText("Fixadas")).toBeTruthy();
    expect(qa("[data-annotation]")[0]!.dataset.annotation).toBe("Pendências ClaudiaCRM");
    // Concluir "Contrato" direto no cartão
    fireEvent.click(screen.getByLabelText("Concluir Contrato"));
    await settle();
    expect(mock.list.find((a) => a.id === "a2")!.items.every((i) => i.done)).toBe(true);
    // Cor pela paleta do cartão
    fireEvent.click(card("Wagner Interelos").querySelector('[title="Cor de fundo"]')!);
    fireEvent.click(q('[data-annotation-color="sage"]'));
    await settle();
    expect(mock.list.find((a) => a.id === "a1")!.color).toBe("sage");
    // Abrir e editar o título
    fireEvent.click(screen.getByText("Wagner Interelos"));
    await settle();
    fireEvent.change(q("[data-annotation-modal] [data-annotation-title]"), { target: { value: "Wagner Interelos - ligar" } });
    fireEvent.click(q("[data-annotation-modal] [data-annotation-close]"));
    await settle();
    expect(mock.list.find((a) => a.id === "a1")!.title).toBe("Wagner Interelos - ligar");
    // Arquivar some das Notas e aparece no Arquivo
    fireEvent.click(card("Wagner Interelos - ligar").querySelector("[data-annotation-card-archive]")!);
    await settle();
    expect(qa("[data-annotation]").map((e) => e.dataset.annotation)).toEqual(["Pendências ClaudiaCRM"]);
    fireEvent.click(q('[data-annotation-side="Arquivo"]'));
    await settle();
    expect(qa("[data-annotation]").map((e) => e.dataset.annotation)).toEqual(["Wagner Interelos - ligar"]);
    // Marcador na lateral
    fireEvent.click(q('[data-annotation-side="PowerCubus"]'));
    await settle();
    expect(qa("[data-annotation]").map((e) => e.dataset.annotation)).toEqual(["Wagner Interelos - ligar"]);
  });

  it("fase 2: lembrete pelo atalho, chip no cartão e mandar a lista para o To Do", async () => {
    render(<AnnotationsView />);
    await settle();
    fireEvent.click(screen.getByText("Pendências ClaudiaCRM"));
    await settle();
    fireEvent.click(q("[data-annotation-modal] [data-annotation-remind-btn]"));
    fireEvent.click(q('[data-annotation-reminder-whatsapp]'));
    fireEvent.click(screen.getByText(/^Amanhã · 08:00$/));
    expect(q("[data-annotation-modal] [data-annotation-remind-chip]").textContent).toMatch(/Amanhã, 08:00 · WhatsApp/);
    fireEvent.click(q("[data-annotation-modal] [data-annotation-close]"));
    await settle();
    const saved = mock.list.find((a) => a.id === "a2")!;
    expect(new Date(saved.remind_at!).getHours()).toBe(8);
    expect(saved.remind_whatsapp).toBe(1);
    expect(q('[data-annotation="Pendências ClaudiaCRM"] [data-annotation-card-chips]').textContent).toContain("Amanhã, 08:00");
    // Mandar os itens abertos para o To Do (um por item).
    fireEvent.click(screen.getByText("Pendências ClaudiaCRM"));
    await settle();
    fireEvent.click(q('[data-annotation-modal] [title="Mais"]'));
    fireEvent.click(screen.getByText("Mandar itens para o To Do"));
    await settle();
    expect(mock.calls.filter((c) => c.method === "todo.taskCreate").map((c) => (c.params as { title: string }).title)).toEqual(["Contrato"]);
    expect(q("[data-annotation-notice]").textContent).toContain("1 tarefa criada no To Do");
  });

  it("fase 2: na aba do cartão, a nota nova já nasce ligada ao cartão", async () => {
    render(<AnnotationsView embedded={{ dealId: "c9", dealTitle: "Colégio Sagrado", pipelineId: "p1" }} />);
    await settle();
    expect(q("[data-annotations-empty]").textContent).toContain("ligadas a este cartão");
    fireEvent.click(q("[data-annotation-new]"));
    expect(q('[data-annotation-link-chip="deal"]').textContent).toContain("Colégio Sagrado");
    fireEvent.change(q("[data-annotation-body]"), { target: { value: "Ligar para o Fábio" } });
    fireEvent.click(q("[data-annotation-close]"));
    await settle();
    expect(mock.list.find((a) => a.body === "Ligar para o Fábio")).toMatchObject({ deal_id: "c9" });
    expect(qa("[data-annotation]")).toHaveLength(1);
  });
  it("Editar marcadores: o nome digitado é salvo com Enter, com o botão Criar e ao clicar em Concluído", async () => {
    render(<AnnotationsView />);
    await settle();
    const open = async () => {
      fireEvent.click(screen.getByText("Editar marcadores"));
      await settle();
    };
    await open();
    fireEvent.change(q("[data-annotation-label-new]"), { target: { value: "Perseus" } });
    fireEvent.keyDown(q("[data-annotation-label-new]"), { key: "Enter" });
    await settle();
    fireEvent.change(q("[data-annotation-label-new]"), { target: { value: "ClaudiaCRM" } });
    fireEvent.click(q("[data-annotation-label-create]"));
    await settle();
    // Digita e clica direto em Concluído (antes, perdia o nome).
    fireEvent.change(q("[data-annotation-label-new]"), { target: { value: "Stepple" } });
    fireEvent.click(q("[data-annotation-labels-done]"));
    await settle();
    expect(mock.labels.map((l) => l.name)).toEqual(["PowerCubus", "Perseus", "ClaudiaCRM", "Stepple"]);
    expect(document.querySelector("[data-annotation-labels-modal]")).toBeNull();
    // O marcador aparece na lista da esquerda.
    expect(screen.getByText("Stepple")).toBeTruthy();
  });
  it("cor do marcador: escolhida em Editar marcadores, aparece no menu e no marcador do cartão", async () => {
    render(<AnnotationsView />);
    await settle();
    fireEvent.click(screen.getByText("Editar marcadores"));
    await settle();
    fireEvent.click(q('[data-annotation-label-color-btn="PowerCubus"]'));
    fireEvent.click(q('[data-annotation-label-palette] [data-annotation-label-color="blue"]'));
    await settle();
    expect(mock.labels[0]!.color).toBe("blue");
    fireEvent.click(q("[data-annotation-labels-done]"));
    await settle();
    const side = q('[data-annotation-side="PowerCubus"]');
    expect(side.querySelector("[data-annotation-side-color]")!.getAttribute("data-annotation-side-color")).toBe("#2563eb");
    expect((side.querySelector("span.flex-1") as HTMLElement).style.color).toBe("rgb(37, 99, 235)");
    expect(q('[data-annotation-chip="PowerCubus"]').style.color).toBe("rgb(37, 99, 235)");
    // Sem cor de novo.
    fireEvent.click(screen.getByText("Editar marcadores"));
    await settle();
    fireEvent.click(q('[data-annotation-label-color-btn="PowerCubus"]'));
    fireEvent.click(q('[data-annotation-label-color="none"]'));
    await settle();
    expect(mock.labels[0]!.color).toBeNull();
  });
});
