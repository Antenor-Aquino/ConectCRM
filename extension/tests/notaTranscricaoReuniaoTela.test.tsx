// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/ai", () => ({
  loadAiSettings: async () => ({ provider: "gemini" }),
  aiConfigured: () => true,
  aiGenerate: async () =>
    JSON.stringify({ titulo: "Pendências", resumo: "Ok.", proximaReuniao: { data: "2026-12-15", hora: "10:00", assunto: "Retorno", tipo: "Reunião" } }),
}));
vi.mock("../src/rpc/client", () => ({
  call: async (m: string) => (m === "activityTypes.list" ? [{ id: "t2", name: "Reunião", is_meeting: 1 }] : m === "cards.get" ? { id: "c1", title: "FACESF" } : null),
}));

import { MeetingTranscriptButton } from "../src/dashboard/ui/MeetingTranscriptButton";

afterEach(cleanup);
// jsdom não tem Blob.text() (o Chrome tem).
if (!Blob.prototype.text)
  Blob.prototype.text = function (this: Blob) {
    return new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsText(this);
    });
  };

describe("botão Transcrição de reunião", () => {
  it("escolher o arquivo devolve o resumo e a atividade da próxima reunião", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    render(<MeetingTranscriptButton cardId="c1" onDone={onDone} onError={onError} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    const input = document.querySelector("[data-meeting-input]") as HTMLInputElement;
    const file = new File(["Juliana: vamos falar de novo dia 15 às 10h para o retorno das pendências."], "reuniao.txt", { type: "text/plain" });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(onError.mock.calls.filter((c) => c[0])).toEqual([]);
    expect(onDone).toHaveBeenCalledTimes(1);
    const r = onDone.mock.calls[0]![0];
    expect(r.text).toContain("Resumo executivo da reunião — Pendências");
    expect(r.file.name).toBe("reuniao.txt");
    expect(r.activity).toMatchObject({ typeId: "t2", title: "Retorno", timeGiven: true });
  });
});
