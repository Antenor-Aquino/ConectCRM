// Anotações (spec 27): bloco de anotações pessoal no estilo do Google Keep.
// Esquerda: Notas, marcadores, Editar marcadores e Arquivo. Centro: pesquisa,
// "Criar uma nota…", Fixadas e Outras em mosaico (ou lista), com arrastar e
// soltar para mudar a ordem. Clicar numa anotação abre a edição.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, Bell, Briefcase, Building2, Check, CheckSquare, Copy, ImagePlus, LayoutGrid, Lightbulb, MoreVertical, Palette, Pencil, Pin, PinOff, Plus, Rows3, Search, Tag, Trash2, User, X } from "lucide-react";
import { TaButton, TaModal, TaSelect, cn } from "@tailadmin";
import { call } from "../../rpc/client";
import type { Annotation, AnnotationColor, AnnotationLabel } from "../../db/annotations";
import { createDocumentsFrom } from "../../lib/documentFiles";
import { errorText } from "../../lib/errors";
import { formatDateTime } from "../../lib/format";
import { DocumentViewer } from "../documents/DocumentViewer";
import { LinkedText } from "../ui/LinkedText";
import { Popover } from "../ui/Popover";
import { AnnotationEditor, draftEmpty, draftInput, draftOf, emptyDraft, linksOf, MenuItem, ToolButton, type Draft } from "./AnnotationEditor";
import { useDocumentNav } from "../documents/docUi";
import { TaskModal } from "../tasks/TaskModal";
import type { Pipeline, Stage } from "../../db/pipelines";
import { reminderText, type DraftLinks, type LinkType } from "./annotationUi";
import { AnnotationImageView, colorStyle, ColorPalette, LabelColorPalette, labelHex, LabelPicker, NOTE_BG } from "./annotationUi";

type View = { kind: "notes" } | { kind: "archive" } | { kind: "label"; id: string };
const LAYOUT_KEY = "conectcrm-annotations-layout";

const readLayout = (): "grid" | "list" => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
};

/** Guarda imagens no GED (tipo Foto/imagem), vinculadas à anotação. */
async function uploadImages(annotationId: string, files: File[]): Promise<void> {
  if (!files.length) return;
  const types = (await call("documentTypes.list", {})).filter((t) => t.active);
  const typeId = (types.find((t) => t.name === "Foto/imagem") ?? types[0])?.id;
  if (!typeId) throw new Error("Cadastre um tipo de documento em Configurações → Documentos (GED) para guardar as imagens.");
  const stamp = formatDateTime(new Date().toISOString());
  const items = files.map((f, i) => {
    const name = `Imagem da anotação - ${stamp}${files.length > 1 ? ` (${i + 1})` : ""}`;
    const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
    return { file: new File([f], `${name.replace(/[\\/:*?"<>|]/g, "-")}.${ext}`, { type: f.type }), name };
  });
  await createDocumentsFrom(items, typeId, { type: "annotation", id: annotationId });
}

/** Anotação já salva → texto da descrição (texto ou itens abertos da lista). */
const annotationText = (a: Annotation) => (a.kind === "list" ? a.items.filter((i) => !i.done).map((i) => `- ${i.text}`).join("\n") : (a.body ?? ""));

