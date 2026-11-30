import { describe, expect, it } from "vitest";
import { activityPrompt, extractVoiceActivity, mayHaveActivityCommand, parseActivityAnswer } from "../src/lib/voiceActivity";
import type { AiSettings } from "../src/lib/ai";

const types = [
  { id: "t1", name: "Tarefa" },
  { id: "t2", name: "Ligação" },
  { id: "t3", name: "Reunião" },
  { id: "t4", name: "WhatsApp" },
];
const now = new Date(2026, 10, 30, 15, 0); // segunda, 30/11/2026

describe("atividade pedida por voz na nota", () => {
  it("só consulta a IA quando o texto parece pedir uma atividade", () => {
    expect(mayHaveActivityCommand("Gerar uma atividade para o dia 3 de dezembro")).toBe(true);
    expect(mayHaveActivityCommand("Agendar ligação com a Rose")).toBe(true);
    expect(mayHaveActivityCommand("Tive uma conversa boa com a diretora.")).toBe(false);
  });

  it("o pedido leva a data de hoje e os tipos cadastrados", () => {
    const p = activityPrompt("Gerar atividade amanhã", types.map((t) => t.name), now);
    expect(p).toContain("Hoje é segunda-feira, 2026-11-30");
    expect(p).toContain("Tarefa, Ligação, Reunião, WhatsApp");
  });

  it("lê a resposta: tipo pelo nome (sem acento), data, hora e lembrete pelo WhatsApp", () => {
    const a = parseActivityAnswer(
      'Claro: {"criar": true, "tipo": "ligacao", "titulo": "Solicitar à Rose a emissão do contrato", "descricao": "Para emitir boleto e nota fiscal.", ' +
        '"data": "2026-12-03", "hora": "10:30", "duracaoMin": 15, "lembreteWhatsapp": true, "minutosAntes": 60, "contato": "Rose"}',
      types,
      now,
    )!;
    expect(a).toMatchObject({ typeId: "t2", title: "Solicitar à Rose a emissão do contrato", timeGiven: true, durationMin: 15, whatsapp: true, minutesBefore: 60, contactName: "Rose" });
    expect([a.when.getFullYear(), a.when.getMonth(), a.when.getDate(), a.when.getHours(), a.when.getMinutes()]).toEqual([2026, 11, 3, 10, 30]);
  });

  it("sem hora fica 09:00; sem pedido ou resposta inválida, nada", () => {
    const a = parseActivityAnswer('{"criar": true, "tipo": null, "titulo": "", "descricao": "", "data": "2026-12-03", "hora": null, "lembreteWhatsapp": false}', types, now)!;
    expect([a.when.getHours(), a.timeGiven, a.typeId, a.title, a.whatsapp]).toEqual([9, false, null, "Atividade", false]);
    expect(parseActivityAnswer('{"criar": false}', types, now)).toBeNull();
    expect(parseActivityAnswer("não entendi", types, now)).toBeNull();
  });

  it("chama a IA só quando precisa e ignora falha dela", async () => {
    const ai = {} as AiSettings;
    let calls = 0;
    const gen = async () => {
      calls++;
      return '{"criar": true, "tipo": "Reunião", "titulo": "Reunião com a Rosneire", "descricao": "", "data": "2026-12-04", "hora": "14:00", "lembreteWhatsapp": false}';
    };
    expect(await extractVoiceActivity(ai, "Foi uma boa conversa.", types, now, gen)).toBeNull();
    expect(calls).toBe(0);
    expect((await extractVoiceActivity(ai, "Marcar reunião sexta às 14h", types, now, gen))?.typeId).toBe("t3");
    expect(await extractVoiceActivity(ai, "Marcar reunião", types, now, async () => Promise.reject(new Error("sem rede")))).toBeNull();
  });
});
