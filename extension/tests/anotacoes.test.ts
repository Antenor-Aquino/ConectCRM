import { describe, expect, it } from "vitest";
import {
  createAnnotation,
  createAnnotationLabel,
  setAnnotationLabelColor,
  deleteAnnotation,
  deleteAnnotationLabel,
  duplicateAnnotation,
  getAnnotation,
  listAnnotationLabels,
  listAnnotations,
  renameAnnotationLabel,
  reorderAnnotations,
  updateAnnotation,
} from "../src/db/annotations";
import { listTrash, restoreTrashItem } from "../src/db/trash";
import { createUser } from "../src/db/users";
import { freshDb } from "./helpers";

async function setup() {
  const { db, ctx: sys } = await freshDb();
  const me = createUser(db, sys, { name: "Antenor", role: "admin" });
  const outro = createUser(db, sys, { name: "Bia", role: "vendedor" });
  return { db, ctx: { ...sys, userId: me }, ctxOutro: { ...sys, userId: outro } };
}

describe("Anotações", () => {
  it("texto e lista, cada usuário vê só as suas; a nova fica em cima e as fixadas antes", async () => {
    const { db, ctx, ctxOutro } = await setup();
    const a = createAnnotation(db, ctx, { title: "Wagner Interelos", body: "PowerCubus" });
    const b = createAnnotation(db, ctx, {
      title: "Pendências ClaudiaCRM",
      kind: "list",
      items: [{ text: "Contrato" }, { text: "Onboarding" }, { text: "  " }, { text: "Freshdesk", done: true }],
      color: "coral",
    });
    createAnnotation(db, ctxOutro, { title: "Da Bia" });
    expect(listAnnotations(db, ctx).map((x) => x.id)).toEqual([b, a]);
    expect(getAnnotation(db, ctx, b)!.items.map((i) => [i.text, i.done])).toEqual([
      ["Contrato", 0],
      ["Onboarding", 0],
      ["Freshdesk", 1],
    ]);
    expect(getAnnotation(db, ctxOutro, a)).toBeUndefined();
    expect(() => updateAnnotation(db, ctxOutro, a, { title: "x" })).toThrow(/não encontrada/);
    updateAnnotation(db, ctx, a, { pinned: true });
    expect(listAnnotations(db, ctx).map((x) => x.id)).toEqual([a, b]);
    expect(() => updateAnnotation(db, ctx, a, { color: "roxo" as never })).toThrow(/Cor/);
  });

  it("itens: marca, edita, remove e reordena mantendo os ids", async () => {
    const { db, ctx } = await setup();
    const id = createAnnotation(db, ctx, { kind: "list", items: [{ text: "A" }, { text: "B" }, { text: "C" }] });
    const [ia, ib, ic] = getAnnotation(db, ctx, id)!.items;
    updateAnnotation(db, ctx, id, { items: [{ id: ic!.id, text: "C" }, { id: ia!.id, text: "A editado", done: true }, { text: "D" }] });
    const items = getAnnotation(db, ctx, id)!.items;
    expect(items.map((i) => [i.text, i.done])).toEqual([
      ["C", 0],
      ["A editado", 1],
      ["D", 0],
    ]);
    expect(items[0]!.id).toBe(ic!.id);
    expect(items.some((i) => i.id === ib!.id)).toBe(false);
  });

  it("arquivar tira das Notas e das Fixadas; marcador e pesquisa mostram também as arquivadas", async () => {
    const { db, ctx } = await setup();
    const lab = createAnnotationLabel(db, ctx, "Prospecção");
    expect(() => createAnnotationLabel(db, ctx, "prospeccao")).toThrow(/Já existe/);
    const a = createAnnotation(db, ctx, { title: "Escribo - Escolas Prospectar", kind: "list", items: [{ text: "Raízes Educação" }], labelIds: [lab], pinned: true });
    const b = createAnnotation(db, ctx, { title: "Anotações Gerais", body: "Ver com Nilza sobre o contrato" });
    updateAnnotation(db, ctx, a, { archived: true });
    expect(getAnnotation(db, ctx, a)).toMatchObject({ pinned: 0 });
    expect(listAnnotations(db, ctx).map((x) => x.id)).toEqual([b]);
    expect(listAnnotations(db, ctx, { view: "archive" }).map((x) => x.id)).toEqual([a]);
    expect(listAnnotations(db, ctx, { labelId: lab }).map((x) => x.id)).toEqual([a]);
    expect(listAnnotations(db, ctx, { search: "raizes" }).map((x) => x.id)).toEqual([a]); // item da lista, sem acento
    expect(listAnnotations(db, ctx, { search: "prospeccao" }).map((x) => x.id)).toEqual([a]); // nome do marcador
    expect(listAnnotations(db, ctx, { search: "nilza contrato" }).map((x) => x.id)).toEqual([b]);
    expect(listAnnotationLabels(db, ctx)).toMatchObject([{ id: lab, name: "Prospecção", count: 1 }]);
  });

  it("ordem por arrastar, cópia, lixeira e marcadores", async () => {
    const { db, ctx } = await setup();
    const lab = createAnnotationLabel(db, ctx, "PowerCubus");
    const a = createAnnotation(db, ctx, { title: "A", labelIds: [lab] });
    const b = createAnnotation(db, ctx, { title: "B" });
    const c = createAnnotation(db, ctx, { title: "C" });
    reorderAnnotations(db, ctx, [a, c, b]);
    expect(listAnnotations(db, ctx).map((x) => x.title)).toEqual(["A", "C", "B"]);
    const copy = duplicateAnnotation(db, ctx, a);
    expect(getAnnotation(db, ctx, copy)).toMatchObject({ title: "A", labels: [{ id: lab }] });
    expect(listAnnotations(db, ctx)[0]!.id).toBe(copy);

    const notice = deleteAnnotation(db, ctx, a);
    expect(notice.label).toBe("Anotação “A”");
    expect(getAnnotation(db, ctx, a)).toBeUndefined();
    const item = listTrash(db, null).find((t) => t.entity === "annotation")!;
    restoreTrashItem(db, ctx, null, item.id);
    expect(getAnnotation(db, ctx, a)).toMatchObject({ title: "A", labels: [{ id: lab }] });

    renameAnnotationLabel(db, ctx, lab, "PowerCubus 2027");
    deleteAnnotationLabel(db, ctx, lab);
    expect(getAnnotation(db, ctx, a)!.labels).toEqual([]);
    expect(listAnnotationLabels(db, ctx)).toEqual([]);
  });
});

