// Notas de um registro (cartão, contato, organização, atividade, tarefa do To Do):
// escrever com texto rico (negrito, títulos, listas, links, imagens, vídeo,
// tabela), editar, fixar, copiar, exportar em PDF e excluir. Imagens coladas,
// arrastadas ou escolhidas vão para o GED (tipo "Foto/imagem", vinculadas ao
// registro) e ficam no lugar onde foram postas. Notas antigas (texto simples)
// continuam aparecendo como antes e viram texto rico ao serem editadas.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, Copy, FileDown, ImagePlus, Loader2, Paperclip, Pencil, Pin, Trash2, X } from "lucide-react";
import { TaButton, cn } from "@tailadmin";
import { call } from "../../rpc/client";
import type { Note, NoteEntity } from "../../db/notes";
import { formatDateTime } from "../../lib/format";
import { errorText } from "../../lib/errors";
import { createDocumentsFrom, fetchVersion } from "../../lib/documentFiles";
import { MAX_UPLOAD_BYTES } from "../../lib/files";
import { isRichNote, noteBodyText, noteInlineDocIds, noteToActivity, plainToHtml, RICH_PREFIX, richHtml } from "../../lib/richNote";
import { sanitizeNoteHtml } from "../../lib/richSanitize";
import { DocumentViewer } from "../documents/DocumentViewer";
import { FileTypeIcon } from "../documents/docUi";
import { LinkedText } from "./LinkedText";
import { useDraft } from "./unsaved";
import { AudioNoteButton } from "./AudioNoteButton";
import { MeetingTranscriptButton } from "./MeetingTranscriptButton";
import { RichEditor, type RichEditorHandle } from "./RichEditor";
import { ImproveWithAiButton } from "./ImproveWithAi";
import type { VoiceActivity } from "../../lib/voiceActivity";
import "./richNote.css";

// Lazy: a janela de atividade só carrega ao agendar (e evita import circular).
const TaskModal = lazy(() => import("../tasks/TaskModal").then((m) => ({ default: m.TaskModal })));

type NoteDoc = Note["documents"][number];

const MARKER_SPLIT = /(\[imagem:[\w-]+\])/;
const MARKER_ONE = /^\[imagem:([\w-]+)\]$/;

