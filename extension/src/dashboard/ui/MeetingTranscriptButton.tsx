// Botão "Transcrição de reunião" das notas: primeiro pergunta o contexto da
// reunião (vendas, acompanhamento, reclamação, cancelamento…), depois escolhe o
// arquivo da transcrição; a IA faz o resumo executivo com o foco desse contexto
// (vai para o campo da nota, para revisar) e, se ficou combinada a próxima reunião, devolve a atividade para abrir preenchida.
import { useEffect, useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { TaButton, TaModal, cn } from "@tailadmin";
import { aiConfigured, loadAiSettings, type AiSettings } from "../../lib/ai";
import { errorText } from "../../lib/errors";
import {
  MEETING_CONTEXTS,
  nextMeetingActivity,
  readTranscript,
  summarizeMeeting,
  summaryHtml,
  summaryNote,
  TRANSCRIPT_ACCEPT,
  type MeetingContext,
  type MeetingContextKey,
} from "../../lib/meetingSummary";
import type { VoiceActivity } from "../../lib/voiceActivity";
import { call } from "../../rpc/client";

const LAST_KEY = "conectcrm.meetingContext";
const lastContext = (): MeetingContextKey => {
  try {
    const k = localStorage.getItem(LAST_KEY);
    return MEETING_CONTEXTS.find((c) => c.key === k)?.key ?? "vendas";
  } catch {
    return "vendas";
  }
};

export function MeetingTranscriptButton({
  cardId,
  onDone,
  onError,
}: {
  /** Cartão da nota (ajuda a IA com o contexto). */
  cardId?: string | null;
  onDone: (r: { text: string; html: string; file: File; activity: VoiceActivity | null; truncated: boolean }) => void;
  onError: (message: string | null) => void;
}) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [ctxKey, setCtxKey] = useState<MeetingContextKey>(lastContext);
  const [details, setDetails] = useState("");
  const context = useRef<MeetingContext | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void loadAiSettings().then(setAi);
  }, []);
  const ready = !!ai && aiConfigured(ai);

  const run = async (file: File) => {
    onError(null);
    if (!ready) return onError("Configure a IA em Configurações → Inteligência artificial para resumir transcrições.");
    setBusy(true);
    try {
      const { text, truncated } = await readTranscript(file);
      const [types, card] = await Promise.all([
        call("activityTypes.list", {}).catch(() => []),
        cardId ? call("cards.get", { id: cardId }).catch(() => null) : Promise.resolve(null),
      ]);
      const s = await summarizeMeeting(ai!, text, { cardTitle: card?.title, typeNames: types.map((t) => t.name), fileName: file.name, context: context.current });
      onDone({ text: summaryNote(s, file.name), html: summaryHtml(s, file.name), file, activity: nextMeetingActivity(s, types), truncated });
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  // Contexto escolhido → abre o seletor do arquivo (ainda no clique, então o Chrome permite).
  const confirm = () => {
    if (ctxKey === "outro" && !details.trim()) return;
    context.current = { key: ctxKey, details: details.trim() || undefined };
    try {
      localStorage.setItem(LAST_KEY, ctxKey);
    } catch {
      /* sem armazenamento: só não lembra a escolha */
    }
    setAsking(false);
    input.current?.click();
  };

  if (busy)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-brand-600" data-meeting-working>
        <Loader2 size={13} className="animate-spin" /> Lendo e resumindo a reunião…
      </span>
    );
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept={TRANSCRIPT_ACCEPT}
        data-meeting-input
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(f);
        }}
      />
      <button
        type="button"
        onClick={() => {
          if (!ready) return onError("Configure a IA em Configurações → Inteligência artificial para resumir transcrições.");
          onError(null);
          setDetails("");
          setAsking(true);
        }}
        disabled={!ai}
        title="Informe o contexto e anexe a transcrição de uma reunião (.txt, .vtt, .srt, .md, .docx ou .pdf): a IA faz o resumo executivo e, se ficou marcada a próxima reunião, já abre a atividade"
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-brand-600 hover:underline disabled:cursor-not-allowed disabled:text-gray-400"
        data-meeting-transcript
      >
        <FileText size={13} /> Transcrição de reunião
      </button>
      {asking && (
        <TaModal isOpen onClose={() => setAsking(false)} title="Contexto da reunião" width="max-w-xl">
          <div data-meeting-context-form>
            <p className="mb-3 text-theme-sm text-gray-500 dark:text-gray-400">Sobre o que foi a reunião? A IA usa isso para dar o foco certo ao resumo.</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Contexto da reunião">
              {MEETING_CONTEXTS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={ctxKey === c.key}
                  onClick={() => setCtxKey(c.key)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left transition",
                    ctxKey === c.key
                      ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-500/10"
                      : "border-gray-200 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5",
                  )}
                  data-meeting-context={c.key}
                >
                  <span className={cn("block text-theme-sm font-medium", ctxKey === c.key ? "text-brand-700 dark:text-brand-300" : "text-gray-800 dark:text-white/90")}>{c.label}</span>
                  <span className="block text-theme-xs text-gray-500 dark:text-gray-400">{c.hint}</span>
                </button>
              ))}
            </div>
            <label className="mt-4 block text-theme-sm font-medium text-gray-700 dark:text-gray-300">
              {ctxKey === "outro" ? "Qual foi o contexto?" : "Detalhes (opcional)"}
              <textarea
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={ctxKey === "outro" ? "Ex.: reunião com o contador sobre a migração" : "Ex.: segunda reclamação do mês sobre atraso na entrega"}
                className="mt-1 w-full resize-none rounded-lg border border-gray-300 bg-transparent px-3 py-2 text-theme-sm font-normal text-gray-800 outline-none placeholder:text-gray-400 focus:border-brand-300 focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:text-white/90"
                data-meeting-context-details
              />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <TaButton type="button" variant="outline" onClick={() => setAsking(false)}>
                Cancelar
              </TaButton>
              <TaButton type="button" variant="primary" onClick={confirm} disabled={ctxKey === "outro" && !details.trim()} data-meeting-context-ok>
                <FileText size={15} /> Escolher a transcrição
              </TaButton>
            </div>
          </div>
        </TaModal>
      )}
    </>
  );
}