describe("Anotações, fase 2: vínculo e lembrete", () => {
  it("vincula a cartão, contato e organização; a aba do cartão lista também as arquivadas; pesquisa pelo vínculo", async () => {
    const { db, ctx, ctxOutro } = await setup();
    const { createPipeline } = await import("../src/db/pipelines");
    const { createCard } = await import("../src/db/deals");
    const { createOrganization, createPerson } = await import("../src/db/contacts");
    const pid = createPipeline(db, ctx, { name: "PowerCubus", type: "comercial", stages: [{ name: "Prospect" }] });
    const card = createCard(db, ctx, { pipelineId: pid, title: "Colégio Sagrado" });
    const person = createPerson(db, ctx, { name: "Fábio" });
    const org = createOrganization(db, ctx, { name: "Sagrado Rede de Educação" });
    const a = createAnnotation(db, ctx, { title: "Ligar para o Fábio", dealId: card, personId: person, organizationId: org });
    const b = createAnnotation(db, ctx, { title: "Arquivada do cartão", dealId: card, archived: true });
    createAnnotation(db, ctxOutro, { title: "Da Bia no mesmo cartão", dealId: card });
    expect(getAnnotation(db, ctx, a)).toMatchObject({ deal_title: "Colégio Sagrado", pipeline_id: pid, person_name: "Fábio", organization_name: "Sagrado Rede de Educação" });
    expect(listAnnotations(db, ctx, { dealId: card }).map((x) => x.id).sort()).toEqual([a, b].sort());
    expect(listAnnotations(db, ctx, { search: "sagrado rede" }).map((x) => x.id)).toEqual([a]);
    expect(() => updateAnnotation(db, ctx, a, { dealId: "nao-existe" })).toThrow(/Cartão não encontrado/);
    updateAnnotation(db, ctx, a, { dealId: null });
    expect(getAnnotation(db, ctx, a)).toMatchObject({ deal_id: null, deal_title: null, person_id: person });
  });

  it("lembrete avisa uma vez; mudar o horário ou adiar vale de novo", async () => {
    const { db, ctx, ctxOutro } = await setup();
    const { annotationDueReminders, snoozeAnnotationReminder } = await import("../src/db/annotations");
    const a = createAnnotation(db, ctx, { title: "Pendências ClaudiaCRM", kind: "list", items: [{ text: "Contrato" }, { text: "Freshdesk", done: true }], remindAt: "2026-12-03T10:00:00.000Z", remindWhatsapp: true });
    createAnnotation(db, ctx, { body: "Futuro", remindAt: "2027-01-01T10:00:00.000Z" });
    expect(annotationDueReminders(db, ctx, "2026-12-03T09:59:00.000Z")).toEqual([]);
    const due = annotationDueReminders(db, ctx, "2026-12-03T10:01:00.000Z");
    expect(due).toMatchObject([{ id: a, title: "Pendências ClaudiaCRM", remind_whatsapp: 1, preview: "☐ Contrato" }]);
    expect(annotationDueReminders(db, ctx, "2026-12-03T10:02:00.000Z")).toEqual([]); // não repete
    expect(annotationDueReminders(db, ctxOutro, "2026-12-03T10:02:00.000Z")).toEqual([]); // só do dono
    updateAnnotation(db, ctx, a, { remindAt: "2026-12-04T10:00:00.000Z" });
    expect(annotationDueReminders(db, ctx, "2026-12-04T10:00:00.000Z").map((r) => r.id)).toEqual([a]);
    snoozeAnnotationReminder(db, ctx, a, 10);
    expect(getAnnotation(db, ctx, a)!.reminded_at).toBeNull();
    expect(() => updateAnnotation(db, ctx, a, { remindAt: "amanhã" })).toThrow(/lembrete inválida/);
  });
});

