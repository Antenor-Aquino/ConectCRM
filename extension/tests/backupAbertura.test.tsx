// @vitest-environment jsdom
// Backup ao abrir o CRM: janela com barra e tempo restante (banco) e aviso no canto (documentos).
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const store: Record<string, unknown> = {};
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => Object.assign(store, o) }, onChanged: { addListener() {}, removeListener() {} } },
  runtime: { id: "x" },
};
vi.mock("../src/lib/notifications", () => ({ addNotification: vi.fn(async () => {}) }));
vi.mock("../src/lib/settingsTransfer", () => ({ exportSettings: async () => ({}), settingsJson: () => "{}", SETTINGS_BACKUP_FILE: "config.json" }));

import { backupProgress, dbBackupView } from "../src/lib/backupProgress";
import { loadAutoBackupSettings, writeBackup, type AutoBackupSettings } from "../src/lib/autoBackup";
import { BackupOverlay } from "../src/dashboard/components/BackupOverlay";

afterEach(() => {
  cleanup();
  backupProgress.dbEnd();
  backupProgress.docsEnd();
  vi.useRealTimers();
});

function fakeFolder() {
  const files: Record<string, Blob> = {};
  return {
    name: "Backup",
    files,
    getFileHandle: async (name: string) => ({ createWritable: async () => ({ write: async (b: Blob) => void (files[name] = b), close: async () => {} }) }),
    keys: async function* () {
      yield* Object.keys(files);
    },
    removeEntry: async () => {},
  };
}

describe("andamento do backup", () => {
  it("barra e tempo restante pela duração do último backup; sem estimativa, pelas partes copiadas", () => {
    const t0 = 1_000_000;
    expect(dbBackupView({ startedAt: t0, estimateMs: 10_000, done: 0, total: 0 }, t0 + 4_000)).toEqual({ pct: 40, remainingS: 6, elapsedS: 4 });
    expect(dbBackupView({ startedAt: t0, estimateMs: 10_000, done: 0, total: 0 }, t0 + 30_000)).toMatchObject({ pct: 97, remainingS: 0 });
    expect(dbBackupView({ startedAt: t0, estimateMs: null, done: 0, total: 0 }, t0 + 3_000)).toEqual({ pct: null, remainingS: null, elapsedS: 3 });
    expect(dbBackupView({ startedAt: t0, estimateMs: null, done: 5, total: 10 }, t0 + 3_000).pct).toBe(50);
  });

  it("o backup da abertura avisa o andamento e grava quanto durou", async () => {
    const seen: (string | null)[] = [];
    const settings: AutoBackupSettings = { enabled: true, frequency: "daily", lastRunAt: null, folderName: null, keepDaily: 0, keepWeekly: 0, lastDurationMs: 8000 };
    const getBytes = async (onP?: (d: number, t: number) => void) => {
      const s = backupProgress.get().db;
      seen.push(s ? `inicio ${s.estimateMs}` : null);
      onP?.(0, 4);
      onP?.(4, 4);
      seen.push(`partes ${backupProgress.get().db?.done}/${backupProgress.get().db?.total}`);
      return new Uint8Array([1, 2, 3, 4]);
    };
    const folder = fakeFolder();
    await writeBackup(getBytes, folder as never, settings, "b.sqlite", true);
    expect(seen).toEqual(["inicio 8000", "partes 4/4"]);
    expect(backupProgress.get().db).toBeNull();
    expect((await loadAutoBackupSettings()).lastDurationMs).toBeGreaterThanOrEqual(0);
    // Backup manual (Configurações): sem a janela.
    await writeBackup(async () => {
      seen.push(backupProgress.get().db ? "janela" : "sem janela");
      return new Uint8Array([1]);
    }, folder as never, settings, "c.sqlite");
    expect(seen.at(-1)).toBe("sem janela");
  });

  it("a janela aparece durante o backup do banco e some no fim; o dos documentos só no canto, se demorar", () => {
    vi.useFakeTimers();
    render(<BackupOverlay />);
    expect(document.querySelector("[data-backup-overlay]")).toBeNull();
    act(() => backupProgress.dbStart(10_000));
    expect(document.querySelector("[data-backup-overlay]")?.textContent).toContain("Fazendo o backup do dia");
    act(() => vi.advanceTimersByTime(4_000));
    expect(document.querySelector("[data-backup-remaining]")?.textContent).toBe("Faltam cerca de 6 segundos");
    act(() => backupProgress.dbEnd());
    expect(document.querySelector("[data-backup-overlay]")).toBeNull();

    act(() => backupProgress.docs(0, 300));
    expect(document.querySelector("[data-backup-docs]")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(2_000);
      backupProgress.docs(120, 300);
    });
    expect(document.querySelector("[data-backup-docs]")?.textContent).toContain("Backup dos documentos: 120 de 300");
    act(() => backupProgress.docsEnd());
    expect(document.querySelector("[data-backup-docs]")).toBeNull();
  });
});
