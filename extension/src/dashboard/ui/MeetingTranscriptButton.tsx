// Botão "Transcrição de reunião" das notas: escolhe o arquivo da transcrição,
// a IA faz o resumo executivo (vai para o campo da nota, para revisar) e, se
// ficou combinada a próxima reunião, devolve a atividade para abrir preenchida.
import { useEffect, useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { aiConfigured, loadAiSettings, type AiSettings } from "../../lib/ai";
import { errorText } from "../../lib/errors";
import { nextMeetingActivity, readTranscript, summarizeMeeting, summaryHtml, summaryNote, TRANSCRIPT_ACCEPT } from "../../lib/meetingSummary";
import type { VoiceActivity } from "../../lib/voiceActivity";
import { call } from "../../rpc/client";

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
      const s = await summarizeMeeting(ai!, text, { cardTitle: card?.title, typeNames: types.map((t) => t.name), fileName: file.name });
      onDone({ text: summaryNote(s, file.name), html: summaryHtml(s, file.name), file, activity: nextMeetingActivity(s, types), truncated });
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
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
        onClick={() => (ready ? input.current?.click() : onError("Configure a IA em Configurações → Inteligência artificial para resumir transcrições."))}
        disabled={!ai}
        title="Anexar a transcrição de uma reunião (.txt, .vtt, .srt, .md, .docx ou .pdf): a IA faz o resumo executivo e, se ficou marcada a próxima reunião, já abre a atividade"
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-brand-600 hover:underline disabled:cursor-not-allowed disabled:text-gray-400"
        data-meeting-transcript
      >
        <FileText size={13} /> Transcrição de reunião
      </button>
    </>
  );
}
