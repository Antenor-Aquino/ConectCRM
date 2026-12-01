// Configurações → Menus: o que fica escondido para todos (guardado em `setting`).
import { nowIso } from "../lib/ids";
import { cleanHidden, type MenuId } from "../lib/menus";
import type { DbContext } from "./repo";
import { one, run, type DatabaseSync } from "./sql";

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
