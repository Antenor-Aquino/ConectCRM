import { describe, expect, it } from "vitest";
import { cleanTranscript, meetingContextLabel, nextMeetingActivity, parseSummary, readTranscript, summarizeMeeting, summaryNote, summaryPrompt } from "../src/lib/meetingSummary";
import type { AiSettings } from "../src/lib/ai";

const answer = JSON.stringify({
  titulo: "Pendências da FACESF",
  participantes: ["Antenor", "Juliana"],
  resumo: "Revisamos os tickets abertos e o uso da plataforma.",
  pontosRelevantes: ["Turmas do vestibular configuradas"],
  pontosAtencao: ["Relatório do vestibular atrasado"],
  demandas: ["Relatório de inscritos por curso"],
  proximosPassos: [{ acao: "Enviar o relatório", responsavel: "Antenor", prazo: "sexta" }, "Revisar o acesso da Juliana"],
  devolutivas: ["Responder sobre o RTM"],
  reclamacoes: ["Sistema lento"],
  sugestoes: [],
  proximaReuniao: { data: "2026-12-15", hora: "14:30", duracaoMin: null, assunto: "Retorno das pendências da FACESF", tipo: "reuniao" },
});
const types = [
  { id: "t1", name: "Tarefa", is_meeting: 0 },
  { id: "t2", name: "Reunião", is_meeting: 1 },
];

describe("nota a partir da transcrição de reunião", () => {
  it("legenda VTT/SRT vira só as falas", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Juliana>Bom dia</v>\n\n2\n00:00:03.500 --> 00:00:05.000\nBom dia\n\n3\n00:00:05,000 --> 00:00:08,000\nVamos ver os tickets";
    expect(cleanTranscript(vtt)).toBe("Bom dia\nVamos ver os tickets");
  });

  it("resumo executivo com todas as seções e a próxima reunião", () => {
    const s = parseSummary(`Aqui está:\n${answer}`);
    const note = summaryNote(s, "reuniao-facesf.txt");
    expect(note).toContain("Resumo executivo da reunião — Pendências da FACESF");
    for (const t of ["Pontos relevantes:", "Pontos de atenção:", "Demandas levantadas:", "Próximos passos:", "Devolutivas", "Reclamações:"]) expect(note).toContain(t);
    expect(note).not.toContain("Sugestões:"); // vazia não aparece
    expect(note).toContain("- Enviar o relatório — responsável: Antenor — prazo: sexta");
    expect(note).toContain("Próxima reunião: 15/12/2026 às 14:30 — Retorno das pendências da FACESF");
  });

  it("próxima reunião vira atividade (tipo reunião, data e hora); sem data, nenhuma", () => {
    const a = nextMeetingActivity(parseSummary(answer), types)!;
    expect(a).toMatchObject({ typeId: "t2", title: "Retorno das pendências da FACESF", timeGiven: true, durationMin: 60, whatsapp: false });
    expect([a.when.getFullYear(), a.when.getMonth(), a.when.getDate(), a.when.getHours(), a.when.getMinutes()]).toEqual([2026, 11, 15, 14, 30]);
    const sem = parseSummary(JSON.stringify({ titulo: "X", proximaReuniao: null }));
    expect(nextMeetingActivity(sem, types)).toBeNull();
    expect(summaryNote(sem, "a.txt")).toContain("não ficou data combinada");
    expect(() => parseSummary("sem json")).toThrow(/não devolveu/);
  });

  it("lê o arquivo, monta o pedido com a data de hoje e o cartão", async () => {
    const f = new File(["Juliana: precisamos do relatório até sexta. Antenor: combinado, nos falamos dia 15 às 14h30."], "reuniao.txt", { type: "text/plain" });
    const { text } = await readTranscript(f);
    expect(text).toContain("relatório");
    await expect(readTranscript(new File(["  "], "vazio.txt"))).rejects.toThrow(/vazio/);
    await expect(readTranscript(new File(["x"], "audio.mp3"))).rejects.toThrow(/texto/);
    expect(summaryPrompt(text, { cardTitle: "FACESF", typeNames: ["Reunião"], fileName: "reuniao.txt" }, new Date(2026, 11, 7))).toContain("Hoje é segunda-feira, 2026-12-07");
    let prompt = "";
    const s = await summarizeMeeting({} as AiSettings, text, { cardTitle: "FACESF", typeNames: ["Reunião"], fileName: "reuniao.txt" }, async (_a, p) => {
      prompt = p;
      return answer;
    });
    expect(prompt).toContain("Negócio/cartão: FACESF.");
    expect(s.proximaReuniao?.data).toBe("2026-12-15");
  });

  it("o contexto da reunião orienta o prompt; sem contexto o prompt fica como era", () => {
    const base = { cardTitle: "FACESF", typeNames: ["Reunião"], fileName: "r.txt" };
    const sem = summaryPrompt("texto", base);
    expect(sem).not.toContain("Contexto informado");
    const canc = summaryPrompt("texto", { ...base, context: { key: "cancelamento" } });
    expect(canc).toContain("Contexto informado por quem registrou: Cancelamento.");
    expect(canc).toContain("tentativas de retenção");
    const outro = summaryPrompt("texto", { ...base, context: { key: "outro", details: "reunião com o contador" } });
    expect(outro).toContain("Contexto informado por quem registrou: reunião com o contador.");
    expect(meetingContextLabel({ key: "vendas", details: " primeira visita " })).toBe("Vendas — primeira visita");
    expect(meetingContextLabel(null)).toBe("");
  });
});
