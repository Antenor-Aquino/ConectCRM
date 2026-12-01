// Anotações (spec 27): bloco de anotações pessoal no estilo do Google Keep.
// Esquerda: Notas, marcadores, Editar marcadores e Arquivo. Centro: pesquisa,
// "Criar uma nota…", Fixadas e Outras em mosaico (ou lista), com arrastar e
// soltar para mudar a ordem. Clicar numa anotação abre a edição.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, CheckSquare, Copy, ImagePlus, LayoutGrid, Lightbulb, MoreVertical, Palette, Pencil, Pin, PinOff, Plus, Rows3, Search, Tag, Trash2, X } from "lucide-react";
import { TaButton, TaModal, cn } from "@tailadmin";
import { call } from "../../rpc/client";
import type { Annotation, AnnotationColor, AnnotationLabel } from "../../db/annotations";
import { createDocumentsFrom } from "../../lib/documentFiles";
import { errorText } from "../../lib/errors";
import { formatDateTime } from "../../lib/format";
import { DocumentViewer } from "../documents/DocumentViewer";
import { LinkedText } from "../ui/LinkedText";
import { Popover } from "../ui/Popover";
import { AnnotationEditor, draftEmpty, draftInput, draftOf, emptyDraft, MenuItem, ToolButton, type Draft } from "./AnnotationEditor";
import { AnnotationImageView, colorStyle, ColorPalette, LabelPicker, NOTE_BG } from "./annotationUi";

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

export function AnnotationsView() {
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

  const load = useCallback(async () => {
    const [l, labs] = await Promise.all([
      call("annotations.list", {
        view: view.kind === "archive" ? "archive" : "notes",
        labelId: view.kind === "label" ? view.id : undefined,
        search: search.trim() || undefined,
      }),
      call("annotations.labels"),
    ]);
    setList(l);
    setLabels(labs);
  }, [view, search]);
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
  const canDrag = view.kind === "notes" && !search.trim();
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
  const editingNote = list.find((a) => a.id === editing) ?? null;

  const section = (items: Annotation[], label: string | null) =>
    items.length > 0 && (
      <section className="mb-6">
        {label && <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</p>}
        <div className={layout === "grid" ? "columns-[240px] gap-4" : "mx-auto max-w-2xl space-y-3"} data-annotation-grid>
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
            />
          ))}
        </div>
      </section>
    );

  return (
    <div className="flex gap-5" data-annotations>
      <aside className="w-60 shrink-0 self-start rounded-2xl border border-gray-200 bg-white py-2 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
        <SideItem active={view.kind === "notes"} icon={<Lightbulb size={18} />} label="Notas" onClick={() => setView({ kind: "notes" })} />
        {labels.map((l) => (
          <SideItem key={l.id} active={view.kind === "label" && view.id === l.id} icon={<Tag size={18} />} label={l.name} count={l.count} onClick={() => setView({ kind: "label", id: l.id })} />
        ))}
        <SideItem active={false} icon={<Pencil size={18} />} label="Editar marcadores" onClick={() => setEditLabels(true)} />
        <SideItem active={view.kind === "archive"} icon={<Archive size={18} />} label="Arquivo" onClick={() => setView({ kind: "archive" })} />
        <p className="px-5 pt-2 text-[11px] text-gray-400">Excluídas vão para a Lixeira do CRM.</p>
      </aside>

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
          <span className="ml-auto text-theme-sm font-semibold text-gray-800 dark:text-white/90">{title}</span>
        </div>

        {error && <p className="mb-3 rounded-lg bg-error-50 px-3 py-2 text-theme-sm text-error-700">{error}</p>}

        {view.kind !== "archive" && (
          <Composer
            labels={labels}
            defaultLabelId={view.kind === "label" ? view.id : null}
            onCreateLabel={createLabel}
            onSaved={() => void load()}
            onError={setError}
          />
        )}

        {list.length === 0 ? (
          <p className="py-16 text-center text-theme-sm text-gray-400" data-annotations-empty>
            {search ? "Nenhuma anotação encontrada." : view.kind === "archive" ? "As anotações arquivadas aparecem aqui." : "As anotações que você adicionar aparecem aqui."}
          </p>
        ) : view.kind === "notes" && !search ? (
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
            void load();
          }}
          onError={setError}
          onOpenImage={setViewDoc}
        />
      )}
      {editLabels && <LabelsModal labels={labels} onClose={() => setEditLabels(false)} onChanged={() => void load()} />}
      {viewDoc && <DocumentViewer documentId={viewDoc} onClose={() => setViewDoc(null)} onChanged={() => void load()} />}
    </div>
  );
}

function SideItem({ active, icon, label, count, onClick }: { active: boolean; icon: React.ReactNode; label: string; count?: number; onClick: () => void }) {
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
      <span className="shrink-0 text-gray-600 dark:text-gray-400">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <span className="text-[11px] text-gray-400">{count}</span>}
    </button>
  );
}

/** "Criar uma nota…": fechada, uma linha; aberta, o editor. Fechar (ou clicar fora) salva. */
function Composer({
  labels,
  defaultLabelId,
  onCreateLabel,
  onSaved,
  onError,
}: {
  labels: AnnotationLabel[];
  defaultLabelId: string | null;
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
    setDraft(emptyDraft({ kind, labelIds: defaultLabelId ? [defaultLabelId] : [] }));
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
}: {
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
        "group relative mb-4 break-inside-avoid overflow-hidden rounded-lg border border-gray-200 transition-shadow hover:shadow-theme-md dark:border-gray-700",
        a.color !== "default" && "border-transparent",
        dragging && "opacity-40",
        highlight && "ring-2 ring-brand-400",
        !grid && "mb-0",
      )}
    >
      {a.images.length > 0 && (
        <div className={cn("grid gap-0.5", a.images.length > 1 && "grid-cols-2")} onClick={onOpen}>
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
        {a.labels.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {a.labels.map((l) => (
              <span key={l.id} className="rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] text-gray-700 dark:bg-white/10 dark:text-gray-300">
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
}: {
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
  return (
    <TaModal isOpen onClose={onClose} title="Editar marcadores" width="max-w-sm">
      <div className="space-y-2" data-annotation-labels-modal>
        <div className="flex items-center gap-2">
          <Plus size={16} className="text-gray-400" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) {
                e.preventDefault();
                void run(async () => {
                  await call("annotations.labelCreate", { name });
                  setName("");
                });
              }
            }}
            placeholder="Criar novo marcador"
            className="h-9 flex-1 border-b border-gray-200 bg-transparent text-theme-sm focus:border-brand-400 focus:outline-none dark:border-gray-700"
          />
        </div>
        {list.map((l) => (
          <div key={l.id} className="flex items-center gap-2">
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
          </div>
        ))}
        {error && <p className="rounded-lg bg-error-50 px-3 py-2 text-theme-xs text-error-700">{error}</p>}
        <div className="flex justify-end pt-2">
          <TaButton size="sm" variant="primary" onClick={onClose}>
            Concluído
          </TaButton>
        </div>
      </div>
    </TaModal>
  );
}

