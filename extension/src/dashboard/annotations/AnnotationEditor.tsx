// Edição de uma anotação (a caixa "Criar uma nota…" aberta e a janela de uma
// anotação existente): título, texto ou lista de verificação, imagens, cor,
// marcadores e fixar — como no Google Keep.
import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, CheckSquare, ChevronDown, ChevronRight, Copy, ImagePlus, MoreVertical, Palette, Pin, PinOff, Tag, Trash2, X } from "lucide-react";
import { cn } from "@tailadmin";
import type { Annotation, AnnotationColor, AnnotationImage, AnnotationKind, AnnotationLabel } from "../../db/annotations";
import { DragHandle, moveKey, useDragSort } from "../ui/dragSort";
import { Popover } from "../ui/Popover";
import { AnnotationImageView, ColorPalette, LabelPicker } from "./annotationUi";

export interface DraftItem {
  key: string;
  id?: string;
  text: string;
  done: boolean;
}

export interface Draft {
  title: string;
  body: string;
  kind: AnnotationKind;
  items: DraftItem[];
  color: AnnotationColor;
  pinned: boolean;
  labelIds: string[];
}

let seq = 0;
export const newKey = () => `n${++seq}`;

export const emptyDraft = (over: Partial<Draft> = {}): Draft => ({ title: "", body: "", kind: "text", items: [], color: "default", pinned: false, labelIds: [], ...over });

export function draftOf(a: Annotation): Draft {
  return {
    title: a.title ?? "",
    body: a.body ?? "",
    kind: a.kind,
    items: a.items.map((i) => ({ key: i.id, id: i.id, text: i.text, done: !!i.done })),
    color: a.color,
    pinned: !!a.pinned,
    labelIds: a.labels.map((l) => l.id),
  };
}

/** Rascunho → o que vai para o banco. */
export function draftInput(d: Draft) {
  return {
    title: d.title,
    body: d.kind === "text" ? d.body : "",
    kind: d.kind,
    items: d.kind === "list" ? d.items.map((i) => ({ id: i.id, text: i.text, done: i.done })) : [],
    color: d.color,
    pinned: d.pinned,
    labelIds: d.labelIds,
  };
}

export const draftEmpty = (d: Draft) => !d.title.trim() && !(d.kind === "text" ? d.body.trim() : d.items.some((i) => i.text.trim()));

/** Texto ↔ lista ("Mostrar caixas de seleção" do Keep). */
export function toggleKind(d: Draft): Draft {
  if (d.kind === "text") {
    const lines = d.body.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\[\s?[xX ]?\])\s*/, "").trimEnd()).filter((l) => l.trim());
    return { ...d, kind: "list", body: "", items: lines.length ? lines.map((text) => ({ key: newKey(), text, done: false })) : [{ key: newKey(), text: "", done: false }] };
  }
  return { ...d, kind: "text", items: [], body: d.items.filter((i) => i.text.trim()).map((i) => i.text).join("\n") };
}

/** Caixa de texto que cresce com o conteúdo. */
function AutoText({ value, onChange, className, placeholder, autoFocus, onKeyDown, inputRef, ...rest }: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef?: (el: HTMLTextAreaElement | null) => void;
} & Record<`data-${string}`, unknown>) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      {...rest}
      ref={(el) => {
        ref.current = el;
        inputRef?.(el);
      }}
      rows={1}
      value={value}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onKeyDown={onKeyDown}
      onChange={(e) => onChange(e.target.value)}
      className={cn("block w-full resize-none overflow-hidden bg-transparent focus:outline-none", className)}
    />
  );
}

