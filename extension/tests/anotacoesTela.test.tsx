// @vitest-environment jsdom
// Anotações: criar nota e lista pela caixa "Criar uma nota…", fixar, cor, marcadores, arquivar e abrir para editar.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { annotationsMock } from "./fixtures/annotationsMock";

let mock = annotationsMock();
vi.mock("../src/rpc/client", () => ({ call: (m: string, p: unknown) => mock.call(m, p), DATA_CHANGED_EVENT: "data-changed", TRASH_EVENT: "trash" }));
vi.mock("../src/lib/documentFiles", () => ({ createDocumentsFrom: vi.fn(), fetchVersion: vi.fn(async () => ({ blob: new Blob() })) }));

import { AnnotationsView } from "../src/dashboard/annotations/AnnotationsView";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const q = (sel: string) => document.querySelector(sel) as HTMLElement;
const qa = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[];

beforeEach(() => {
  mock = annotationsMock({
    labels: [{ id: "l1", name: "PowerCubus" }],
    annotations: [
      { id: "a1", title: "Wagner Interelos", body: "PowerCubus", labels: [{ id: "l1", name: "PowerCubus" }] },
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
});
