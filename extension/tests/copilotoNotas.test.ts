import { describe, expect, it } from "vitest";
import { createOrganization } from "../src/db/contacts";
import { createCustomField } from "../src/db/customFields";
import { notesForCopilot, parseMapaApuracao } from "../src/db/copilot";
import { createCard, setCardStatus, updateCard } from "../src/db/deals";
import { addNote } from "../src/db/notes";
import { createPipeline } from "../src/db/pipelines";
import { createUser } from "../src/db/users";
import { DATA_TOOLS } from "../src/lib/copilot/tools";
import { freshDb } from "./helpers";

const mapa = (vencedor: string, voce: number) => `Resultado no portal (pedido 2026229542): RECUSADA
Sua posição: ${voce}º de 3 · seu valor R$ 887,00 · vencedor ${vencedor} (R$ 399,00)

Mapa de apuração:
1º ${vencedor} · vencedor — R$ 399,00 (-55% do seu)
2º WW Sistemas Inteligentes — R$ 418,00 (-52,9% do seu)
3º CLAUDIA TECNOLOGIA (você) — R$ 887,00`;

describe("Copiloto: leitura das notas", () => {
  it("lê o mapa de apuração", () => {
    const r = parseMapaApuracao(mapa("Bv Informatica", 3))!;
    expect(r.suaPosicao).toBe("3º de 3");
    expect(r.mapa).toEqual([
      { posicao: 1, empresa: "Bv Informatica", valor: "R$ 399,00", vencedor: true, voce: false },
      { posicao: 2, empresa: "WW Sistemas Inteligentes", valor: "R$ 418,00", vencedor: false, voce: false },
      { posicao: 3, empresa: "CLAUDIA TECNOLOGIA", valor: "R$ 887,00", vencedor: false, voce: true },
    ]);
    expect(parseMapaApuracao("sem mapa aqui")).toBeNull();
  });

  it("acha cartões pelas notas (sem acento), com campos e outras notas", async () => {
    const { db, ctx: sys } = await freshDb();
    const me = createUser(db, sys, { name: "Antenor", role: "admin" });
    const ctx = { ...sys, userId: me };
    const mg = createPipeline(db, ctx, { name: "Gestão MG", type: "comercial", stages: [{ name: "Proposta" }] });
    const sgd = createCustomField(db, ctx, { entity: "deal", name: "Processo SGD", fieldType: "text" });
    const turmas = createCustomField(db, ctx, { entity: "deal", name: "Qtd Turmas", fieldType: "number" });
    const org = createOrganization(db, ctx, { name: "EE Dr Antonio Batista do Nascimento" });
    const a = createCard(db, ctx, { pipelineId: mg, title: "EE Antonio Batista", organizationId: org, valueCents: 39900 });
    const b = createCard(db, ctx, { pipelineId: mg, title: "EE Cisipho" });
    const c = createCard(db, ctx, { pipelineId: mg, title: "Sem mapa" });
    updateCard(db, ctx, a, { customValues: { [sgd]: "2026229542", [turmas]: 20 } });
    addNote(db, ctx, "deal", a, "Descrição do processo (pedido 2026229542):\nAquisição de Licença para grade de horário escolar.");
    addNote(db, ctx, "deal", a, mapa("Bv Informatica", 3));
    addNote(db, ctx, "deal", b, mapa("Tekie", 2));
    addNote(db, ctx, "deal", c, "Ligar amanhã");
    setCardStatus(db, ctx, a, { status: "lost" });

    const viewer = { id: me, role: "admin" as const };
    const r = notesForCopilot(db, viewer, { texto: "mapa de apuracao" }) as Exclude<ReturnType<typeof notesForCopilot>, { erro: string }>;
    expect(r.total).toBe(2);
    const ca = r.cartoes.find((x) => x.id === a)!;
    expect(ca).toMatchObject({ organizacao: "EE Dr Antonio Batista do Nascimento", status: "perdido", campos: { "Processo SGD": "2026229542", "Qtd Turmas": "20" } });
    expect(ca.notasEncontradas[0]).toMatchObject({ suaPosicao: "3º de 3", mapaApuracao: [{ posicao: 1, empresa: "Bv Informatica" }, {}, {}] });
    expect(ca.outrasNotas?.[0]?.texto).toContain("Aquisição de Licença");
    const vitoriasBv = r.cartoes.filter((x) => x.notasEncontradas.some((n) => n.mapaApuracao?.[0]?.empresa === "Bv Informatica")).length;
    expect(vitoriasBv).toBe(1);
    expect((r as unknown as { primeirosLugares: unknown }).primeirosLugares).toEqual({ cartoesComMapa: 2, ranking: [{ empresa: "Bv Informatica", vezes: 1 }, { empresa: "Tekie", vezes: 1 }] });
    expect(notesForCopilot(db, viewer, { texto: "mapa", status: "open" })).toMatchObject({ total: 1 });
    expect(notesForCopilot(db, viewer, { texto: "  " })).toMatchObject({ erro: expect.any(String) });
    expect(DATA_TOOLS.some((t) => t.name === "buscar_notas")).toBe(true);
  });
});