/** Imagem guardada no GED, mostrada dentro da nota (sem registrar visualização a cada vez). */
function NoteImage({ doc, onOpen }: { doc: NoteDoc; onOpen: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetchVersion(doc.version_id, "inline")
      .then((f) => {
        objectUrl = URL.createObjectURL(f.blob);
        if (alive) setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc.version_id]);
  if (failed) return <span className="text-theme-xs text-gray-400">[imagem indisponível: {doc.name}]</span>;
  return (
    <button type="button" title={`${doc.name} — abrir no GED`} onClick={onOpen} className="my-1 block cursor-zoom-in" data-note-image>
      {url ? (
        <img src={url} alt={doc.name} className="max-h-72 max-w-full rounded-lg border border-gray-200 object-contain dark:border-gray-700" />
      ) : (
        <span className="block h-24 w-40 animate-pulse rounded-lg bg-gray-100 dark:bg-white/5" />
      )}
    </button>
  );
}

/** Nota rica: HTML limpo; imagens do GED carregadas pelo data-doc-id; clicar na imagem abre o documento. */
function RichNoteView({ body, docs, onOpenDoc }: { body: string; docs: NoteDoc[]; onOpenDoc: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = sanitizeNoteHtml(richHtml(body));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const urls: string[] = [];
    let alive = true;
    const byId = new Map(docs.map((d) => [d.id, d]));
    for (const img of el.querySelectorAll<HTMLImageElement>("img[data-doc-id]")) {
      const d = byId.get(img.dataset.docId!);
      if (!d) {
        img.replaceWith(Object.assign(document.createElement("span"), { className: "text-theme-xs text-gray-400", textContent: "[imagem excluída ou na lixeira]" }));
        continue;
      }
      img.alt = d.name;
      void fetchVersion(d.version_id, "inline")
        .then((f) => {
          const u = URL.createObjectURL(f.blob);
          urls.push(u);
          if (alive) img.src = u;
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [html, docs]);
  return (
    <div
      ref={ref}
      className="rich-note text-theme-sm text-gray-800 dark:text-white/90"
      data-note-body
      data-note-rich-view
      onClick={(e) => {
        const img = (e.target as HTMLElement).closest("img[data-doc-id]") as HTMLImageElement | null;
        if (img?.dataset.docId) onOpenDoc(img.dataset.docId);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Texto da nota: rica (HTML) ou simples (links clicáveis e imagens no lugar dos marcadores). */
export function NoteBody({ note, onOpenDoc }: { note: Pick<Note, "body" | "documents">; onOpenDoc: (id: string) => void }) {
  if (isRichNote(note.body)) return <RichNoteView body={note.body} docs={note.documents} onOpenDoc={onOpenDoc} />;
  const docs = new Map(note.documents.map((d) => [d.id, d]));
  return (
    <div className="whitespace-pre-wrap break-words text-theme-sm text-gray-800 dark:text-white/90" data-note-body>
      {note.body.split(MARKER_SPLIT).map((part, i, all) => {
        const m = part.match(MARKER_ONE);
        if (!m) {
          // A imagem já ocupa a própria linha: tira a quebra de linha colada nela.
          let text = part;
          if (i > 0) text = text.replace(/^\n/, "");
          if (i < all.length - 1) text = text.replace(/\n$/, "");
          return <LinkedText key={i} text={text} />;
        }
        const d = docs.get(m[1]!);
        return d ? (
          <NoteImage key={i} doc={d} onOpen={() => onOpenDoc(d.id)} />
        ) : (
          <span key={i} className="text-theme-xs text-gray-400">
            [imagem excluída ou na lixeira]
          </span>
        );
      })}
    </div>
  );
}

/** HTML da nota para o editor: imagens do GED com o arquivo carregado (o editor precisa do src). */
async function editorHtml(initial: string, docs: NoteDoc[]): Promise<{ html: string; urls: string[] }> {
  const html = initial ? (isRichNote(initial) ? sanitizeNoteHtml(richHtml(initial)) : plainToHtml(initial)) : "";
  if (!html.includes("data-doc-id")) return { html, urls: [] };
  const dom = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const byId = new Map(docs.map((d) => [d.id, d]));
  const urls: string[] = [];
  for (const img of [...dom.querySelectorAll<HTMLImageElement>("img[data-doc-id]")]) {
    const d = byId.get(img.getAttribute("data-doc-id")!);
    if (!d) {
      img.remove();
      continue;
    }
    try {
      const u = URL.createObjectURL((await fetchVersion(d.version_id, "inline")).blob);
      urls.push(u);
      img.setAttribute("src", u);
      img.setAttribute("alt", d.name);
    } catch {
      img.remove();
    }
  }
  return { html: dom.body.innerHTML, urls };
}

/**
 * Campo da nota (nova ou edição), com editor de texto rico. Ao salvar, as
 * imagens novas vão para o GED e ficam no texto pelo documento (data-doc-id);
 * devolve o HTML (com o prefixo de nota rica) e os documentos usados.
 */
export function NoteEditor({
  entityType,
  entityId,
  initial = "",
  docs = [],
  saveLabel,
  autoFocus,
  onSave,
  onCancel,
  placeholder,
  imageName = "Imagem da nota",
  draftLabel,
  controlRef,
  allowFiles = false,
  onVoiceActivity,
}: {
  /** Pedido de atividade dito no áudio: quem está em volta abre a tela da atividade preenchida. */
  onVoiceActivity?: (activity: VoiceActivity) => void;
  /** Permite anexar arquivos (vão para os Documentos/GED e ficam ligados à nota). */
  allowFiles?: boolean;
  /** Quem está em volta pode saber se há algo digitado e salvar de fora (ex.: botão ✓ do To Do). */
  controlRef?: { current: { dirty: boolean; save: () => Promise<boolean> } | null };
  placeholder?: string;
  /** Começo do nome da imagem no GED. */
  imageName?: string;
  /** Texto do aviso de "não salvo" (padrão: nota). */
  draftLabel?: string;
  /** Onde as imagens coladas ficam vinculadas no GED (a tarefa do To Do também). */
  entityType: NoteEntity | "todo";
  entityId: string;
  initial?: string;
  docs?: NoteDoc[];
  saveLabel: string;
  autoFocus?: boolean;
  onSave: (body: string, imageDocIds: string[]) => Promise<void>;
  onCancel?: () => void;
}) {
  const editor = useRef<RichEditorHandle>(null);
  /** HTML inicial (com as imagens do GED já carregadas); null = carregando. */
  const [start, setStart] = useState<string | null>(() => (!initial ? "" : !initial.includes("data-doc-id") && !/\[imagem:/.test(initial) ? (isRichNote(initial) ? sanitizeNoteHtml(richHtml(initial)) : plainToHtml(initial)) : null));
  const [html, setHtml] = useState(start ?? "");
  /** Último áudio ditado (pode ir para os Documentos junto com a nota). */
  const [dictated, setDictated] = useState<{ audio: File; polished: boolean; raw: string; kept: boolean; activity: VoiceActivity | null } | null>(null);
  /** Arquivos anexados (não imagem no texto): vão para o GED ao salvar. */
  const [attachments, setAttachments] = useState<File[]>([]);
  /** Último resumo de transcrição de reunião (a atividade da próxima reunião pode ser reaberta). */
  const [meeting, setMeeting] = useState<{ fileName: string; truncated: boolean; activity: VoiceActivity | null } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  useEffect(() => {
    if (start !== null) return;
    let urls: string[] = [];
    void editorHtml(initial, docs).then((r) => {
      urls = r.urls;
      setStart(r.html);
      setHtml(r.html);
    });
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const empty = (h: string) => !h.replace(/<p><\/p>/g, "").trim() || (!htmlTextLength(h) && !/<(img|iframe|table|hr)\b/.test(h));
  // Texto ou imagem ainda não salvos: avisa antes de fechar o cartão (a aba pode ser trocada sem perder).
  const dirty = start !== null && (normalize(html) !== normalize(start) || attachments.length > 0);
  useDraft(draftLabel ?? (onCancel ? "Edição de nota" : "Nota nova"), dirty, "notas");

  /** Texto (ditado, resumo) entra onde está o cursor (ou no fim). */
  const insertText = (text: string) => editor.current?.insertHtml(plainToHtml(text));
  const insertHtml = (h: string) => editor.current?.insertHtml(h);

  /** Anexa arquivos (fora do texto). Devolve false se não havia arquivo. */
  const addFiles = (files: File[]): boolean => {
    if (!allowFiles || !files.length) return false;
    setError(null);
    const big = files.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (big) {
      setError(`"${big.name}" passa de 25 MB.`);
      return true;
    }
    setAttachments((list) => [...list, ...files.filter((f) => !list.some((x) => x.name === f.name && x.size === f.size))]);
    return true;
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      const current = editor.current?.getHtml() ?? html;
      const pending = editor.current?.pendingImages() ?? new Map<string, File>();
      const dom = new DOMParser().parseFromString(`<body>${current}</body>`, "text/html");
      const fresh = [...dom.querySelectorAll<HTMLImageElement>("img")].filter((i) => !i.getAttribute("data-doc-id") && pending.has(i.getAttribute("src") ?? ""));
      if (fresh.some((i) => (pending.get(i.getAttribute("src")!)?.size ?? 0) > MAX_UPLOAD_BYTES)) throw new Error("A imagem passa de 25 MB.");
      if (fresh.length) {
        const types = (await call("documentTypes.list", {})).filter((t) => t.active);
        const typeId = (types.find((t) => t.name === "Foto/imagem") ?? types[0])?.id;
        if (!typeId) throw new Error("Cadastre um tipo de documento em Configurações → Documentos (GED) para guardar as imagens.");
        const stamp = formatDateTime(new Date().toISOString());
        for (const [n, img] of fresh.entries()) {
          const f = pending.get(img.getAttribute("src")!)!;
          const name = `${imageName} - ${stamp}${fresh.length > 1 ? ` (${n + 1})` : ""}`;
          const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
          const file = new File([f], `${name.replace(/[\\/:*?"<>|]/g, "-")}.${ext}`, { type: f.type });
          const docId = (await createDocumentsFrom([{ file, name }], typeId, { type: entityType, id: entityId })).ids[0];
          if (docId) img.setAttribute("data-doc-id", docId);
        }
      }
      // Imagem do GED guarda só a referência; imagem sem documento (blob perdido) sai.
      for (const img of [...dom.querySelectorAll<HTMLImageElement>("img")]) {
        if (img.getAttribute("data-doc-id")) img.removeAttribute("src");
        else if ((img.getAttribute("src") ?? "").startsWith("blob:")) img.remove();
      }
      let out = sanitizeNoteHtml(dom.body.innerHTML);
      const ids = [...new Set([...out.matchAll(/data-doc-id="([\w-]+)"/g)].map((m) => m[1]!))];
      if (attachments.length) {
        const types = (await call("documentTypes.list", {})).filter((t) => t.active);
        const docType = (types.find((t) => t.name === "Outros") ?? types[0])?.id;
        if (!docType) throw new Error("Cadastre um tipo de documento em Configurações → Documentos (GED) para guardar os arquivos.");
        const made = await createDocumentsFrom(
          attachments.map((file) => ({ file, name: file.name.replace(/\.[^.]+$/, "") || file.name })),
          docType,
          { type: entityType, id: entityId },
        );
        ids.push(...made.ids);
        if (empty(out)) out = `<p>${attachments.length > 1 ? "Arquivos anexados" : "Arquivo anexado"}: ${attachments.map((f) => escapeHtml(f.name)).join(", ")}</p>`;
      }
      await onSave(`${RICH_PREFIX}${out}`, ids);
      setAttachments([]);
      setMeeting(null);
      setDictated(null);
      setStart("");
      setHtml("");
      setEditorKey((k) => k + 1);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  if (controlRef) controlRef.current = { dirty, save };
  useEffect(() => {
    if (!controlRef) return;
    return () => {
      controlRef.current = null;
    };
  }, [controlRef]);

  return (
    <div data-note-editor>
      {start === null ? (
        <p className="flex items-center gap-2 rounded-lg border border-warning-200 bg-warning-25 px-4 py-3 text-theme-sm text-gray-500">
          <Loader2 size={14} className="animate-spin" /> Carregando a nota…
        </p>
      ) : (
        <RichEditor
          key={editorKey}
          ref={editor}
          initialHtml={start}
          onChange={setHtml}
          autoFocus={autoFocus}
          minHeight={autoFocus ? 120 : 72}
          placeholder={placeholder ?? (allowFiles ? "Escreva uma nota… (cole ou arraste imagens e arquivos aqui)" : "Escreva uma nota… (cole ou arraste imagens aqui)")}
          onOtherFiles={addFiles}
          onEscape={onCancel}
          toolbarExtra={<ImproveWithAiButton editor={editor} onError={setError} />}
        />
      )}
      {attachments.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2" data-note-attachments>
          {attachments.map((f) => (
            <span key={`${f.name}-${f.size}`} className="inline-flex max-w-[260px] items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-theme-xs text-gray-700 dark:border-gray-700 dark:bg-white/5 dark:text-gray-300">
              <FileTypeIcon mime={f.type} size={13} />
              <span className="truncate">{f.name}</span>
              <button type="button" title="Tirar o anexo" className="text-gray-400 hover:text-error-600" onClick={() => setAttachments((l) => l.filter((x) => x !== f))}>
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      {dictated && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-theme-xs text-gray-500" data-note-dictated>
          <span>{dictated.polished ? "Texto do áudio transcrito e ajustado pela IA: revise antes de salvar." : "Transcrição do áudio (o ajuste pela IA não respondeu): revise antes de salvar."}</span>
          {dictated.polished && (
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => insertText(`Transcrição original: ${dictated.raw}`)}>
              Incluir a transcrição original
            </button>
          )}
          {dictated.activity && onVoiceActivity && (
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => onVoiceActivity(dictated.activity!)} data-note-voice-activity>
              Abrir a atividade pedida no áudio
            </button>
          )}
          {allowFiles && !dictated.kept && (
            <button
              type="button"
              className="font-medium text-brand-600 hover:underline"
              onClick={() => {
                setAttachments((l) => [...l, dictated.audio]);
                setDictated({ ...dictated, kept: true });
              }}
              data-note-keep-audio
            >
              Guardar o áudio nos Documentos
            </button>
          )}
        </p>
      )}
      {meeting && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-theme-xs text-gray-500" data-note-meeting>
          <span>
            Resumo executivo feito pela IA a partir de “{meeting.fileName}”: revise antes de salvar.
            {meeting.truncated && " A transcrição era muito longa: só o começo foi lido."}
            {allowFiles && " O arquivo vai junto para os Documentos."}
          </span>
          {meeting.activity && onVoiceActivity && (
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => onVoiceActivity(meeting.activity!)} data-note-meeting-activity>
              Abrir a atividade da próxima reunião
            </button>
          )}
        </p>
      )}
      {error && <p className="mt-2 rounded-lg bg-error-50 px-3 py-2 text-theme-sm text-error-700">{error}</p>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-3 text-theme-xs text-gray-400">
          <AudioNoteButton
            onError={setError}
            detectActivity={!!onVoiceActivity}
            onText={(text, audio, info) => {
              insertText(text);
              setDictated({ audio, polished: info.polished, raw: info.raw, kept: false, activity: info.activity });
              if (info.activity) onVoiceActivity?.(info.activity);
            }}
          />
          {entityType !== "todo" && (
            <MeetingTranscriptButton
              cardId={entityType === "deal" ? entityId : null}
              onError={setError}
              onDone={({ html: summary, file, activity, truncated }) => {
                insertHtml(summary);
                if (allowFiles) setAttachments((l) => (l.some((x) => x.name === file.name && x.size === file.size) ? l : [...l, file]));
                setMeeting({ fileName: file.name, truncated, activity });
                if (activity) onVoiceActivity?.(activity);
              }}
            />
          )}
          {allowFiles && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                data-note-file-input
                onChange={(e) => {
                  addFiles([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
              <button type="button" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-brand-600 hover:underline" onClick={() => fileRef.current?.click()} data-note-attach>
                <Paperclip size={13} /> Anexar arquivo
              </button>
            </>
          )}
          <span className="flex items-center gap-1">
            <ImagePlus size={13} /> {allowFiles ? "Imagens e arquivos vão para os Documentos (GED)." : "Imagens vão para o GED e aparecem na nota."}
          </span>
        </span>
        <span className="flex shrink-0 gap-2 whitespace-nowrap">
          {onCancel && (
            <TaButton size="sm" onClick={onCancel}>
              Cancelar
            </TaButton>
          )}
          <TaButton size={onCancel ? "sm" : undefined} variant="primary" disabled={(empty(html) && !attachments.length) || saving || start === null} onClick={() => void save()} data-note-save>
            {saving ? "Salvando…" : saveLabel}
          </TaButton>
        </span>
      </div>
    </div>
  );
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Comparação do HTML para saber se mudou (o editor normaliza espaços e parágrafos vazios). */
const normalize = (h: string) => h.replace(/\s+/g, " ").replace(/<p><\/p>/g, "").replace(/ src="blob:[^"]*"/g, "").trim();
const htmlTextLength = (h: string) => h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim().length;

export function NotesPanel({
  entityType,
  entityId,
  onChanged,
  highlightId,
  onVoiceActivity,
  title,
}: {
  /** Nome do registro (vai no cabeçalho do PDF da nota). */
  title?: string;
  /** Pedido de atividade dito no áudio da nota. */
  onVoiceActivity?: (activity: VoiceActivity) => void;
  entityType: NoteEntity;
  entityId: string;
  onChanged?: () => void;
  /** Nota aberta a partir do histórico: rola até ela e destaca. */
  highlightId?: string | null;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** Nota cujo texto acabou de ser copiado (mostra o "copiado" por um instante). */
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newKey, setNewKey] = useState(0);
  const [viewing, setViewing] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  /** Atividade sendo agendada a partir de uma nota. */
  const [scheduling, setScheduling] = useState<{ title: string; description: string } | null>(null);
  const load = useCallback(() => call("notes.list", { entityType, entityId }).then(setNotes), [entityId]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!highlightId || !notes.length) return;
    listRef.current?.querySelector(`[data-note-id="${highlightId}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlightId, notes]);
  const after = async () => {
    await load();
    onChanged?.();
  };

  return (
    <div>
      <NoteEditor
        key={newKey}
        entityType={entityType}
        entityId={entityId}
        allowFiles
        onVoiceActivity={onVoiceActivity}
        saveLabel="Salvar nota"
        onSave={async (body, imageIds) => {
          await call("notes.add", { entityType, entityId, body, documentIds: imageIds });
          setNewKey((k) => k + 1);
          await after();
        }}
      />
      <ul ref={listRef} className="mt-3 space-y-2">
        {notes.map((n) => {
          const inline = new Set(noteInlineDocIds(n.body));
          const files = n.documents.filter((d) => !inline.has(d.id));
          return (
            <li
              key={n.id}
              data-note-id={n.id}
              className={cn(
                "rounded-lg border p-3 transition-colors",
                n.id === highlightId ? "border-brand-400 bg-brand-25 ring-2 ring-brand-200 dark:bg-brand-500/10" : "border-gray-200 dark:border-gray-800",
              )}
            >
              {editingId === n.id ? (
                <NoteEditor
                  entityType={entityType}
                  entityId={entityId}
                  initial={n.body}
                  docs={n.documents}
                  allowFiles
                  saveLabel="Salvar"
                  autoFocus
                  onCancel={() => setEditingId(null)}
                  onSave={async (body, imageIds) => {
                    // Mantém os arquivos de origem (áudio, recorte) e troca as imagens da nota.
                    const keep = n.documents.filter((d) => !inline.has(d.id)).map((d) => d.id);
                    await call("notes.update", { id: n.id, patch: { body, documentIds: [...keep, ...imageIds] } });
                    setEditingId(null);
                    await after();
                  }}
                />
              ) : (
                <NoteBody note={n} onOpenDoc={setViewing} />
              )}
              {files.length > 0 && (
                // Arquivos de onde a nota veio (ex.: áudio transcrito, recorte): abre a prévia.
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-theme-xs text-gray-400">{files.length > 1 ? "Arquivos:" : "Arquivo:"}</span>
                  {files.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      title={`Ver ${d.filename}`}
                      onClick={() => setViewing(d.id)}
                      className="inline-flex max-w-[260px] items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-0.5 text-theme-xs text-gray-700 hover:border-brand-300 hover:text-brand-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                    >
                      <FileTypeIcon mime={d.mime} size={13} />
                      <span className="truncate">{d.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {editingId !== n.id && (
                <div className="mt-2 flex items-center gap-3 text-theme-xs text-gray-400">
                  <span>
                    {formatDateTime(n.created_at)}
                    {n.edited_at && <span title={`Editada em ${formatDateTime(n.edited_at)}`}> · editada</span>}
                  </span>
                  {entityType !== "activity" && (
                    <button
                      type="button"
                      className="ml-auto hover:text-brand-600"
                      title="Agendar atividade (título = 1ª linha da nota; descrição = o resto)"
                      aria-label="Agendar atividade a partir da nota"
                      data-note-schedule
                      onClick={() => setScheduling(noteToActivity(n.body))}
                    >
                      <CalendarPlus size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={cn(entityType === "activity" && "ml-auto", "hover:text-brand-600", copiedId === n.id && "text-success-600")}
                    title={copiedId === n.id ? "Copiado" : "Copiar o texto da nota"}
                    aria-label="Copiar nota"
                    data-note-copy
                    onClick={async () => {
                      // Texto rico: copia com a formatação (HTML) e também como texto.
                      const text = noteBodyText(n.body);
                      if (isRichNote(n.body) && typeof ClipboardItem !== "undefined")
                        await navigator.clipboard.write([
                          new ClipboardItem({ "text/html": new Blob([sanitizeNoteHtml(richHtml(n.body))], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) }),
                        ]);
                      else await navigator.clipboard.writeText(text);
                      setCopiedId(n.id);
                      setTimeout(() => setCopiedId((c) => (c === n.id ? null : c)), 1500);
                    }}
                  >
                    {copiedId === n.id ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                  <button
                    type="button"
                    className={cn("hover:text-brand-600", exporting === n.id && "text-brand-600")}
                    title="Exportar a nota em PDF"
                    aria-label="Exportar nota em PDF"
                    data-note-pdf
                    disabled={exporting === n.id}
                    onClick={async () => {
                      setExporting(n.id);
                      try {
                        const { exportNotePdf } = await import("../../lib/notePdf");
                        const author = n.created_by ? ((await call("users.list", { includeInactive: true }).catch(() => [])).find((u) => u.id === n.created_by)?.name ?? null) : null;
                        await exportNotePdf(n, { title: title ?? null, author });
                      } catch (e) {
                        alert(`Não foi possível gerar o PDF: ${errorText(e)}`);
                      } finally {
                        setExporting(null);
                      }
                    }}
                  >
                    {exporting === n.id ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
                  </button>
                  <button type="button" className="hover:text-brand-600" title="Editar" aria-label="Editar nota" onClick={() => setEditingId(n.id)}>
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className={cn("hover:text-brand-600", n.pinned && "text-brand-600")}
                    title={n.pinned ? "Desafixar" : "Fixar"}
                    onClick={async () => {
                      await call("notes.update", { id: n.id, patch: { pinned: !n.pinned } });
                      await after();
                    }}
                  >
                    <Pin size={14} />
                  </button>
                  <button
                    type="button"
                    className="hover:text-error-600"
                    title="Excluir"
                    onClick={async () => {
                      if (!confirm("Excluir esta nota? Vai para a lixeira, de onde pode ser restaurado.")) return;
                      await call("notes.delete", { id: n.id });
                      await after();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </li>
          );
        })}
        {notes.length === 0 && <p className="text-theme-sm text-gray-400">Nenhuma nota.</p>}
      </ul>
      {viewing && <DocumentViewer documentId={viewing} onClose={() => setViewing(null)} />}
      {scheduling && entityType !== "activity" && (
        <Suspense fallback={null}>
          <TaskModal
            request={{
              ...(entityType === "deal" ? { dealId: entityId } : entityType === "person" ? { personId: entityId } : { organizationId: entityId }),
              fromNote: scheduling,
            }}
            onClose={() => setScheduling(null)}
            onSaved={() => {
              setScheduling(null);
              void after();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
