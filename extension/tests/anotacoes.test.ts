import { describe, expect, it } from "vitest";
import {
  createAnnotation,
  createAnnotationLabel,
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
