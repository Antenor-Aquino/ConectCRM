// Configurações → Menus: o que fica escondido para todos (guardado em `setting`).
import { nowIso } from "../lib/ids";
import { cleanHidden, type MenuId } from "../lib/menus";
import type { DbContext } from "./repo";
import { one, run, type DatabaseSync } from "./sql";
import { ValidationError } from "../lib/validate";

const KEY = "ui.hidden_menus";

export function hiddenMenus(db: DatabaseSync): MenuId[] {
  const r = one<{ value: string }>(db, "SELECT value FROM setting WHERE key = ?", KEY);
  try {
    return r ? cleanHidden(JSON.parse(r.value)) : [];
  } catch {
    return [];
  }
}

export function setHiddenMenus(db: DatabaseSync, ctx: DbContext, list: string[]): MenuId[] {
  const clean = cleanHidden(list);
  run(
    db,
    `INSERT INTO setting (workspace_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (workspace_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ctx.workspaceId,
    KEY,
    JSON.stringify(clean),
    nowIso(),
  );
  return clean;
}

// ---------- Funis ocultos (por usuário) ----------

const pipelinesKey = (userId: string) => `ui.hidden_pipelines.${userId}`;

/** Funis que o usuário escondeu da lista (cada um tem a sua). */
export function hiddenPipelines(db: DatabaseSync, ctx: DbContext): string[] {
  if (!ctx.userId) return [];
  const r = one<{ value: string }>(db, "SELECT value FROM setting WHERE key = ?", pipelinesKey(ctx.userId));
  try {
    const list = r ? (JSON.parse(r.value) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Marca ou desmarca um funil como oculto para o usuário; devolve a lista nova. */
export function setPipelineHidden(db: DatabaseSync, ctx: DbContext, pipelineId: string, hidden: boolean): string[] {
  if (!ctx.userId) throw new ValidationError("Escolha um usuário.");
  if (!one(db, "SELECT 1 FROM pipeline WHERE id = ? AND deleted_at IS NULL", pipelineId)) throw new ValidationError("Funil não encontrado.");
  const cur = hiddenPipelines(db, ctx).filter((id) => id !== pipelineId);
  const next = hidden ? [...cur, pipelineId] : cur;
  run(
    db,
    `INSERT INTO setting (workspace_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (workspace_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ctx.workspaceId,
    pipelinesKey(ctx.userId),
    JSON.stringify(next),
    nowIso(),
  );
  return next;
}
