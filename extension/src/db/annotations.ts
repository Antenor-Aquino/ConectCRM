// Anotações (spec 27): bloco de anotações pessoal no estilo Google Keep.
// Cada usuário vê só as próprias (owner_id): texto ou lista de verificação,
// cor, fixar, arquivar, marcadores próprios e imagens no GED (vínculo
// entity_type 'annotation').
import { normalizeText } from "../lib/search";
import { optionalText, requireText, ValidationError } from "../lib/validate";
import { nowIso } from "../lib/ids";
import { insertRow, softDelete, updateRow, type DbContext } from "./repo";
import { many, one, run, withTransaction, type DatabaseSync } from "./sql";
import { moveToTrash, type TrashNotice } from "./trash";

/** Cores do Keep (nome → usadas pela tela). */
export const ANNOTATION_COLORS = ["default", "coral", "peach", "sand", "mint", "sage", "fog", "storm", "dusk", "blossom", "clay", "chalk"] as const;
export type AnnotationColor = (typeof ANNOTATION_COLORS)[number];

export type AnnotationKind = "text" | "list";

export interface AnnotationItem {
  id: string;
  text: string;
  done: number;
  position: number;
}

/** Cores dos marcadores (a tela converte em tons). */
export const LABEL_COLOR_KEYS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "gray"] as const;
export type LabelColor = (typeof LABEL_COLOR_KEYS)[number];

export interface AnnotationLabel {
  id: string;
  name: string;
  color: LabelColor | null;
  /** Quantas anotações (não excluídas) usam o marcador. */
  count: number;
}

export interface AnnotationImage {
  id: string;
  version_id: string;
  name: string;
  filename: string;
  mime: string;
}

export interface Annotation {
  id: string;
  title: string | null;
  body: string | null;
  kind: AnnotationKind;
  color: AnnotationColor;
  pinned: number;
  archived_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  /** Vínculo com o CRM (fase 2). */
  deal_id: string | null;
  deal_title: string | null;
  pipeline_id: string | null;
  person_id: string | null;
  person_name: string | null;
  organization_id: string | null;
  organization_name: string | null;
  /** Lembrete (ISO), quando saiu e se avisa também pelo WhatsApp. */
  remind_at: string | null;
  reminded_at: string | null;
  remind_whatsapp: number;
  items: AnnotationItem[];
  labels: { id: string; name: string; color: LabelColor | null }[];
  images: AnnotationImage[];
}

/** O que a tela pede: notas (ativas), arquivo ou um marcador; e a pesquisa. */
export interface AnnotationFilter {
  view?: "notes" | "archive";
  /** Anotações ligadas a um cartão, contato ou organização (aba do cartão); mostra também as arquivadas. */
  dealId?: string;
  personId?: string;
  organizationId?: string;
  /** Só as com lembrete marcado. */
  withReminder?: boolean;
  labelId?: string;
  search?: string;
  color?: AnnotationColor;
}

export interface AnnotationInput {
  title?: string | null;
  body?: string | null;
  kind?: AnnotationKind;
  color?: AnnotationColor;
  pinned?: boolean;
  /** true = arquivar; false = desarquivar. */
  archived?: boolean;
  /** Lista completa dos itens (substitui a anterior; itens com id existente são mantidos). */
  items?: { id?: string; text: string; done?: boolean }[];
  /** Marcadores (substitui a lista anterior). */
  labelIds?: string[];
  /** Vínculo com o CRM: um cartão, um contato e/ou uma organização (null tira). */
  dealId?: string | null;
  personId?: string | null;
  organizationId?: string | null;
  /** Lembrete (ISO) ou null para tirar; mudar o horário vale de novo. */
  remindAt?: string | null;
  remindWhatsapp?: boolean;
}

function ownerOf(ctx: DbContext): string {
  if (!ctx.userId) throw new ValidationError("Escolha um usuário para usar as Anotações.");
  return ctx.userId;
}