export function AnnotationsView({
  openId,
  onOpened,
  embedded,
}: {
  /** Abrir esta anotação (aviso do lembrete). */
  openId?: string | null;
  onOpened?: () => void;
  /** Aba "Anotações" do cartão: só as ligadas a ele; as novas já nascem ligadas. */
  embedded?: { dealId: string; dealTitle: string; pipelineId: string };
} = {}) {
  const nav = useDocumentNav();
  const [view, setView] = useState<View>({ kind: "notes" });
  const [search, setSearch] = useState("");
  const [layout, setLayout] = useState(readLayout);
  const [list, setList] = useState<Annotation[]>([]);
  const [labels, setLabels] = useState<AnnotationLabel[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [editLabels, setEditLabels] = useState(false);
  const [viewDoc, setViewDoc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  /** Aberta pelo aviso (pode estar arquivada, fora da lista). */
  const [opened, setOpened] = useState<Annotation | null>(null);
  /** Transformar em atividade / To Do / cartão. */
  const [convert, setConvert] = useState<{ kind: "activity" | "todo" | "card"; a: Annotation } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [l, labs] = await Promise.all([
      call(
        "annotations.list",
        embedded
          ? { dealId: embedded.dealId, search: search.trim() || undefined }
          : {
              view: view.kind === "archive" ? "archive" : "notes",
              labelId: view.kind === "label" ? view.id : undefined,
              search: search.trim() || undefined,
            },
      ),
      call("annotations.labels"),
    ]);
    setList(l);
    setLabels(labs);
  }, [view, search, embedded?.dealId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!openId) return;
    void call("annotations.get", { id: openId }).then((a) => {
      if (a) {
        setOpened(a);
        setEditing(a.id);
      }
      onOpened?.();
    });
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Lista: cada item aberto vira uma tarefa do To Do; texto: uma tarefa. Ligadas ao cartão/contato da anotação. */
  const sendToTodo = async (a: Annotation) => {
    const base = { dealId: a.deal_id, personId: a.person_id };
    try {
      if (a.kind === "list") {
        const open = a.items.filter((i) => !i.done);
        if (!open.length) throw new Error("A lista não tem itens abertos para mandar ao To Do.");
        for (const i of open) await call("todo.taskCreate", { title: i.text, notes: a.title ? `Da anotação “${a.title}”` : null, ...base });
        setNotice(`${open.length} ${open.length === 1 ? "tarefa criada" : "tarefas criadas"} no To Do.`);
      } else {
        const first = (a.body ?? "").split("\n").find((l) => l.trim()) ?? "";
        await call("todo.taskCreate", { title: (a.title || first || "Anotação").slice(0, 300), notes: a.title ? a.body : (a.body ?? "").split("\n").slice(1).join("\n") || null, ...base });
        setNotice("Tarefa criada no To Do.");
      }
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const openLink = (type: LinkType, l: { id: string; pipelineId?: string | null }) => {
    if (!nav) return;
    if (type === "deal" && l.pipelineId) nav.openCard(l.pipelineId, l.id);
    else if (type === "person") nav.openPerson(l.id);
    else if (type === "organization") nav.openOrganization(l.id);
  };
  useEffect(() => {
    const t = setTimeout(() => void load(), search ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
    await load();
  };
  const createLabel = async (name: string): Promise<string | null> => {
    try {
      const id = await call("annotations.labelCreate", { name });
      setLabels(await call("annotations.labels"));
      return id;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  };

  const pinned = list.filter((a) => a.pinned);
  const others = list.filter((a) => !a.pinned);
  const canDrag = !embedded && view.kind === "notes" && !search.trim();
  const dropBefore = (target: Annotation) => {
    if (!drag || drag === target.id) return;
    const from = list.find((a) => a.id === drag);
    if (!from || !!from.pinned !== !!target.pinned) return;
    const ids = list.map((a) => a.id).filter((id) => id !== drag);
    ids.splice(ids.indexOf(target.id), 0, drag);
    setList(ids.map((id) => list.find((a) => a.id === id)!));
    void run(() => call("annotations.reorder", { ids }));
  };
  const title = view.kind === "archive" ? "Arquivo" : view.kind === "label" ? (labels.find((l) => l.id === view.id)?.name ?? "Marcador") : "Notas";
  const editingNote = list.find((a) => a.id === editing) ?? (opened?.id === editing ? opened : null);
  const embeddedLinks: DraftLinks | undefined = embedded ? { deal: { id: embedded.dealId, label: embedded.dealTitle, pipelineId: embedded.pipelineId } } : undefined;

  const section = (items: Annotation[], label: string | null) =>
    items.length > 0 && (
      <section className="mb-6">
        {label && <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</p>}
        <div className={layout === "grid" ? (embedded ? "columns-[210px] gap-3" : "columns-[240px] gap-4") : "mx-auto max-w-2xl space-y-3"} data-annotation-grid>
          {items.map((a) => (
            <AnnotationCard
              key={a.id}
              a={a}
              labels={labels}
              grid={layout === "grid"}
              dragging={drag === a.id}
              highlight={dropOn === a.id}
              drag={
                canDrag
                  ? {
                      onDragStart: (e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", a.title ?? "");
                        setDrag(a.id);
                      },
                      onDragEnd: () => {
                        setDrag(null);
                        setDropOn(null);
                      },
                      onDragOver: (e) => {
                        if (!drag || drag === a.id) return;
                        e.preventDefault();
                        setDropOn(a.id);
                      },
                      onDragLeave: () => setDropOn((d) => (d === a.id ? null : d)),
                      onDrop: (e) => {
                        e.preventDefault();
                        dropBefore(a);
                        setDrag(null);
                        setDropOn(null);
                      },
                    }
                  : undefined
              }
              onOpen={() => setEditing(a.id)}
              onPatch={(patch) => void run(() => call("annotations.update", { id: a.id, patch }))}
              onDelete={() => void run(() => call("annotations.delete", { id: a.id }))}
              onCopy={() => void run(() => call("annotations.duplicate", { id: a.id }))}
              onCreateLabel={createLabel}
              onOpenImage={setViewDoc}
              onOpenLink={openLink}
            />
          ))}
        </div>
      </section>
    );

  return (
    <div className="flex gap-5" data-annotations>
      {!embedded && (
      <aside className="w-60 shrink-0 self-start rounded-2xl border border-gray-200 bg-white py-2 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
        <SideItem active={view.kind === "notes"} icon={<Lightbulb size={18} />} label="Notas" onClick={() => setView({ kind: "notes" })} />
        {labels.map((l) => (
          <SideItem
            key={l.id}
            active={view.kind === "label" && view.id === l.id}
            icon={<Tag size={18} fill={labelHex(l.color) ? `${labelHex(l.color)}33` : "none"} />}
            color={labelHex(l.color)}
            label={l.name}
            count={l.count}
            onClick={() => setView({ kind: "label", id: l.id })}
          />
        ))}
        <SideItem active={false} icon={<Pencil size={18} />} label="Editar marcadores" onClick={() => setEditLabels(true)} />
        <SideItem active={view.kind === "archive"} icon={<Archive size={18} />} label="Arquivo" onClick={() => setView({ kind: "archive" })} />
        <p className="px-5 pt-2 text-[11px] text-gray-400">Excluídas vão para a Lixeira do CRM.</p>
      </aside>
      )}

      <div className="min-w-0 flex-1">
        <div className="mb-4 flex items-center gap-3">
          <div className="relative max-w-xl flex-1">
            <Search size={16} className="absolute left-3.5 top-3 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar nas anotações"
              data-annotation-search
              className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pl-10 pr-9 text-theme-sm focus:border-brand-300 focus:bg-white focus:outline-none dark:border-gray-800 dark:bg-white/5"
            />
            {search && (
              <button type="button" title="Limpar" onClick={() => setSearch("")} className="absolute right-3 top-3 text-gray-400">
                <X size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            title={layout === "grid" ? "Visualização em lista" : "Visualização em grade"}
            onClick={() => {
              const next = layout === "grid" ? "list" : "grid";
              setLayout(next);
              try {
                localStorage.setItem(LAYOUT_KEY, next);
              } catch {
                /* só preferência */
              }
            }}
            className="rounded-full p-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
            data-annotation-layout
          >
            {layout === "grid" ? <Rows3 size={19} /> : <LayoutGrid size={19} />}
          </button>
          {!embedded && <span className="ml-auto text-theme-sm font-semibold text-gray-800 dark:text-white/90">{title}</span>}
        </div>

        {error && <p className="mb-3 rounded-lg bg-error-50 px-3 py-2 text-theme-sm text-error-700">{error}</p>}
        {notice && (
          <p className="mb-3 flex items-center justify-between rounded-lg bg-success-50 px-3 py-2 text-theme-sm text-success-700" data-annotation-notice>
            {notice}
            <button type="button" onClick={() => setNotice(null)}>
              <X size={14} />
            </button>
          </p>
        )}

        {view.kind !== "archive" && (
          <Composer
            labels={labels}
            defaultLabelId={view.kind === "label" ? view.id : null}
            defaultLinks={embeddedLinks}
            onCreateLabel={createLabel}
            onSaved={() => void load()}
            onError={setError}
          />
        )}

        {list.length === 0 ? (
          <p className="py-16 text-center text-theme-sm text-gray-400" data-annotations-empty>
            {search ? "Nenhuma anotação encontrada." : embedded ? "Suas anotações ligadas a este cartão aparecem aqui (só você as vê)." : view.kind === "archive" ? "As anotações arquivadas aparecem aqui." : "As anotações que você adicionar aparecem aqui."}
          </p>
        ) : !embedded && view.kind === "notes" && !search ? (
          <>
            {section(pinned, pinned.length ? "Fixadas" : null)}
            {section(others, pinned.length ? "Outras" : null)}
          </>
        ) : (
          section(list, null)
        )}
      </div>

      {editingNote && (
        <EditModal
          a={editingNote}
          labels={labels}
          onCreateLabel={createLabel}
          onClose={() => {
            setEditing(null);
            setOpened(null);
            void load();
          }}
          onError={setError}
          onOpenImage={setViewDoc}
          onOpenLink={openLink}
          onAction={(kind, a) => (kind === "todo" ? void sendToTodo(a) : setConvert({ kind, a }))}
        />
      )}
      {convert?.kind === "activity" && (
        <TaskModal
          request={{
            dealId: convert.a.deal_id ?? undefined,
            personId: convert.a.person_id ?? undefined,
            organizationId: convert.a.organization_id ?? undefined,
            fromTodo: {
              title: convert.a.title || annotationText(convert.a).split("\n")[0]!.replace(/^- /, "") || "Atividade",
              description: annotationText(convert.a) || null,
              dueDate: convert.a.remind_at ? convert.a.remind_at.slice(0, 10) : null,
            },
          }}
          onClose={() => setConvert(null)}
          onSaved={() => {
            setConvert(null);
            setNotice("Atividade criada a partir da anotação.");
          }}
        />
      )}
      {convert?.kind === "card" && (
        <CardFromAnnotation
          a={convert.a}
          onClose={() => setConvert(null)}
          onDone={(msg) => {
            setConvert(null);
            setNotice(msg);
            void load();
          }}
        />
      )}
      {editLabels && <LabelsModal labels={labels} onClose={() => setEditLabels(false)} onChanged={() => void load()} />}
      {viewDoc && <DocumentViewer documentId={viewDoc} onClose={() => setViewDoc(null)} onChanged={() => void load()} />}
    </div>
  );
}

function SideItem({ active, icon, label, count, onClick, color }: { active: boolean; icon: React.ReactNode; label: string; count?: number; onClick: () => void; color?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-annotation-side={label}
      className={cn(
        "flex w-full items-center gap-4 rounded-r-full py-2.5 pl-5 pr-3 text-left text-theme-sm",
        active ? "bg-yellow-100 font-semibold text-gray-900 dark:bg-yellow-500/20 dark:text-white" : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
      )}
    >
      <span className="shrink-0 text-gray-600 dark:text-gray-400" style={color ? { color } : undefined} data-annotation-side-color={color}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate" style={color ? { color } : undefined}>
        {label}
      </span>
      {!!count && <span className="text-[11px] text-gray-400">{count}</span>}
    </button>
  );
}

/** "Criar uma nota…": fechada, uma linha; aberta, o editor. Fechar (ou clicar fora) salva. */
function Composer({
  labels,
  defaultLabelId,
  defaultLinks,
  onCreateLabel,
  onSaved,
  onError,
}: {
  labels: AnnotationLabel[];
  defaultLabelId: string | null;
  defaultLinks?: DraftLinks;
  onCreateLabel: (name: string) => Promise<string | null>;
  onSaved: () => void;
  onError: (m: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [focus, setFocus] = useState<"title" | "body">("body");
  /** Já gravada (ao colar imagem antes de fechar). */
  const [savedId, setSavedId] = useState<string | null>(null);
  const [images, setImages] = useState<Annotation["images"]>([]);
  const box = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const state = useRef({ draft, savedId, images, open });
  state.current = { draft, savedId, images, open };

  const start = (kind: "text" | "list", f: "title" | "body" = "body") => {
    setDraft(emptyDraft({ kind, labelIds: defaultLabelId ? [defaultLabelId] : [], links: defaultLinks ?? {} }));
    setFocus(f);
    setSavedId(null);
    setImages([]);
    setOpen(true);
  };
  const ensureSaved = async (): Promise<string> => {
    const s = state.current;
    if (s.savedId) return s.savedId;
    const id = await call("annotations.create", draftInput(s.draft));
    setSavedId(id);
    return id;
  };
  const close = useCallback(async () => {
    const s = state.current;
    if (!s.open || busy.current) return;
    busy.current = true;
    try {
      if (s.savedId) await call("annotations.update", { id: s.savedId, patch: draftInput(s.draft) });
      else if (!draftEmpty(s.draft)) await call("annotations.create", draftInput(s.draft));
      onError(null);
      setOpen(false);
      onSaved();
    } catch (e) {
      onError(errorText(e));
    } finally {
      busy.current = false;
    }
  }, [onSaved, onError]);
  // Clicar fora fecha e salva (como no Keep). Popovers e janelas abertas por cima ficam dentro da caixa.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) void close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);

  const addImages = async (files: File[]) => {
    try {
      const id = await ensureSaved();
      await uploadImages(id, files);
      const a = await call("annotations.get", { id });
      setImages(a?.images ?? []);
      onSaved();
    } catch (e) {
      onError(errorText(e));
    }
  };

  return (
    <div ref={box} className="mx-auto mb-8 max-w-xl" data-annotation-composer>
      {!open ? (
        <div className="flex items-center rounded-lg border border-gray-200 bg-white px-4 shadow-theme-md dark:border-gray-700 dark:bg-gray-900">
          <button type="button" onClick={() => start("text")} className="h-12 flex-1 text-left text-theme-sm font-medium text-gray-500" data-annotation-new>
            Criar uma nota…
          </button>
          <ToolButton title="Nova lista" onClick={() => start("list")} data-annotation-new-list>
            <CheckSquare size={19} />
          </ToolButton>
          <ToolButton
            title="Nova nota com imagem"
            onClick={() => {
              start("text", "title");
              setTimeout(() => box.current?.querySelector<HTMLInputElement>('input[type="file"]')?.click(), 50);
            }}
          >
            <ImagePlus size={19} />
          </ToolButton>
        </div>
      ) : (
        <div style={colorStyle(draft.color)} className={cn(NOTE_BG, "rounded-lg border border-gray-200 shadow-theme-lg dark:border-gray-700")}>
          <AnnotationEditor
            draft={draft}
            onChange={setDraft}
            labels={labels}
            onCreateLabel={onCreateLabel}
            images={images}
            onAddImages={(f) => void addImages(f)}
            onClose={() => void close()}
            autoFocus={focus}
          />
        </div>
      )}
    </div>
  );
}

function AnnotationCard({
  a,
  labels,
  grid,
  dragging,
  highlight,
  drag,
  onOpen,
  onPatch,
  onDelete,
  onCopy,
  onCreateLabel,
  onOpenImage,
  onOpenLink,
}: {
  onOpenLink: (type: LinkType, l: { id: string; pipelineId?: string | null }) => void;
  a: Annotation;
  labels: AnnotationLabel[];
  grid: boolean;
  dragging: boolean;
  highlight: boolean;
  drag?: Pick<React.HTMLAttributes<HTMLDivElement>, "onDragStart" | "onDragEnd" | "onDragOver" | "onDragLeave" | "onDrop">;
  onOpen: () => void;
  onPatch: (patch: { pinned?: boolean; archived?: boolean; color?: AnnotationColor; labelIds?: string[]; items?: { id?: string; text: string; done?: boolean }[] }) => void;
  onDelete: () => void;
  onCopy: () => void;
  onCreateLabel: (name: string) => Promise<string | null>;
  onOpenImage: (id: string) => void;
}) {
  const [pop, setPop] = useState<"color" | "labels" | "more" | null>(null);
  const open = a.items.filter((i) => !i.done);
  const done = a.items.filter((i) => i.done);
  const empty = !a.title && !a.body && !a.items.length && !a.images.length;
  return (
    <div
      draggable={!!drag && !pop}
      {...drag}
      style={colorStyle(a.color)}
      data-annotation={a.title || a.body?.slice(0, 30) || a.id}
      className={cn(
        NOTE_BG,
        "group relative mb-4 break-inside-avoid rounded-lg border border-gray-200 transition-shadow hover:shadow-theme-md dark:border-gray-700",
        a.color !== "default" && "border-transparent",
        dragging && "opacity-40",
        highlight && "ring-2 ring-brand-400",
        !grid && "mb-0",
      )}
    >
      {a.images.length > 0 && (
        <div className={cn("grid gap-0.5 overflow-hidden rounded-t-lg", a.images.length > 1 && "grid-cols-2")} onClick={onOpen}>
          {a.images.slice(0, 4).map((im) => (
            <AnnotationImageView key={im.id} image={im} className="max-h-60 cursor-pointer" />
          ))}
        </div>
      )}
      <button
        type="button"
        title={a.pinned ? "Desafixar" : "Fixar"}
        onClick={() => onPatch({ pinned: !a.pinned })}
        className="absolute right-1.5 top-1.5 z-10 rounded-full bg-[var(--note-bg)] p-1.5 text-gray-600 opacity-0 hover:bg-black/5 group-hover:opacity-100 dark:bg-[var(--note-bg-dark)] dark:text-gray-300"
        data-annotation-card-pin
      >
        {a.pinned ? <PinOff size={16} /> : <Pin size={16} />}
      </button>
      <div className="cursor-default px-4 pb-1 pt-3" onClick={onOpen}>
        {a.title && <p className="mb-1.5 pr-6 text-base font-medium leading-snug text-gray-900 dark:text-white/90">{a.title}</p>}
        {a.kind === "text" && a.body && (
          <div className="line-clamp-[18] whitespace-pre-wrap break-words text-theme-sm leading-6 text-gray-800 dark:text-gray-200">
            <LinkedText text={a.body} />
          </div>
        )}
        {a.kind === "list" && (
          <ul className="space-y-0.5">
            {open.slice(0, 10).map((i) => (
              <li key={i.id} className="flex items-start gap-2 text-theme-sm leading-6 text-gray-800 dark:text-gray-200">
                <input
                  type="checkbox"
                  checked={false}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onPatch({ items: a.items.map((x) => ({ id: x.id, text: x.text, done: x.id === i.id ? true : !!x.done })) })}
                  className="mt-1.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-gray-600"
                  aria-label={`Concluir ${i.text}`}
                />
                <span className="break-words">{i.text}</span>
              </li>
            ))}
            {open.length > 10 && <li className="pl-6 text-theme-xs text-gray-500">…</li>}
          </ul>
        )}
        {a.kind === "list" && done.length > 0 && <p className="mt-1 border-t border-black/10 pt-1 pl-6 text-theme-xs text-gray-500 dark:border-white/10">+ {done.length} {done.length === 1 ? "item concluído" : "itens concluídos"}</p>}
        {empty && <p className="text-theme-sm text-gray-400">Nota vazia</p>}
        {(a.remind_at || a.deal_id || a.person_id || a.organization_id) && (
          <div className="mt-2 flex flex-wrap gap-1.5" data-annotation-card-chips>
            {a.remind_at && (
              <span className={cn("inline-flex items-center gap-1 rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] dark:bg-white/10", a.reminded_at ? "text-gray-500 line-through" : "text-gray-700 dark:text-gray-300")}>
                <Bell size={11} /> {reminderText(a.remind_at)}
              </span>
            )}
            {(Object.entries(linksOf(a)) as [LinkType, { id: string; label: string; pipelineId?: string | null }][]).map(([type, l]) => (
              <button
                key={type}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLink(type, l);
                }}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] text-gray-700 hover:underline dark:bg-white/10 dark:text-gray-300"
                title={`Abrir ${type === "deal" ? "cartão" : type === "person" ? "contato" : "organização"}`}
              >
                {type === "deal" ? <Briefcase size={11} /> : type === "person" ? <User size={11} /> : <Building2 size={11} />}
                <span className="truncate">{l.label}</span>
              </button>
            ))}
          </div>
        )}
        {a.labels.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {a.labels.map((l) => (
              <span
                key={l.id}
                className="rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] text-gray-700 dark:bg-white/10 dark:text-gray-300"
                style={labelHex(l.color) ? { background: `${labelHex(l.color)}26`, color: labelHex(l.color), fontWeight: 500 } : undefined}
                data-annotation-chip={l.name}
              >
                {l.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className={cn("flex items-center gap-0.5 px-1.5 pb-1 text-gray-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-gray-300", pop && "opacity-100")}>
        <span className="relative">
          <ToolButton title="Cor de fundo" onClick={() => setPop(pop === "color" ? null : "color")}>
            <Palette size={16} />
          </ToolButton>
          <Popover open={pop === "color"} onClose={() => setPop(null)}>
            <ColorPalette
              value={a.color}
              onChange={(c) => {
                setPop(null);
                onPatch({ color: c });
              }}
            />
          </Popover>
        </span>
        <span className="relative">
          <ToolButton title="Marcadores" onClick={() => setPop(pop === "labels" ? null : "labels")}>
            <Tag size={16} />
          </ToolButton>
          <Popover open={pop === "labels"} onClose={() => setPop(null)}>
            <LabelPickerInline a={a} labels={labels} onPatch={onPatch} onCreateLabel={onCreateLabel} />
          </Popover>
        </span>
        <ToolButton title={a.archived_at ? "Desarquivar" : "Arquivar"} onClick={() => onPatch({ archived: !a.archived_at })} data-annotation-card-archive>
          {a.archived_at ? <ArchiveRestore size={16} /> : <Archive size={16} />}
        </ToolButton>
        <span className="relative">
          <ToolButton title="Mais" onClick={() => setPop(pop === "more" ? null : "more")} data-annotation-card-more>
            <MoreVertical size={16} />
          </ToolButton>
          <Popover open={pop === "more"} onClose={() => setPop(null)} className="w-48 py-1">
            <MenuItem onClick={() => { setPop(null); onDelete(); }} icon={<Trash2 size={15} />}>
              Excluir anotação
            </MenuItem>
            <MenuItem onClick={() => { setPop(null); onCopy(); }} icon={<Copy size={15} />}>
              Fazer uma cópia
            </MenuItem>
            {a.images.map((im) => (
              <MenuItem key={im.id} onClick={() => { setPop(null); onOpenImage(im.id); }} icon={<ImagePlus size={15} />}>
                Abrir imagem no GED
              </MenuItem>
            ))}
          </Popover>
        </span>
      </div>
    </div>
  );
}

function LabelPickerInline({
  a,
  labels,
  onPatch,
  onCreateLabel,
}: {
  a: Annotation;
  labels: AnnotationLabel[];
  onPatch: (p: { labelIds: string[] }) => void;
  onCreateLabel: (name: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState(a.labels.map((l) => l.id));
  return (
    <LabelPicker
      labels={labels}
      value={value}
      onCreate={onCreateLabel}
      onChange={(ids) => {
        setValue(ids);
        onPatch({ labelIds: ids });
      }}
    />
  );
}

/** Janela de uma anotação existente: edita tudo; fechar salva o que mudou. */
function EditModal({
  a,
  labels,
  onCreateLabel,
  onClose,
  onError,
  onOpenImage,
  onOpenLink,
  onAction,
}: {
  onOpenLink: (type: LinkType, l: { id: string; pipelineId?: string | null }) => void;
  /** Recebe a anotação já salva com o que foi editado. */
  onAction: (kind: "activity" | "todo" | "card", a: Annotation) => void;
  a: Annotation;
  labels: AnnotationLabel[];
  onCreateLabel: (name: string) => Promise<string | null>;
  onClose: () => void;
  onError: (m: string | null) => void;
  onOpenImage: (id: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(a));
  const [images, setImages] = useState(a.images);
  const original = useMemo(() => JSON.stringify(draftInput(draftOf(a))), [a]);
  const save = async () => {
    if (JSON.stringify(draftInput(draft)) !== original) await call("annotations.update", { id: a.id, patch: draftInput(draft) });
  };
  const closeSaving = async () => {
    try {
      await save();
      onError(null);
    } catch (e) {
      onError(errorText(e));
    }
    onClose();
  };
  const after = async (fn: () => Promise<unknown>) => {
    try {
      await save();
      await fn();
      onError(null);
    } catch (e) {
      onError(errorText(e));
    }
    onClose();
  };
  return (
    <div
      className="fixed inset-0 z-[99999] flex items-start justify-center overflow-y-auto bg-gray-900/50 px-4 py-16"
      onMouseDown={(e) => e.target === e.currentTarget && void closeSaving()}
      onKeyDown={(e) => e.key === "Escape" && void closeSaving()}
      data-annotation-modal
    >
      <div style={colorStyle(draft.color)} className={cn(NOTE_BG, "w-full max-w-xl rounded-lg shadow-theme-xl")}>
        <AnnotationEditor
          draft={draft}
          onChange={setDraft}
          labels={labels}
          onCreateLabel={onCreateLabel}
          images={images}
          onAddImages={async (files) => {
            try {
              await uploadImages(a.id, files);
              setImages((await call("annotations.get", { id: a.id }))?.images ?? images);
            } catch (e) {
              onError(errorText(e));
            }
          }}
          onRemoveImage={async (docId) => {
            try {
              await call("documents.removeLink", { id: docId, type: "annotation", entityId: a.id });
              setImages((l) => l.filter((x) => x.id !== docId));
            } catch (e) {
              onError(errorText(e));
            }
          }}
          onOpenImage={onOpenImage}
          onClose={() => void closeSaving()}
          archived={!!a.archived_at}
          onArchive={() => void after(() => call("annotations.update", { id: a.id, patch: { archived: !a.archived_at } }))}
          onDelete={() => void after(() => call("annotations.delete", { id: a.id }))}
          onCopy={() => void after(() => call("annotations.duplicate", { id: a.id }))}
          footer={`Editada em ${formatDateTime(a.updated_at)}`}
          onOpenLink={onOpenLink}
          onAction={(kind) =>
            void after(async () => {
              const fresh = await call("annotations.get", { id: a.id });
              if (fresh) onAction(kind, fresh);
            })
          }
        />
      </div>
    </div>
  );
}

/** Editar marcadores: criar, renomear e excluir. */
function LabelsModal({ labels, onClose, onChanged }: { labels: AnnotationLabel[]; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState(labels);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Marcador com a paleta de cores aberta. */
  const [painting, setPainting] = useState<string | null>(null);
  const reload = async () => {
    setList(await call("annotations.labels"));
    onChanged();
  };
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
    await reload();
  };
  /** Cria o marcador digitado (Enter, botão Criar, ou ao fechar com o nome ainda no campo). */
  const createTyped = async (): Promise<boolean> => {
    const n = name.trim();
    if (!n) return true;
    let ok = true;
    await run(async () => {
      try {
        await call("annotations.labelCreate", { name: n });
        setName("");
      } catch (e) {
        ok = false;
        throw e;
      }
    });
    return ok;
  };
  const close = async () => {
    // Nome digitado e não confirmado com Enter: salva antes de fechar (antes, perdia).
    if (await createTyped()) onClose();
  };
  return (
    <TaModal isOpen onClose={() => void close()} title="Editar marcadores" width="max-w-sm">
      <div className="space-y-2" data-annotation-labels-modal>
        <div className="flex items-center gap-2">
          <Plus size={16} className="text-gray-400" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) {
                e.preventDefault();
                void createTyped();
              }
            }}
            placeholder="Criar novo marcador"
            className="h-9 flex-1 border-b border-gray-200 bg-transparent text-theme-sm focus:border-brand-400 focus:outline-none dark:border-gray-700"
            data-annotation-label-new
          />
          {name.trim() && (
            <button type="button" title="Criar marcador" onClick={() => void createTyped()} className="text-brand-600 hover:text-brand-700" data-annotation-label-create>
              <Check size={16} />
            </button>
          )}
        </div>
        {list.map((l) => (
          <div key={l.id}>
          <div className="flex items-center gap-2">
            <button type="button" title="Excluir marcador (as anotações ficam)" onClick={() => void run(() => call("annotations.labelDelete", { id: l.id }))} className="text-gray-400 hover:text-error-600">
              <Trash2 size={16} />
            </button>
            <input
              defaultValue={l.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && void run(() => call("annotations.labelRename", { id: l.id, name: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="h-9 flex-1 border-b border-transparent bg-transparent text-theme-sm hover:border-gray-200 focus:border-brand-400 focus:outline-none dark:hover:border-gray-700"
            />
            <span className="text-[11px] text-gray-400">{l.count}</span>
            <button
              type="button"
              title="Cor do marcador"
              aria-label={`Cor do marcador ${l.name}`}
              onClick={() => setPainting((p) => (p === l.id ? null : l.id))}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gray-200 dark:border-gray-700"
              data-annotation-label-color-btn={l.name}
            >
              {l.color ? <span className="h-4 w-4 rounded-full" style={{ background: labelHex(l.color) }} /> : <Palette size={13} className="text-gray-400" />}
            </button>
          </div>
          {painting === l.id && (
            <div className="pl-7">
              <LabelColorPalette
                value={l.color}
                onChange={(c) => {
                  setPainting(null);
                  void run(() => call("annotations.labelColor", { id: l.id, color: c }));
                }}
              />
            </div>
          )}
          </div>
        ))}
        {error && <p className="rounded-lg bg-error-50 px-3 py-2 text-theme-xs text-error-700">{error}</p>}
        <div className="flex justify-end pt-2">
          <TaButton size="sm" variant="primary" onClick={() => void close()} data-annotation-labels-done>
            Concluído
          </TaButton>
        </div>
      </div>
    </TaModal>
  );
}


/** Criar cartão (texto) ou cartões (um por item aberto da lista) a partir da anotação. */
function CardFromAnnotation({ a, onClose, onDone }: { a: Annotation; onClose: () => void; onDone: (msg: string) => void }) {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [pipelineId, setPipelineId] = useState(a.pipeline_id ?? "");
  const [stageId, setStageId] = useState("");
  const open = a.items.filter((i) => !i.done);
  const [mode, setMode] = useState<"each" | "one">(a.kind === "list" && open.length ? "each" : "one");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void call("pipelines.list", {}).then((l) => {
      setPipelines(l);
      setPipelineId((cur) => cur || l[0]?.id || "");
    });
  }, []);
  useEffect(() => {
    if (!pipelineId) return;
    void call("stages.list", { pipelineId }).then((l) => {
      setStages(l);
      setStageId(l[0]?.id ?? "");
    });
  }, [pipelineId]);
  const titles = mode === "each" ? open.map((i) => i.text) : [a.title || annotationText(a).split("\n")[0]!.replace(/^- /, "") || "Novo cartão"];
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const ids: string[] = [];
      for (const t of titles)
        ids.push(
          await call("cards.create", {
            pipelineId,
            stageId: stageId || undefined,
            title: t.slice(0, 200),
            description: mode === "one" ? annotationText(a) || null : a.title ? `Da anotação “${a.title}”` : null,
            personId: a.person_id,
            organizationId: a.organization_id ?? undefined,
          }),
        );
      // Um cartão só: a anotação passa a ficar ligada a ele.
      if (ids.length === 1 && !a.deal_id) await call("annotations.update", { id: a.id, patch: { dealId: ids[0] } });
      onDone(ids.length === 1 ? `Cartão “${titles[0]}” criado.` : `${ids.length} cartões criados.`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <TaModal isOpen onClose={onClose} title={mode === "each" ? "Criar cartões da lista" : "Criar cartão"} width="max-w-md">
      <div className="space-y-3 text-theme-sm" data-annotation-card-create>
        {a.kind === "list" && open.length > 0 && (
          <div className="flex gap-4">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={mode === "each"} onChange={() => setMode("each")} /> Um cartão por item aberto ({open.length})
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={mode === "one"} onChange={() => setMode("one")} /> Um cartão só
            </label>
          </div>
        )}
        <label className="block">
          <span className="mb-1 block text-theme-xs text-gray-500">Funil</span>
          <TaSelect value={pipelineId} onChange={(e) => setPipelineId(e.target.value)}>
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </TaSelect>
        </label>
        <label className="block">
          <span className="mb-1 block text-theme-xs text-gray-500">Etapa</span>
          <TaSelect value={stageId} onChange={(e) => setStageId(e.target.value)}>
            {stages.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </TaSelect>
        </label>
        <div className="max-h-40 overflow-y-auto rounded-lg bg-gray-50 p-2 text-theme-xs text-gray-600 custom-scrollbar dark:bg-white/5 dark:text-gray-400">
          {titles.map((t, i) => (
            <p key={i}>• {t}</p>
          ))}
        </div>
        {(a.person_name || a.organization_name) && <p className="text-theme-xs text-gray-500">Com {[a.person_name, a.organization_name].filter(Boolean).join(" e ")}, do vínculo da anotação.</p>}
        {error && <p className="rounded-lg bg-error-50 px-3 py-2 text-theme-xs text-error-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <TaButton size="sm" variant="outline" onClick={onClose}>
            Cancelar
          </TaButton>
          <TaButton size="sm" variant="primary" disabled={busy || !pipelineId || !titles.length} onClick={() => void create()}>
            {titles.length > 1 ? `Criar ${titles.length} cartões` : "Criar cartão"}
          </TaButton>
        </div>
      </div>
    </TaModal>
  );
}
