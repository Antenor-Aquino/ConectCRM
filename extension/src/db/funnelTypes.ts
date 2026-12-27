// Tipos de funil cadastráveis (spec 01, seção 2.2). Cada tipo tem por base um
// dos três tipos padrão e se comporta igual a ele; só o nome do cartão muda.
import { ValidationError } from "../lib/validate";
import { PIPELINE_TYPE_LABEL, CARD_TEXT, normalizeTypeName } from "../lib/cardTypes";
import type { PipelineType } from "./pipelines";
import { insertRow, softDelete, updateRow, type DbContext } from "./repo";
import { moveToTrash, type TrashNotice } from "./trash";
import { many, one, withTransaction, type DatabaseSync } from "./sql";

export interface FunnelType {
  id: string;
  name: string;
  gender: "m" | "f";
  base_type: PipelineType;
  /** Funis (ativos e arquivados) deste tipo. */
  pipelines: number;
  version: number;
}

export interface FunnelTypeInput {
  name: string;
  gender: "m" | "f";
  baseType: PipelineType;
}

const BASE_TYPES = Object.keys(PIPELINE_TYPE_LABEL) as PipelineType[];
/** Nomes que já são dos tipos padrão (o cartão e a categoria). */
const RESERVED = new Set(
  BASE_TYPES.flatMap((t) => [PIPELINE_TYPE_LABEL[t], CARD_TEXT[t].noun]).map(normalizeTypeName),
);

export function listFunnelTypes(db: DatabaseSync): FunnelType[] {
  return many<FunnelType>(
    db,
    `SELECT t.id, t.name, t.gender, t.base_type, t.version,
       (SELECT COUNT(*) FROM pipeline p WHERE p.card_type_id = t.id AND p.deleted_at IS NULL) AS pipelines
     FROM card_type t WHERE t.deleted_at IS NULL`,
  ).sort((a, b) => BASE_TYPES.indexOf(a.base_type) - BASE_TYPES.indexOf(b.base_type) || a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
}

export function getFunnelType(db: DatabaseSync, id: string): FunnelType | undefined {
  return listFunnelTypes(db).find((t) => t.id === id);
}

function cleanName(db: DatabaseSync, raw: string, exceptId?: string): string {
  const name = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) throw new ValidationError("Informe o nome do tipo.");
  if (name.length > 40) throw new ValidationError("O nome do tipo pode ter no máximo 40 caracteres.");
  const key = normalizeTypeName(name);
  if (RESERVED.has(key)) throw new ValidationError(`"${name}" já é um tipo padrão.`);
  const dup = listFunnelTypes(db).find((t) => t.id !== exceptId && normalizeTypeName(t.name) === key);
  if (dup) throw new ValidationError(`Já existe o tipo "${dup.name}".`);
  return name;
}

function checkGender(g: string): asserts g is "m" | "f" {
  if (g !== "m" && g !== "f") throw new ValidationError("Escolha o gênero do nome (o / a).");
}

function checkBase(t: string): asserts t is PipelineType {
  if (!(BASE_TYPES as string[]).includes(t)) throw new ValidationError("Escolha o tipo padrão de base.");
}

export function createFunnelType(db: DatabaseSync, ctx: DbContext, input: FunnelTypeInput): string {
  checkGender(input.gender);
  checkBase(input.baseType);
  return insertRow(db, ctx, "card_type", { name: cleanName(db, input.name), gender: input.gender, base_type: input.baseType });
}

/** O tipo de base só muda enquanto nenhum funil usa o tipo (o comportamento dos cartões viria junto). */
export function updateFunnelType(db: DatabaseSync, ctx: DbContext, id: string, patch: Partial<FunnelTypeInput>): void {
  withTransaction(db, () => {
    const current = getFunnelType(db, id);
    if (!current) throw new ValidationError("Tipo de funil não encontrado.");
    const data: Record<string, string> = {};
    if (patch.name !== undefined) data.name = cleanName(db, patch.name, id);
    if (patch.gender !== undefined) {
      checkGender(patch.gender);
      data.gender = patch.gender;
    }
    if (patch.baseType !== undefined && patch.baseType !== current.base_type) {
      checkBase(patch.baseType);
      if (current.pipelines > 0) throw new ValidationError("Este tipo já é usado por funis: o tipo de base não pode mudar.");
      data.base_type = patch.baseType;
    }
    if (Object.keys(data).length) updateRow(db, ctx, "card_type", id, data);
  });
}

/** Vai para a lixeira; tipo usado por algum funil (mesmo arquivado) não sai. */
export function deleteFunnelType(db: DatabaseSync, ctx: DbContext, id: string): TrashNotice {
  const current = getFunnelType(db, id);
  if (!current) throw new ValidationError("Tipo de funil não encontrado.");
  if (current.pipelines > 0)
    throw new ValidationError(
      `O tipo "${current.name}" é usado por ${current.pipelines === 1 ? "1 funil" : `${current.pipelines} funis`}. Troque o tipo desses funis (Configurações do funil) antes de excluir.`,
    );
  return moveToTrash(db, ctx, "card_type", id, () => softDelete(db, ctx, "card_type", id));
}

/** Confere o tipo cadastrado escolhido para um funil do tipo padrão `type`. */
export function assertFunnelTypeFor(db: DatabaseSync, cardTypeId: string, type: PipelineType): void {
  const t = one<{ base_type: PipelineType }>(db, "SELECT base_type FROM card_type WHERE id = ? AND deleted_at IS NULL", cardTypeId);
  if (!t) throw new ValidationError("Tipo de funil não encontrado.");
  if (t.base_type !== type) throw new ValidationError(`Esse tipo tem por base o tipo ${PIPELINE_TYPE_LABEL[t.base_type]}.`);
}