function requireAnnotation(db: DatabaseSync, ctx: DbContext, id: string): void {
  if (!one(db, "SELECT 1 FROM annotation WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, ownerOf(ctx))) throw new ValidationError("Anotação não encontrada.");
}

const color = (c: string | undefined): AnnotationColor | undefined => {
  if (c === undefined) return undefined;
  if (!(ANNOTATION_COLORS as readonly string[]).includes(c)) throw new ValidationError("Cor inválida.");
  return c as AnnotationColor;
};

function checkLabels(db: DatabaseSync, ctx: DbContext, ids: string[]): string[] {
  const uniq = [...new Set(ids)];
  for (const id of uniq)
    if (!one(db, "SELECT 1 FROM annotation_label WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, ownerOf(ctx))) throw new ValidationError("Marcador não encontrado.");
  return uniq;
}

function checkRef(db: DatabaseSync, table: "deal" | "person" | "organization", id: string | null | undefined, msg: string): string | null {
  if (!id) return null;
  if (!one(db, `SELECT 1 FROM ${table} WHERE id = ? AND deleted_at IS NULL`, id)) throw new ValidationError(msg);
  return id;
}

function remindIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new ValidationError("Data do lembrete inválida.");
  return d.toISOString();
}

/** Campos da fase 2 (vínculo e lembrete) que vieram no pedido. */
function linkData(db: DatabaseSync, input: AnnotationInput): Record<string, string | number | null> {
  const data: Record<string, string | number | null> = {};
  if (input.dealId !== undefined) data.deal_id = checkRef(db, "deal", input.dealId, "Cartão não encontrado.");
  if (input.personId !== undefined) data.person_id = checkRef(db, "person", input.personId, "Contato não encontrado.");
  if (input.organizationId !== undefined) data.organization_id = checkRef(db, "organization", input.organizationId, "Organização não encontrada.");
  if (input.remindAt !== undefined) {
    data.remind_at = remindIso(input.remindAt);
    data.reminded_at = null;
  }
  if (input.remindWhatsapp !== undefined) data.remind_whatsapp = input.remindWhatsapp ? 1 : 0;
  return data;
}

function setItems(db: DatabaseSync, ctx: DbContext, annotationId: string, items: NonNullable<AnnotationInput["items"]>): void {
  const current = new Map(many<{ id: string }>(db, "SELECT id FROM annotation_item WHERE annotation_id = ? AND deleted_at IS NULL", annotationId).map((r) => [r.id, r]));
  const keep = new Set<string>();
  items.forEach((it, i) => {
    const text = (it.text ?? "").replace(/\s+$/, "");
    if (!text.trim()) return;
    const data = { text: text.slice(0, 2000), done: it.done ? 1 : 0, position: i };
    if (it.id && current.has(it.id)) {
      updateRow(db, ctx, "annotation_item", it.id, data);
      keep.add(it.id);
    } else insertRow(db, ctx, "annotation_item", { annotation_id: annotationId, ...data });
  });
  for (const id of current.keys()) if (!keep.has(id)) softDelete(db, ctx, "annotation_item", id);
}

function setLabels(db: DatabaseSync, ctx: DbContext, annotationId: string, labelIds: string[]): void {
  const want = new Set(checkLabels(db, ctx, labelIds));
  const links = many<{ id: string; label_id: string }>(db, "SELECT id, label_id FROM annotation_label_link WHERE annotation_id = ? AND deleted_at IS NULL", annotationId);
  for (const l of links) if (!want.has(l.label_id)) softDelete(db, ctx, "annotation_label_link", l.id);
  const have = new Set(links.map((l) => l.label_id));
  for (const id of want) if (!have.has(id)) insertRow(db, ctx, "annotation_label_link", { annotation_id: annotationId, label_id: id });
}

/** Vazia = sem título, texto, itens nem imagens (o Keep descarta). */
export function isEmptyAnnotation(a: Pick<AnnotationInput, "title" | "body" | "items">): boolean {
  return !a.title?.trim() && !a.body?.trim() && !(a.items ?? []).some((i) => i.text?.trim());
}

export function createAnnotation(db: DatabaseSync, ctx: DbContext, input: AnnotationInput): string {
  const owner = ownerOf(ctx);
  return withTransaction(db, () => {
    const top = one<{ p: number | null }>(db, "SELECT MAX(position) AS p FROM annotation WHERE owner_id = ? AND deleted_at IS NULL", owner)?.p ?? 0;
    const id = insertRow(db, ctx, "annotation", {
      owner_id: owner,
      title: optionalText(input.title)?.slice(0, 500) ?? null,
      body: input.body?.trim() ? input.body.replace(/\s+$/, "").slice(0, 20000) : null,
      kind: input.kind === "list" ? "list" : "text",
      color: color(input.color) ?? "default",
      pinned: input.pinned ? 1 : 0,
      archived_at: input.archived ? nowIso() : null,
      position: top + 1,
      ...linkData(db, input),
    });
    if (input.items) setItems(db, ctx, id, input.items);
    if (input.labelIds?.length) setLabels(db, ctx, id, input.labelIds);
    return id;
  });
}

export function updateAnnotation(db: DatabaseSync, ctx: DbContext, id: string, patch: AnnotationInput): void {
  requireAnnotation(db, ctx, id);
  withTransaction(db, () => {
    const data: Record<string, string | number | null> = {};
    if (patch.title !== undefined) data.title = optionalText(patch.title)?.slice(0, 500) ?? null;
    if (patch.body !== undefined) data.body = patch.body?.trim() ? patch.body.replace(/\s+$/, "").slice(0, 20000) : null;
    if (patch.kind !== undefined) data.kind = patch.kind === "list" ? "list" : "text";
    if (patch.color !== undefined) data.color = color(patch.color)!;
    if (patch.pinned !== undefined) data.pinned = patch.pinned ? 1 : 0;
    if (patch.archived !== undefined) {
      data.archived_at = patch.archived ? nowIso() : null;
      // Arquivar tira da seção Fixadas (como o Keep).
      if (patch.archived) data.pinned = 0;
    }
    Object.assign(data, linkData(db, patch));
    if (Object.keys(data).length) updateRow(db, ctx, "annotation", id, data);
    if (patch.items) setItems(db, ctx, id, patch.items);
    if (patch.labelIds) setLabels(db, ctx, id, patch.labelIds);
  });
}

/** Ordem do mosaico: `ids` na ordem da tela (o primeiro fica em cima). */
export function reorderAnnotations(db: DatabaseSync, ctx: DbContext, ids: string[]): void {
  const owner = ownerOf(ctx);
  withTransaction(db, () => {
    ids.forEach((id, i) => {
      const r = one<{ position: number }>(db, "SELECT position FROM annotation WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, owner);
      const pos = ids.length - i;
      if (r && r.position !== pos) updateRow(db, ctx, "annotation", id, { position: pos });
    });
  });
}

/** Cópia (como "Fazer uma cópia" do Keep): mesmo conteúdo, cor e marcadores, em cima. Imagens ficam só na original. */
export function duplicateAnnotation(db: DatabaseSync, ctx: DbContext, id: string): string {
  requireAnnotation(db, ctx, id);
  const a = getAnnotation(db, ctx, id)!;
  return createAnnotation(db, ctx, {
    title: a.title,
    body: a.body,
    kind: a.kind,
    color: a.color,
    items: a.items.map((i) => ({ text: i.text, done: !!i.done })),
    labelIds: a.labels.map((l) => l.id),
    dealId: a.deal_id,
    personId: a.person_id,
    organizationId: a.organization_id,
  });
}

export function deleteAnnotation(db: DatabaseSync, ctx: DbContext, id: string): TrashNotice {
  requireAnnotation(db, ctx, id);
  return moveToTrash(db, ctx, "annotation", id, () => {
    for (const r of many<{ id: string }>(db, "SELECT id FROM annotation_item WHERE annotation_id = ? AND deleted_at IS NULL", id)) softDelete(db, ctx, "annotation_item", r.id);
    for (const r of many<{ id: string }>(db, "SELECT id FROM annotation_label_link WHERE annotation_id = ? AND deleted_at IS NULL", id))
      softDelete(db, ctx, "annotation_label_link", r.id);
    softDelete(db, ctx, "annotation", id);
  });
}

type Row = Omit<Annotation, "items" | "labels" | "images">;
const COLS = `a.id, a.title, a.body, a.kind, a.color, a.pinned, a.archived_at, a.position, a.created_at, a.updated_at,
  a.deal_id, (SELECT title FROM deal WHERE id = a.deal_id AND deleted_at IS NULL) AS deal_title, (SELECT pipeline_id FROM deal WHERE id = a.deal_id) AS pipeline_id,
  a.person_id, (SELECT name FROM person WHERE id = a.person_id AND deleted_at IS NULL) AS person_name,
  a.organization_id, (SELECT name FROM organization WHERE id = a.organization_id AND deleted_at IS NULL) AS organization_name,
  a.remind_at, a.reminded_at, a.remind_whatsapp`;

function withDetails(db: DatabaseSync, rows: Row[]): Annotation[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => "?").join(", ");
  const items = new Map<string, AnnotationItem[]>();
  for (const r of many<AnnotationItem & { annotation_id: string }>(
    db,
    `SELECT id, annotation_id, text, done, position FROM annotation_item WHERE annotation_id IN (${ph}) AND deleted_at IS NULL ORDER BY position, created_at`,
    ...ids,
  ))
    items.set(r.annotation_id, [...(items.get(r.annotation_id) ?? []), { id: r.id, text: r.text, done: r.done, position: r.position }]);
  const labels = new Map<string, { id: string; name: string; color: LabelColor | null }[]>();
  for (const r of many<{ annotation_id: string; id: string; name: string; color: LabelColor | null }>(
    db,
    `SELECT k.annotation_id, l.id, l.name, l.color FROM annotation_label_link k JOIN annotation_label l ON l.id = k.label_id AND l.deleted_at IS NULL
     WHERE k.annotation_id IN (${ph}) AND k.deleted_at IS NULL ORDER BY l.name COLLATE NOCASE`,
    ...ids,
  ))
    labels.set(r.annotation_id, [...(labels.get(r.annotation_id) ?? []), { id: r.id, name: r.name, color: r.color }]);
  const images = new Map<string, AnnotationImage[]>();
  for (const r of many<AnnotationImage & { entity_id: string }>(
    db,
    `SELECT l.entity_id, d.id, v.id AS version_id, d.name, v.filename, v.mime FROM document_link l
     JOIN document d ON d.id = l.document_id AND d.deleted_at IS NULL AND d.purged_at IS NULL
     JOIN document_version v ON v.id = d.current_version_id
     WHERE l.entity_type = 'annotation' AND l.entity_id IN (${ph}) AND l.deleted_at IS NULL ORDER BY l.created_at`,
    ...ids,
  ))
    images.set(r.entity_id, [...(images.get(r.entity_id) ?? []), { id: r.id, version_id: r.version_id, name: r.name, filename: r.filename, mime: r.mime }]);
  return rows.map((r) => ({ ...r, items: items.get(r.id) ?? [], labels: labels.get(r.id) ?? [], images: images.get(r.id) ?? [] }));
}

export function getAnnotation(db: DatabaseSync, ctx: DbContext, id: string): Annotation | undefined {
  const r = one<Row>(db, `SELECT ${COLS} FROM annotation a WHERE a.id = ? AND a.owner_id = ? AND a.deleted_at IS NULL`, id, ownerOf(ctx));
  return r ? withDetails(db, [r])[0] : undefined;
}

/** Anotações do usuário: fixadas primeiro e depois pela ordem do mosaico (maior em cima). */
export function listAnnotations(db: DatabaseSync, ctx: DbContext, f: AnnotationFilter = {}): Annotation[] {
  const where = ["a.owner_id = ?", "a.deleted_at IS NULL"];
  const params: string[] = [ownerOf(ctx)];
  const linked = !!(f.dealId || f.personId || f.organizationId);
  // Com marcador, pesquisa ou vínculo, mostra também as arquivadas (como o Keep); nas Notas, só as ativas.
  if (f.view === "archive") where.push("a.archived_at IS NOT NULL");
  else if (!f.labelId && !f.search?.trim() && !linked) where.push("a.archived_at IS NULL");
  for (const [col, v] of [["deal_id", f.dealId], ["person_id", f.personId], ["organization_id", f.organizationId]] as const)
    if (v) {
      where.push(`a.${col} = ?`);
      params.push(v);
    }
  if (f.withReminder) where.push("a.remind_at IS NOT NULL");
  if (f.labelId) {
    where.push("EXISTS (SELECT 1 FROM annotation_label_link k WHERE k.annotation_id = a.id AND k.label_id = ? AND k.deleted_at IS NULL)");
    params.push(f.labelId);
  }
  if (f.color) {
    where.push("a.color = ?");
    params.push(f.color);
  }
  const rows = withDetails(db, many<Row>(db, `SELECT ${COLS} FROM annotation a WHERE ${where.join(" AND ")} ORDER BY a.pinned DESC, a.position DESC, a.created_at DESC`, ...params));
  const words = normalizeText(f.search ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((a) => {
    const hay = normalizeText(
      [a.title, a.body, ...a.items.map((i) => i.text), ...a.labels.map((l) => l.name), ...a.images.map((i) => i.name), a.deal_title, a.person_name, a.organization_name].filter(Boolean).join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
}

// ---------- Marcadores ----------

export function listAnnotationLabels(db: DatabaseSync, ctx: DbContext): AnnotationLabel[] {
  return many<AnnotationLabel>(
    db,
    `SELECT l.id, l.name, l.color, (SELECT COUNT(*) FROM annotation_label_link k JOIN annotation a ON a.id = k.annotation_id AND a.deleted_at IS NULL
       WHERE k.label_id = l.id AND k.deleted_at IS NULL) AS count
     FROM annotation_label l WHERE l.owner_id = ? AND l.deleted_at IS NULL ORDER BY l.name COLLATE NOCASE`,
    ownerOf(ctx),
  );
}

function sameName(db: DatabaseSync, ctx: DbContext, name: string, exceptId = ""): boolean {
  return many<{ id: string; name: string }>(db, "SELECT id, name FROM annotation_label WHERE owner_id = ? AND deleted_at IS NULL", ownerOf(ctx)).some(
    (l) => l.id !== exceptId && normalizeText(l.name) === normalizeText(name),
  );
}

export function createAnnotationLabel(db: DatabaseSync, ctx: DbContext, name: string): string {
  const n = requireText(name, "Informe o nome do marcador.").slice(0, 50);
  if (sameName(db, ctx, n)) throw new ValidationError("Já existe um marcador com esse nome.");
  return insertRow(db, ctx, "annotation_label", { owner_id: ownerOf(ctx), name: n });
}

export function renameAnnotationLabel(db: DatabaseSync, ctx: DbContext, id: string, name: string): void {
  if (!one(db, "SELECT 1 FROM annotation_label WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, ownerOf(ctx))) throw new ValidationError("Marcador não encontrado.");
  const n = requireText(name, "Informe o nome do marcador.").slice(0, 50);
  if (sameName(db, ctx, n, id)) throw new ValidationError("Já existe um marcador com esse nome.");
  updateRow(db, ctx, "annotation_label", id, { name: n });
}

/** Cor do marcador (null = sem cor). */
export function setAnnotationLabelColor(db: DatabaseSync, ctx: DbContext, id: string, color: string | null): void {
  if (!one(db, "SELECT 1 FROM annotation_label WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, ownerOf(ctx))) throw new ValidationError("Marcador não encontrado.");
  if (color != null && !(LABEL_COLOR_KEYS as readonly string[]).includes(color)) throw new ValidationError("Cor inválida.");
  updateRow(db, ctx, "annotation_label", id, { color });
}

/** Exclui o marcador (as anotações ficam, sem ele). */
export function deleteAnnotationLabel(db: DatabaseSync, ctx: DbContext, id: string): TrashNotice {
  if (!one(db, "SELECT 1 FROM annotation_label WHERE id = ? AND owner_id = ? AND deleted_at IS NULL", id, ownerOf(ctx))) throw new ValidationError("Marcador não encontrado.");
  return moveToTrash(db, ctx, "annotation_label", id, () => {
    for (const r of many<{ id: string }>(db, "SELECT id FROM annotation_label_link WHERE label_id = ? AND deleted_at IS NULL", id)) softDelete(db, ctx, "annotation_label_link", r.id);
    softDelete(db, ctx, "annotation_label", id);
  });
}

// ---------- Lembretes (fase 2) ----------

export interface AnnotationReminder {
  id: string;
  title: string;
  remind_at: string;
  remind_whatsapp: number;
  /** Prévia do texto ou dos itens abertos. */
  preview: string;
  link: string | null;
}

/** Título que aparece no aviso: o título, senão o começo do texto ou o 1º item. */
export function annotationLabelText(a: Pick<Annotation, "title" | "body" | "items">): string {
  const t = (a.title || a.body || a.items.find((i) => !i.done)?.text || "Anotação").replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}

/**
 * Lembretes que chegaram (o service worker pergunta a cada minuto): devolve e
 * marca como avisados, para não repetir. Excluída não avisa; arquivada avisa.
 */
export function annotationDueReminders(db: DatabaseSync, ctx: DbContext, now = nowIso()): AnnotationReminder[] {
  if (!ctx.userId) return [];
  const rows = many<Row>(
    db,
    `SELECT ${COLS} FROM annotation a WHERE a.owner_id = ? AND a.deleted_at IS NULL AND a.reminded_at IS NULL AND a.remind_at IS NOT NULL AND a.remind_at <= ?
     ORDER BY a.remind_at LIMIT 20`,
    ctx.userId,
    now,
  );
  const out = withDetails(db, rows).map((a) => {
    const rest = a.kind === "list" ? a.items.filter((i) => !i.done).map((i) => `☐ ${i.text}`).join("\n") : (a.title ? (a.body ?? "") : "");
    return {
      id: a.id,
      title: annotationLabelText(a),
      remind_at: a.remind_at!,
      remind_whatsapp: a.remind_whatsapp,
      preview: rest.length > 300 ? `${rest.slice(0, 300)}…` : rest,
      link: a.deal_title ?? a.person_name ?? a.organization_name ?? null,
    };
  });
  for (const r of out) run(db, "UPDATE annotation SET reminded_at = ? WHERE id = ?", now, r.id);
  return out;
}

/** "Adiar 10 min": o lembrete volta a valer daqui a `minutes`. */
export function snoozeAnnotationReminder(db: DatabaseSync, ctx: DbContext, id: string, minutes = 10): void {
  requireAnnotation(db, ctx, id);
  updateRow(db, ctx, "annotation", id, { remind_at: new Date(Date.now() + minutes * 60_000).toISOString(), reminded_at: null });
}

// ---------- Copiloto (fase 2) ----------

/** As anotações do usuário para o Copiloto: texto, itens, marcadores, vínculo e lembrete. */
export function annotationsForCopilot(db: DatabaseSync, ctx: DbContext, f: { texto?: string; marcador?: string; arquivadas?: boolean; limite?: number }) {
  let labelId: string | undefined;
  if (f.marcador?.trim()) {
    const all = listAnnotationLabels(db, ctx);
    const hit = all.find((l) => normalizeText(l.name).includes(normalizeText(f.marcador!)));
    if (!hit) return { erro: `Nenhum marcador com o nome "${f.marcador}".`, opcoes: all.map((l) => l.name) };
    labelId = hit.id;
  }
  let rows = listAnnotations(db, ctx, { search: f.texto, labelId });
  // Sem texto nem marcador a lista já vem sem as arquivadas: junta o Arquivo quando pedido.
  if (f.arquivadas && !f.texto?.trim() && !labelId) rows = [...rows, ...listAnnotations(db, ctx, { view: "archive" })];
  if (!f.arquivadas) rows = rows.filter((a) => !a.archived_at);
  const limit = Math.min(Math.max(1, f.limite ?? 30), 50);
  const cut = (t: string | null) => (t && t.length > 1500 ? `${t.slice(0, 1500)}…` : t);
  return {
    total: rows.length,
    mostrando: Math.min(limit, rows.length),
    anotacoes: rows.slice(0, limit).map((a) => ({
      id: a.id,
      titulo: a.title,
      ...(a.kind === "text" ? { texto: cut(a.body) } : { itensAbertos: a.items.filter((i) => !i.done).map((i) => i.text), itensConcluidos: a.items.filter((i) => i.done).map((i) => i.text) }),
      marcadores: a.labels.map((l) => l.name),
      fixada: !!a.pinned,
      arquivada: !!a.archived_at,
      ...(a.deal_id ? { cartaoId: a.deal_id, cartao: a.deal_title } : {}),
      ...(a.person_name ? { contato: a.person_name } : {}),
      ...(a.organization_name ? { organizacao: a.organization_name } : {}),
      ...(a.remind_at ? { lembrete: new Date(a.remind_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) } : {}),
      imagens: a.images.length,
      editadaEm: new Date(a.updated_at).toLocaleDateString("pt-BR"),
    })),
  };
}