describe("Anotações, fase 2: Copiloto", () => {
  it("o Copiloto lê só as do usuário, com itens abertos, marcador e vínculo", async () => {
    const { db, ctx, ctxOutro } = await setup();
    const { annotationsForCopilot } = await import("../src/db/annotations");
    const { DATA_TOOLS } = await import("../src/lib/copilot/tools");
    const lab = createAnnotationLabel(db, ctx, "ClaudiaCRM");
    createAnnotation(db, ctx, { title: "Pendências ClaudiaCRM", kind: "list", items: [{ text: "Contrato" }, { text: "Freshdesk", done: true }], labelIds: [lab] });
    createAnnotation(db, ctx, { title: "Arquivada", body: "x", archived: true });
    createAnnotation(db, ctxOutro, { title: "Da Bia", body: "segredo" });
    const r = annotationsForCopilot(db, ctx, {}) as { total: number; anotacoes: Record<string, unknown>[] };
    expect(r.total).toBe(1);
    expect(r.anotacoes[0]).toMatchObject({ titulo: "Pendências ClaudiaCRM", itensAbertos: ["Contrato"], itensConcluidos: ["Freshdesk"], marcadores: ["ClaudiaCRM"] });
    expect(annotationsForCopilot(db, ctx, { arquivadas: true })).toMatchObject({ total: 2 });
    expect(annotationsForCopilot(db, ctx, { marcador: "claudia" })).toMatchObject({ total: 1 });
    expect(annotationsForCopilot(db, ctx, { marcador: "nada" })).toMatchObject({ erro: expect.any(String), opcoes: ["ClaudiaCRM"] });
    expect(annotationsForCopilot(db, ctx, { texto: "segredo" })).toMatchObject({ total: 0 });
    expect(DATA_TOOLS.some((t) => t.name === "buscar_anotacoes")).toBe(true);
  });
  it("cor do marcador: grava, aparece na lista e nas anotações; cor inválida e marcador de outro usuário recusados", async () => {
    const { db, ctx, ctxOutro } = await setup();
    const l = createAnnotationLabel(db, ctx, "Perseus");
    const a = createAnnotation(db, ctx, { title: "Reunião", labelIds: [l] });
    expect(listAnnotationLabels(db, ctx)[0]).toMatchObject({ name: "Perseus", color: null });
    setAnnotationLabelColor(db, ctx, l, "blue");
    expect(listAnnotationLabels(db, ctx)[0]).toMatchObject({ name: "Perseus", color: "blue", count: 1 });
    expect(getAnnotation(db, ctx, a)!.labels).toEqual([{ id: l, name: "Perseus", color: "blue" }]);
    expect(() => setAnnotationLabelColor(db, ctx, l, "azul")).toThrow(/Cor inválida/);
    expect(() => setAnnotationLabelColor(db, ctxOutro, l, "red")).toThrow(/não encontrado/);
    setAnnotationLabelColor(db, ctx, l, null);
    expect(listAnnotationLabels(db, ctx)[0]!.color).toBeNull();
  });
});
