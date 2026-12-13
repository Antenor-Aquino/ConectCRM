// Botão "Melhorar com IA" do editor de notas e a janela da sugestão: a IA
// corrige o português ou melhora o texto (o trecho selecionado ou a nota
// inteira); a pessoa vê a proposta e escolhe Substituir, Refazer ou Cancelar.
import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { TaButton, TaModal, cn } from "@tailadmin";
import { aiConfigured, loadAiSettings, type AiSettings } from "../../lib/ai";
import { errorText } from "../../lib/errors";
import { improveNote, IMPROVE_LABEL, type ImproveMode } from "../../lib/noteImprove";
import { sanitizeNoteHtml } from "../../lib/richSanitize";
import type { RichEditorHandle } from "./RichEditor";
import "./richNote.css";

export function ImproveWithAiButton({ editor, onError }: { editor: React.RefObject<RichEditorHandle | null>; onError: (m: string | null) => void }) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [target, setTarget] = useState<{ html: string; range: { from: number; to: number } | null } | null>(null);
  useEffect(() => {
    void loadAiSettings().then(setAi).catch(() => undefined);
  }, []);
  const ready = !!ai && aiConfigured(ai);
  return (
    <>
      <button
        type="button"
        title={ready ? "Melhorar com IA (o trecho selecionado ou a nota inteira)" : "Melhorar com IA — configure a IA em Configurações → Inteligência artificial"}
        aria-label="Melhorar com IA"
        data-rich-improve
        // Mantém a seleção do texto ao clicar.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onError(null);
          if (!ready) return onError("Configure a IA em Configurações → Inteligência artificial para melhorar o texto.");
          const ed = editor.current;
          if (!ed) return;
          const sel = ed.getSelection();
          const html = sel?.html ?? ed.getHtml();
          if (!html.replace(/<[^>]+>/g, "").trim()) return onError("Escreva o texto da nota (ou selecione um trecho) para a IA melhorar.");
          setTarget({ html, range: sel ? { from: sel.from, to: sel.to } : null });
        }}
        className="flex h-7 items-center gap-1 rounded px-1.5 text-[12px] font-medium text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/10"
      >
        <Sparkles size={15} /> <span className="hidden sm:inline">Melhorar com IA</span>
      </button>
      {target && ai && (
        <ImproveDialog
          ai={ai}
          html={target.html}
          partial={!!target.range}
          onClose={() => setTarget(null)}
          onApply={(html) => {
            editor.current?.replaceHtml(html, target.range);
            setTarget(null);
          }}
        />
      )}
    </>
  );
}

export function ImproveDialog({
  ai,
  html,
  partial,
  onClose,
  onApply,
  improve = improveNote,
}: {
  ai: AiSettings;
  html: string;
  /** Só o trecho selecionado (senão, a nota inteira). */
  partial: boolean;
  onClose: () => void;
  onApply: (html: string) => void;
  improve?: typeof improveNote;
}) {
  const [mode, setMode] = useState<ImproveMode>("melhorar");
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const seq = useRef(0);

  const run = async (m: ImproveMode, previous: string | null) => {
    const my = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const out = await improve(ai, html, m, { previous, instruction });
      if (my === seq.current) setSuggestion(sanitizeNoteHtml(out));
    } catch (e) {
      if (my === seq.current) setError(errorText(e));
    } finally {
      if (my === seq.current) setBusy(false);
    }
  };
  useEffect(() => {
    void run(mode, null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TaModal isOpen onClose={onClose} title="Melhorar com IA" width="max-w-2xl">
      <div className="space-y-3 text-theme-sm" data-improve-dialog>
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(IMPROVE_LABEL) as ImproveMode[]).map((m) => (
            <button
              key={m}
              type="button"
              data-improve-mode={m}
              disabled={busy}
              onClick={() => {
                if (m === mode) return;
                setMode(m);
                void run(m, null);
              }}
              className={cn(
                "rounded-full border px-3 py-1 text-theme-xs font-medium",
                mode === m ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300" : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300",
              )}
            >
              {IMPROVE_LABEL[m]}
            </button>
          ))}
          <span className="ml-auto text-theme-xs text-gray-500">{partial ? "Vale para o trecho selecionado." : "Vale para a nota inteira."}</span>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-500/30 dark:bg-amber-500/5">
          <p className="mb-1.5 flex items-center gap-1.5 text-theme-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            <Sparkles size={13} /> Sugestão da IA
          </p>
          {busy ? (
            <p className="flex items-center gap-2 py-6 text-gray-500" data-improve-loading>
              <Loader2 size={15} className="animate-spin" /> {mode === "corrigir" ? "Corrigindo o português…" : "Melhorando o texto…"}
            </p>
          ) : error ? (
            <p className="rounded bg-error-50 px-2 py-1.5 text-error-700">{error}</p>
          ) : suggestion ? (
            <div className="rich-note max-h-[45vh] overflow-y-auto pr-1 text-gray-800 custom-scrollbar dark:text-white/90" data-improve-suggestion dangerouslySetInnerHTML={{ __html: suggestion }} />
          ) : null}
        </div>

        <button type="button" className="text-theme-xs font-medium text-brand-600 hover:underline" onClick={() => setShowOriginal((v) => !v)}>
          {showOriginal ? "Esconder o texto atual" : "Ver o texto atual"}
        </button>
        {showOriginal && (
          <div className="rich-note max-h-48 overflow-y-auto rounded-lg border border-gray-200 p-3 text-gray-600 custom-scrollbar dark:border-gray-700 dark:text-gray-400" data-improve-original dangerouslySetInnerHTML={{ __html: sanitizeNoteHtml(html) }} />
        )}

        <label className="block">
          <span className="mb-1 block text-theme-xs text-gray-500">Não gostou? Diga o que mudar (opcional) e clique em Refazer</span>
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy) {
                e.preventDefault();
                void run(mode, suggestion);
              }
            }}
            placeholder="Ex.: mais curto, em tópicos, tom mais formal…"
            className="h-9 w-full rounded-lg border border-gray-200 bg-transparent px-3 text-theme-sm focus:border-brand-300 focus:outline-none dark:border-gray-700"
            data-improve-instruction
          />
        </label>

        <div className="flex flex-wrap justify-end gap-2">
          <TaButton size="sm" variant="outline" onClick={onClose}>
            Cancelar
          </TaButton>
          <TaButton size="sm" variant="outline" startIcon={<RefreshCw size={14} />} disabled={busy} onClick={() => void run(mode, suggestion)} data-improve-redo>
            Refazer
          </TaButton>
          <TaButton size="sm" variant="primary" disabled={busy || !suggestion} onClick={() => suggestion && onApply(suggestion)} data-improve-apply>
            {partial ? "Substituir o trecho" : "Substituir o texto"}
          </TaButton>
        </div>
        <p className="text-right text-[11px] text-gray-400">Depois de substituir, Ctrl+Z desfaz.</p>
      </div>
    </TaModal>
  );
}
