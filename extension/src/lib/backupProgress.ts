// Andamento do backup feito ao abrir o CRM, para a tela mostrar que não travou:
// o do banco (ocupa o banco enquanto copia: janela com barra e tempo restante)
// e o dos documentos (não trava: aviso pequeno no canto).
import { useSyncExternalStore } from "react";

export interface DbBackupProgress {
  startedAt: number;
  /** Duração do último backup (ms), para a barra e o tempo restante; null = primeira vez. */
  estimateMs: number | null;
  /** Partes do banco já copiadas (a cópia vem em partes depois de preparada). */
  done: number;
  total: number;
}
export interface DocsBackupProgress {
  startedAt: number;
  done: number;
  total: number;
}
interface State {
  db: DbBackupProgress | null;
  docs: DocsBackupProgress | null;
}

let state: State = { db: null, docs: null };
const subs = new Set<() => void>();
const emit = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

export const backupProgress = {
  dbStart: (estimateMs: number | null) => emit({ db: { startedAt: Date.now(), estimateMs, done: 0, total: 0 } }),
  dbChunk: (done: number, total: number) => state.db && emit({ db: { ...state.db, done, total } }),
  dbEnd: () => emit({ db: null }),
  docs: (done: number, total: number) => emit({ docs: { startedAt: state.docs?.startedAt ?? Date.now(), done, total } }),
  docsEnd: () => emit({ docs: null }),
  get: () => state,
};

export function useBackupProgress(): State {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}

/** Percentual (0–100) e segundos restantes da janela do backup do banco. */
export function dbBackupView(p: DbBackupProgress, now = Date.now()): { pct: number | null; remainingS: number | null; elapsedS: number } {
  const elapsed = now - p.startedAt;
  const elapsedS = Math.floor(elapsed / 1000);
  if (p.estimateMs && p.estimateMs > 0) {
    const byTime = (elapsed / p.estimateMs) * 100;
    const byChunks = p.total ? 60 + (p.done / p.total) * 37 : 0;
    return { pct: Math.min(97, Math.max(byTime, byChunks)), remainingS: Math.max(0, Math.ceil((p.estimateMs - elapsed) / 1000)), elapsedS };
  }
  // Primeira vez (sem estimativa): só a cópia em partes dá o percentual.
  return { pct: p.total ? Math.min(97, (p.done / p.total) * 100) : null, remainingS: null, elapsedS };
}
