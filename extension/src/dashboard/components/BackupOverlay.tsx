// Janela "Fazendo o backup do dia" (o backup do banco ao abrir o CRM ocupa o
// banco por alguns segundos: sem ela, a tela parece travada) e o aviso pequeno
// do backup dos documentos, que roda em seguida sem travar nada.
import { useEffect, useState } from "react";
import { DatabaseBackup, FolderSync } from "lucide-react";
import { dbBackupView, useBackupProgress } from "../../lib/backupProgress";

export function BackupOverlay() {
  const { db, docs } = useBackupProgress();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!db && !docs) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [!!db, !!docs]);

  const v = db ? dbBackupView(db, now) : null;
  // Documentos: só aparece se demorar (normalmente é rápido e nada é copiado).
  const showDocs = !db && docs && docs.total > 0 && now - docs.startedAt > 1500;

  return (
    <>
      {db && v && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-gray-900/40 p-4 backdrop-blur-[2px]" role="alertdialog" aria-live="polite" data-backup-overlay>
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-theme-xl dark:bg-gray-900">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
              <DatabaseBackup size={24} />
            </div>
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Fazendo o backup do dia</h2>
            <p className="mt-1 text-theme-sm text-gray-500 dark:text-gray-400">O CRM abre em seguida. Não feche esta aba.</p>
            <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" data-backup-bar>
              {v.pct == null ? (
                <div className="h-full w-1/3 animate-[backup-indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-brand-500" />
              ) : (
                <div className="h-full rounded-full bg-brand-500 transition-[width] duration-300" style={{ width: `${Math.round(v.pct)}%` }} />
              )}
            </div>
            <p className="mt-2 text-theme-xs text-gray-500 dark:text-gray-400" data-backup-remaining>
              {v.remainingS != null
                ? v.remainingS > 0
                  ? `Falta${v.remainingS === 1 ? "" : "m"} cerca de ${v.remainingS} segundo${v.remainingS === 1 ? "" : "s"}`
                  : "Terminando…"
                : `Em andamento há ${v.elapsedS} s`}
            </p>
          </div>
          <style>{"@keyframes backup-indeterminate{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}"}</style>
        </div>
      )}
      {showDocs && (
        <div className="fixed bottom-4 left-4 z-[100000] w-64 rounded-xl border border-gray-200 bg-white p-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-900" data-backup-docs>
          <p className="flex items-center gap-2 text-theme-xs font-medium text-gray-700 dark:text-gray-300">
            <FolderSync size={14} className="text-brand-500" /> Backup dos documentos: {docs.done} de {docs.total}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
            <div className="h-full rounded-full bg-brand-500 transition-[width] duration-300" style={{ width: `${Math.round((docs.done / docs.total) * 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-gray-400">Pode continuar usando o CRM.</p>
        </div>
      )}
    </>
  );
}
