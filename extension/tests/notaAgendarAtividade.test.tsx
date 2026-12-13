// @vitest-environment jsdom
// Botão "Agendar atividade" da nota: título = 1ª linha; descrição = o resto; tipo padrão Tarefa.
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteToActivity, RICH_PREFIX } from "../src/lib/richNote";

const requests: unknown[] = [];
vi.mock("../src/dashboard/tasks/TaskModal", () => ({
  TaskModal: ({ request, onSaved }: { request: unknown; onSaved: () => void }) => {
    requests.push(request);
    return (
      <button type="button" data-fake-task-save onClick={onSaved}>
        salvar
      </button>
    );
  },
}));
let notes: unknown[] = [];
vi.mock("../src/rpc/client", () => ({
  call: vi.fn(async (method: string) => (method === "notes.list" ? notes : undefined)),
  DATA_CHANGED_EVENT: "data-changed",
  TRASH_EVENT: "trash",
}));
(globalThis as unknown as { chrome?: unknown }).chrome ??= { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } } };

import { NotesPanel } from "../src/dashboard/ui/NotesPanel";

afterEach(() => {
  cleanup();
  requests.length = 0;
});

const note = (id: string, body: string) => ({ id, body, pinned: 0, created_at: "2026-12-08T20:52:00Z", created_by: null, updated_at: "2026-12-08T20:52:00Z", edited_at: null, documents: [] });

describe("agendar atividade a partir da nota", () => {
  it("1ª linha com texto vira título; o resto, descrição (texto simples e rico)", () => {
    expect(noteToActivity("Ver com Gabriela a distribuição das turmas\nTotal de 34 turmas\n\nCabo Frio e Araruama")).toEqual({
      title: "Ver com Gabriela a distribuição das turmas",
      description: "Total de 34 turmas\n\nCabo Frio e Araruama",
    });
    expect(noteToActivity(`${RICH_PREFIX}<p>Ligar para a Rozi</p><p><strong>Total de 34 turmas</strong></p><ul><li><p>Cabo Frio</p></li></ul>`)).toEqual({
      title: "Ligar para a Rozi",
      description: "Total de 34 turmas\n- Cabo Frio",
    });
    expect(noteToActivity("\n\n  Só o título  ")).toEqual({ title: "Só o título", description: "" });
    expect(noteToActivity(`${RICH_PREFIX}<img data-doc-id="d1"><p>Depois da imagem</p>`)).toEqual({ title: "Depois da imagem", description: "" });
  });

  it("no cartão: abre a atividade vinculada ao cartão, preenchida; no contato e na organização, vinculada a eles", async () => {
    notes = [note("n1", `${RICH_PREFIX}<p>Ver com Gabriela a distribuição das turmas entre as unidades Cabo Frio e Araruama</p><p><strong>Total de 34 turmas</strong></p>`)];
    render(<NotesPanel entityType="deal" entityId="c1" title="FACESF" />);
    await waitFor(() => expect(document.querySelector("[data-note-schedule]")).toBeTruthy());
    await act(async () => fireEvent.click(document.querySelector("[data-note-schedule]")!));
    await waitFor(() => expect(requests.length).toBeGreaterThan(0));
    expect(requests.at(-1)).toEqual({
      dealId: "c1",
      fromNote: { title: "Ver com Gabriela a distribuição das turmas entre as unidades Cabo Frio e Araruama", description: "Total de 34 turmas" },
    });
    await act(async () => fireEvent.click(document.querySelector("[data-fake-task-save]")!));
    expect(document.querySelector("[data-fake-task-save]")).toBeNull();
    cleanup();

    notes = [note("n2", "Retornar ligação\nfalar do contrato")];
    render(<NotesPanel entityType="person" entityId="p1" />);
    await waitFor(() => expect(document.querySelector("[data-note-schedule]")).toBeTruthy());
    await act(async () => fireEvent.click(document.querySelector("[data-note-schedule]")!));
    await waitFor(() => expect(requests.at(-1)).toEqual({ personId: "p1", fromNote: { title: "Retornar ligação", description: "falar do contrato" } }));
    cleanup();

    render(<NotesPanel entityType="organization" entityId="o1" />);
    await waitFor(() => expect(document.querySelector("[data-note-schedule]")).toBeTruthy());
    await act(async () => fireEvent.click(document.querySelector("[data-note-schedule]")!));
    await waitFor(() => expect(requests.at(-1)).toMatchObject({ organizationId: "o1" }));
  });

  it("nota de atividade não tem o botão", async () => {
    notes = [note("n3", "Nota da atividade")];
    render(<NotesPanel entityType="activity" entityId="a1" />);
    await waitFor(() => expect(document.querySelector("[data-note-copy]")).toBeTruthy());
    expect(document.querySelector("[data-note-schedule]")).toBeNull();
  });
});
