// Tipos de funil cadastrados (spec 01, seção 2.2).
import { describe, expect, it } from "vitest";
import { createFunnelType, deleteFunnelType, listFunnelTypes, updateFunnelType } from "../src/db/funnelTypes";
import { activePipelineTypes, createPipeline, listPipelines, listStages, updatePipeline } from "../src/db/pipelines";
import { createCard, setCardStatus } from "../src/db/deals";
import { listTrash, restoreTrashItem } from "../src/db/trash";
import { cardText, categoryLabel, funnelCategories, typeNoun } from "../src/lib/cardTypes";
import { visibleQuickCreateOptions } from "../src/lib/quickCreate";
import { freshDb } from "./helpers";

describe("tipos de funil cadastrados", () => {
  it("cadastra com base num tipo padrão; nome único e diferente dos padrão", async () => {
    const { db, ctx } = await freshDb();
    const id = createFunnelType(db, ctx, { name: "  Licitação ", gender: "f", baseType: "comercial" });
    expect(listFunnelTypes(db)).toMatchObject([{ id, name: "Licitação", gender: "f", base_type: "comercial", pipelines: 0 }]);
    expect(() => createFunnelType(db, ctx, { name: "licitacao", gender: "f", baseType: "projeto" })).toThrow(/Já existe o tipo "Licitação"/);
    expect(() => createFunnelType(db, ctx, { name: "Ticket", gender: "m", baseType: "operacional" })).toThrow(/tipo padrão/);
    expect(() => createFunnelType(db, ctx, { name: "Comercial", gender: "m", baseType: "comercial" })).toThrow(/tipo padrão/);
    expect(() => createFunnelType(db, ctx, { name: " ", gender: "m", baseType: "comercial" })).toThrow(/nome do tipo/);
    expect(() => createFunnelType(db, ctx, { name: "X", gender: "m", baseType: "outro" as never })).toThrow(/tipo padrão de base/);
  });

  it("funil do tipo cadastrado: textos do tipo, comportamento da base", async () => {
    const { db, ctx } = await freshDb();
    const lic = createFunnelType(db, ctx, { name: "Licitação", gender: "f", baseType: "comercial" });
    const pid = createPipeline(db, ctx, { name: "Caixa Escolar", type: "comercial", cardTypeId: lic, stages: [{ name: "Nova" }] });
    const p = listPipelines(db).find((x) => x.id === pid)!;
    expect(p).toMatchObject({ type: "comercial", card_type_id: lic, card_type_name: "Licitação", card_type_gender: "f" });
    expect(cardText(p)).toMatchObject({ kind: "deal", newTitle: "Nova licitação", noun: "licitação", titleLabel: "Título da licitação" });
    expect(categoryLabel(p)).toBe("Licitação");
    // O cartão é um negócio (valor, ganho/perdido) como o da base.
    const stageId = listStages(db, pid)[0]!.id;
    const card = createCard(db, ctx, { pipelineId: pid, stageId, title: "Pedido 2026", valueCents: 150000 });
    setCardStatus(db, ctx, card, { status: "won" });
    expect(listFunnelTypes(db)[0]!.pipelines).toBe(1);
  });

  it("não aceita tipo cadastrado de outra base no funil", async () => {
    const { db, ctx } = await freshDb();
    const obra = createFunnelType(db, ctx, { name: "Obra", gender: "f", baseType: "projeto" });
    expect(() => createPipeline(db, ctx, { name: "Vendas", type: "comercial", cardTypeId: obra, stages: [{ name: "A" }] })).toThrow(/base o tipo Projeto/);
    const pid = createPipeline(db, ctx, { name: "Vendas", type: "comercial", stages: [{ name: "A" }] });
    expect(() => updatePipeline(db, ctx, pid, { cardTypeId: obra })).toThrow(/base o tipo Projeto/);
  });

  it("funil troca entre tipos de mesma base (ou volta ao padrão)", async () => {
    const { db, ctx } = await freshDb();
    const lic = createFunnelType(db, ctx, { name: "Licitação", gender: "f", baseType: "comercial" });
    const pid = createPipeline(db, ctx, { name: "Vendas", type: "comercial", stages: [{ name: "A" }] });
    updatePipeline(db, ctx, pid, { cardTypeId: lic });
    expect(listPipelines(db)[0]!.card_type_name).toBe("Licitação");
    updatePipeline(db, ctx, pid, { cardTypeId: null });
    expect(listPipelines(db)[0]!.card_type_id).toBeNull();
  });

  it("base só muda sem funis; excluir só sem funis, vai para a lixeira e volta", async () => {
    const { db, ctx } = await freshDb();
    const cham = createFunnelType(db, ctx, { name: "Chamado", gender: "m", baseType: "comercial" });
    updateFunnelType(db, ctx, cham, { baseType: "operacional", name: "Chamado técnico" });
    expect(listFunnelTypes(db)[0]).toMatchObject({ name: "Chamado técnico", base_type: "operacional" });
    const pid = createPipeline(db, ctx, { name: "Suporte", type: "operacional", cardTypeId: cham, stages: [{ name: "Novo" }] });
    expect(() => updateFunnelType(db, ctx, cham, { baseType: "projeto" })).toThrow(/base não pode mudar/);
    expect(() => deleteFunnelType(db, ctx, cham)).toThrow(/usado por 1 funil/);
    updatePipeline(db, ctx, pid, { cardTypeId: null });
    deleteFunnelType(db, ctx, cham);
    expect(listFunnelTypes(db)).toHaveLength(0);
    const item = listTrash(db, null).find((t) => t.entity === "card_type")!;
    expect(item).toMatchObject({ title: "Chamado técnico" });
    restoreTrashItem(db, ctx, null, item.id);
    expect(listFunnelTypes(db)).toHaveLength(1);
  });

  it("botão +: padrão só com funil sem tipo cadastrado; tipos cadastrados entram com a base", async () => {
    const { db, ctx } = await freshDb();
    const lic = createFunnelType(db, ctx, { name: "Licitação", gender: "f", baseType: "comercial" });
    createPipeline(db, ctx, { name: "Caixa Escolar", type: "comercial", cardTypeId: lic, stages: [{ name: "A" }] });
    expect(activePipelineTypes(db)).toEqual([]);
    createPipeline(db, ctx, { name: "Vendas", type: "comercial", stages: [{ name: "A" }] });
    expect(activePipelineTypes(db)).toEqual(["comercial"]);
    const cats = funnelCategories(listPipelines(db));
    expect(cats.map((c) => c.label)).toEqual(["Comercial", "Licitação"]);
    const opts = visibleQuickCreateOptions(activePipelineTypes(db), cats.filter((c) => c.cardTypeId).map((c) => ({ id: c.cardTypeId!, name: c.label, type: c.type })));
    expect(opts.map((o) => o.label)).toEqual(["Atividade", "Contato", "Organização", "Negócio (Comercial)", "Licitação (Comercial)"]);
    expect(opts.at(-1)).toMatchObject({ requires: "comercial", cardTypeId: lic });
  });

  it("nome do cartão: minúscula no meio da frase, siglas como estão", () => {
    expect(typeNoun("Licitação")).toBe("licitação");
    expect(typeNoun("OS")).toBe("OS");
    expect(cardText({ type: "operacional", card_type_id: "x", card_type_name: "Chamado", card_type_gender: "m" }).newTitle).toBe("Novo chamado");
    expect(cardText({ type: "projeto" }).newTitle).toBe("Nova etapa");
  });
});