/** Lista de verificação editável: Enter cria o próximo item; Backspace no vazio apaga; arrastar pela alça. */
function ChecklistEditor({ items, onChange, autoFocus }: { items: DraftItem[]; onChange: (items: DraftItem[]) => void; autoFocus?: boolean }) {
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [doneOpen, setDoneOpen] = useState(true);
  useEffect(() => {
    if (!focusKey) return;
    const el = refs.current.get(focusKey);
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
    setFocusKey(null);
  }, [focusKey, items]);
  // Lista nova: já começa com um item vazio, com o cursor nele.
  useEffect(() => {
    if (!autoFocus || items.length) return;
    const key = newKey();
    onChange([{ key, text: "", done: false }]);
    setFocusKey(key);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const drag = useDragSort({ onMove: (from, to) => {
    const keys = moveKey(open.map((i) => i.key), from, to);
    onChange([...keys.map((k) => open.find((i) => i.key === k)!), ...done]);
  } });
  const set = (key: string, patch: Partial<DraftItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const remove = (key: string) => onChange(items.filter((i) => i.key !== key));
  const row = (it: DraftItem, idx: number, list: DraftItem[]) => {
    const rp = !it.done ? drag.rowProps(it.key) : null;
    return (
      <li key={it.key} {...(rp ?? {})} className={cn("group/item flex items-start gap-1.5 py-0.5", rp?.className)} data-annotation-item={it.text}>
        {!it.done ? (
          <DragHandle {...drag.handleProps(it.key, list[idx - 1]?.key, list[idx + 1]?.key)} className="mt-0.5 opacity-0 group-hover/item:opacity-100" />
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <input type="checkbox" checked={it.done} onChange={(e) => set(it.key, { done: e.target.checked })} className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-gray-600" aria-label="Concluído" />
        <AutoText
          value={it.text}
          inputRef={(el) => (el ? refs.current.set(it.key, el) : refs.current.delete(it.key))}
          onChange={(v) => set(it.key, { text: v.replace(/\n/g, " ") })}
          placeholder={it.done ? undefined : "Item da lista"}
          className={cn("min-w-0 flex-1 text-theme-sm leading-6 placeholder:text-gray-500", it.done && "text-gray-500 line-through")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const key = newKey();
              const at = items.findIndex((i) => i.key === it.key);
              onChange([...items.slice(0, at + 1), { key, text: "", done: false }, ...items.slice(at + 1)]);
              setFocusKey(key);
            } else if (e.key === "Backspace" && !it.text) {
              e.preventDefault();
              const prev = list[idx - 1];
              remove(it.key);
              if (prev) setFocusKey(prev.key);
            }
          }}
        />
        <button type="button" title="Excluir item" onClick={() => remove(it.key)} className="mt-1 text-gray-500 opacity-0 hover:text-gray-800 group-hover/item:opacity-100">
          <X size={15} />
        </button>
      </li>
    );
  };
  return (
    <div data-annotation-checklist>
      <ul>{open.map((it, i) => row(it, i, open))}</ul>
      <button
        type="button"
        data-annotation-add-item
        onClick={() => {
          const key = newKey();
          onChange([...open, { key, text: "", done: false }, ...done]);
          setFocusKey(key);
        }}
        className="ml-6 flex items-center gap-2 py-1 text-theme-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
      >
        + Item da lista
      </button>
      {done.length > 0 && (
        <div className="mt-1 border-t border-black/10 pt-1 dark:border-white/10">
          <button type="button" onClick={() => setDoneOpen((o) => !o)} className="flex items-center gap-1 py-1 text-theme-sm text-gray-600 dark:text-gray-400">
            {doneOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {done.length} {done.length === 1 ? "item concluído" : "itens concluídos"}
          </button>
          {doneOpen && <ul>{done.map((it, i) => row(it, i, done))}</ul>}
        </div>
      )}
    </div>
  );
}

export function AnnotationEditor({
  draft,
  onChange,
  labels,
  onCreateLabel,
  images,
  onAddImages,
  onRemoveImage,
  onOpenImage,
  onClose,
  closeLabel = "Fechar",
  archived,
  onArchive,
  onDelete,
  onCopy,
  footer,
  autoFocus,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  labels: AnnotationLabel[];
  onCreateLabel: (name: string) => Promise<string | null>;
  images: AnnotationImage[];
  onAddImages: (files: File[]) => void;
  onRemoveImage?: (id: string) => void;
  onOpenImage?: (id: string) => void;
  onClose: () => void;
  closeLabel?: string;
  archived?: boolean;
  onArchive?: () => void;
  onDelete?: () => void;
  onCopy?: () => void;
  /** Linha extra embaixo (ex.: "Editada em …"). */
  footer?: React.ReactNode;
  autoFocus?: "title" | "body";
}) {
  const [pop, setPop] = useState<"color" | "labels" | "more" | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  /** Enter no título: vai para o texto (ou o 1º item da lista; lista vazia ganha um item). */
  const toBody = () => {
    if (draft.kind === "list" && !draft.items.length) {
      onChange({ ...draft, items: [{ key: newKey(), text: "", done: false }] });
      setTimeout(() => root.current?.querySelector<HTMLTextAreaElement>("[data-annotation-checklist] textarea")?.focus(), 0);
      return;
    }
    root.current?.querySelector<HTMLTextAreaElement>("[data-annotation-body], [data-annotation-checklist] textarea")?.focus();
  };
  const labelNames = labels.filter((l) => draft.labelIds.includes(l.id));
  const imagesFrom = (list: FileList | File[] | null | undefined) => [...(list ?? [])].filter((f) => f.type.startsWith("image/"));
  return (
    <div
      ref={root}
      data-annotation-editor
      onPaste={(e) => {
        const imgs = imagesFrom(e.clipboardData.files);
        if (imgs.length) {
          e.preventDefault();
          onAddImages(imgs);
        }
      }}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const imgs = imagesFrom(e.dataTransfer.files);
        if (imgs.length) {
          e.preventDefault();
          onAddImages(imgs);
        }
      }}
    >
      {images.length > 0 && (
        <div className={cn("grid gap-0.5 overflow-hidden rounded-t-lg", images.length > 1 && "grid-cols-2")}>
          {images.map((im) => (
            <div key={im.id} className="group/img relative">
              <AnnotationImageView image={im} className="max-h-80" onClick={onOpenImage ? () => onOpenImage(im.id) : undefined} />
              {onRemoveImage && (
                <button
                  type="button"
                  title="Remover imagem da anotação (continua nos Documentos)"
                  onClick={() => onRemoveImage(im.id)}
                  className="absolute bottom-1.5 right-1.5 rounded bg-black/60 p-1 text-white opacity-0 group-hover/img:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="px-4 pt-3">
        <div className="flex items-start gap-2">
          <AutoText
            value={draft.title}
            onChange={(v) => set({ title: v.replace(/\n/g, " ") })}
            placeholder="Título"
            autoFocus={autoFocus === "title"}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                toBody();
              }
            }}
            data-annotation-title
            className="text-base font-medium text-gray-900 placeholder:text-gray-500 dark:text-white/90"
          />
          <button type="button" title={draft.pinned ? "Desafixar" : "Fixar"} onClick={() => set({ pinned: !draft.pinned })} className="mt-0.5 shrink-0 rounded-full p-1 text-gray-600 hover:bg-black/5 dark:text-gray-300 dark:hover:bg-white/10" data-annotation-pin>
            {draft.pinned ? <PinOff size={17} /> : <Pin size={17} />}
          </button>
        </div>
        <div className="mt-2">
          {draft.kind === "text" ? (
            <AutoText
              value={draft.body}
              onChange={(v) => set({ body: v })}
              placeholder="Criar uma nota…"
              autoFocus={autoFocus === "body"}
              data-annotation-body
              className="min-h-[24px] text-theme-sm leading-6 text-gray-800 placeholder:text-gray-500 dark:text-gray-200"
            />
          ) : (
            <ChecklistEditor items={draft.items} onChange={(items) => set({ items })} autoFocus={autoFocus === "body"} />
          )}
        </div>
        {labelNames.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {labelNames.map((l) => (
              <span key={l.id} className="group/lab inline-flex items-center gap-1 rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] text-gray-700 dark:bg-white/10 dark:text-gray-300">
                {l.name}
                <button type="button" title="Tirar marcador" onClick={() => set({ labelIds: draft.labelIds.filter((x) => x !== l.id) })} className="opacity-0 group-hover/lab:opacity-100">
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {footer && <div className="mt-2 text-right text-[11px] text-gray-500">{footer}</div>}
      </div>
      <div className="flex items-center gap-0.5 px-2 pb-2 pt-1 text-gray-600 dark:text-gray-300">
        <span className="relative">
          <ToolButton title="Cor de fundo" onClick={() => setPop(pop === "color" ? null : "color")} data-annotation-color-btn>
            <Palette size={17} />
          </ToolButton>
          <Popover open={pop === "color"} onClose={() => setPop(null)} className="top-auto bottom-full mb-1">
            <ColorPalette value={draft.color} onChange={(c) => set({ color: c })} />
          </Popover>
        </span>
        <ToolButton title="Adicionar imagem" onClick={() => file.current?.click()}>
          <ImagePlus size={17} />
        </ToolButton>
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            onAddImages(imagesFrom(e.target.files));
            e.target.value = "";
          }}
        />
        <span className="relative">
          <ToolButton title="Marcadores" onClick={() => setPop(pop === "labels" ? null : "labels")} data-annotation-labels-btn>
            <Tag size={17} />
          </ToolButton>
          <Popover open={pop === "labels"} onClose={() => setPop(null)} className="top-auto bottom-full mb-1">
            <LabelPicker labels={labels} value={draft.labelIds} onChange={(ids) => set({ labelIds: ids })} onCreate={onCreateLabel} />
          </Popover>
        </span>
        <ToolButton title={draft.kind === "text" ? "Mostrar caixas de seleção" : "Ocultar caixas de seleção"} onClick={() => onChange(toggleKind(draft))} data-annotation-toggle-kind>
          <CheckSquare size={17} />
        </ToolButton>
        {onArchive && (
          <ToolButton title={archived ? "Desarquivar" : "Arquivar"} onClick={onArchive}>
            {archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}
          </ToolButton>
        )}
        {(onDelete || onCopy) && (
          <span className="relative">
            <ToolButton title="Mais" onClick={() => setPop(pop === "more" ? null : "more")}>
              <MoreVertical size={17} />
            </ToolButton>
            <Popover open={pop === "more"} onClose={() => setPop(null)} className="top-auto bottom-full mb-1 w-48 py-1">
              {onDelete && (
                <MenuItem onClick={() => { setPop(null); onDelete(); }} icon={<Trash2 size={15} />}>
                  Excluir anotação
                </MenuItem>
              )}
              {onCopy && (
                <MenuItem onClick={() => { setPop(null); onCopy(); }} icon={<Copy size={15} />}>
                  Fazer uma cópia
                </MenuItem>
              )}
            </Popover>
          </span>
        )}
        <button type="button" onClick={onClose} className="ml-auto rounded-md px-4 py-1.5 text-theme-sm font-medium text-gray-800 hover:bg-black/5 dark:text-gray-200 dark:hover:bg-white/10" data-annotation-close>
          {closeLabel}
        </button>
      </div>
    </div>
  );
}

export function ToolButton({ title, onClick, children, ...rest }: { title: string; onClick: () => void; children: React.ReactNode } & Record<`data-${string}`, unknown>) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="rounded-full p-2 hover:bg-black/5 dark:hover:bg-white/10" {...rest}>
      {children}
    </button>
  );
}

export function MenuItem({ onClick, icon, children }: { onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 px-3 py-2 text-left text-theme-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5">
      {icon}
      {children}
    </button>
  );
}
