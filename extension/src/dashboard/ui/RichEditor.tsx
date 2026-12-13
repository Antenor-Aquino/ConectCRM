// Editor de texto rico das notas (TipTap): negrito, títulos, listas, citação,
// marca-texto, alinhamento, links, imagens (coladas, arrastadas ou escolhidas;
// vão para o GED ao salvar a nota), vídeo do YouTube/Vimeo e tabela.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { DOMSerializer } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Youtube from "@tiptap/extension-youtube";
import { TableKit } from "@tiptap/extension-table";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extension-placeholder";
import {
  AlignCenter,
  AlignLeft,
  Bold,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
  Video,
} from "lucide-react";
import { cn } from "@tailadmin";
import "./richNote.css";

/** Imagem com o documento do GED (data-doc-id) para a nota guardar só a referência. */
const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      docId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-doc-id"),
        renderHTML: (a) => (a.docId ? { "data-doc-id": a.docId } : {}),
      },
    };
  },
}).configure({ allowBase64: true });

export interface RichEditorHandle {
  /** Insere HTML onde está o cursor (ou no fim). */
  insertHtml: (html: string) => void;
  /** Coloca imagens no texto (vão para o GED ao salvar). */
  insertImages: (files: File[]) => void;
  /** Arquivos das imagens novas (src blob: → arquivo). */
  pendingImages: () => Map<string, File>;
  getHtml: () => string;
  isEmpty: () => boolean;
  focus: () => void;
  /** Trecho selecionado (posições e HTML), ou null sem seleção. */
  getSelection: () => { from: number; to: number; html: string } | null;
  /** Troca o trecho [from, to] (ou tudo, sem posições) pelo HTML — dá para desfazer com Ctrl+Z. */
  replaceHtml: (html: string, range?: { from: number; to: number } | null) => void;
}

export const RichEditor = forwardRef<
  RichEditorHandle,
  {
    initialHtml: string;
    onChange: (html: string) => void;
    placeholder?: string;
    autoFocus?: boolean;
    /** Arquivos colados/arrastados que não são imagem (viram anexo). Devolve true se tratou. */
    onOtherFiles?: (files: File[]) => boolean;
    onEscape?: () => void;
    minHeight?: number;
    /** Botões extras no fim da barra (ex.: Melhorar com IA). */
    toolbarExtra?: React.ReactNode;
  }
>(function RichEditor({ initialHtml, onChange, placeholder, autoFocus, onOtherFiles, onEscape, minHeight = 96, toolbarExtra }, ref) {
  const files = useRef(new Map<string, File>());
  const handleFiles = (list: File[], editor: Editor | null): boolean => {
    if (!list.length || !editor) return false;
    const imgs = list.filter((f) => f.type.startsWith("image/"));
    const others = list.filter((f) => !f.type.startsWith("image/"));
    for (const f of imgs) {
      const url = URL.createObjectURL(f);
      files.current.set(url, f);
      editor.chain().focus().setImage({ src: url, alt: f.name }).run();
    }
    const handledOthers = others.length ? (onOtherFiles?.(others) ?? false) : false;
    return imgs.length > 0 || handledOthers;
  };
  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick: false, autolink: true, HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } } }),
      DocImage,
      Youtube.configure({ nocookie: true, width: 480, height: 270 }),
      TableKit.configure({ table: { resizable: false } }),
      Highlight,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Placeholder.configure({ placeholder: placeholder ?? "Escreva uma nota…" }),
    ],
    content: initialHtml,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: { class: "rich-note rich-editor focus:outline-none", "data-rich-editor": "", style: `min-height:${minHeight}px` },
      handlePaste: (_view, event) => {
        const list = [...(event.clipboardData?.files ?? [])];
        if (handleFiles(list, editorRef.current)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const list = [...((event as DragEvent).dataTransfer?.files ?? [])];
        if (handleFiles(list, editorRef.current)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      handleKeyDown: (_view, event) => {
        if (event.key === "Escape" && onEscape) {
          event.stopPropagation();
          onEscape();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  editorRef.current = editor;
  useEffect(() => () => files.current.forEach((_f, url) => URL.revokeObjectURL(url)), []);
  const imageInput = useRef<HTMLInputElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      insertHtml: (html) => {
        if (!editor) return;
        // Vazio: o texto vira o conteúdo; com texto: entra onde está o cursor (ou no fim, sem foco).
        if (editor.isEmpty) editor.commands.setContent(html, { emitUpdate: true });
        else editor.chain().focus(editor.isFocused ? undefined : "end").insertContent(html).run();
      },
      insertImages: (list) => void handleFiles(list, editor),
      pendingImages: () => files.current,
      getHtml: () => editor?.getHTML() ?? "",
      isEmpty: () => !editor || (editor.isEmpty && !editor.getHTML().includes("<img") && !editor.getHTML().includes("<iframe")),
      focus: () => editor?.commands.focus(),
      getSelection: () => {
        if (!editor || editor.state.selection.empty) return null;
        const { from, to } = editor.state.selection;
        const div = document.createElement("div");
        div.appendChild(DOMSerializer.fromSchema(editor.schema).serializeFragment(editor.state.doc.slice(from, to).content));
        return { from, to, html: div.innerHTML };
      },
      replaceHtml: (html, range) => {
        if (!editor) return;
        if (range) editor.chain().focus().insertContentAt({ from: range.from, to: range.to }, html).run();
        else editor.chain().focus().setContent(html, { emitUpdate: true }).run();
      },
    }),
    [editor], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!editor) return null;
  const B = ({ on, title, active, children, ...rest }: { on: () => void; title: string; active?: boolean; children: React.ReactNode } & Record<`data-${string}`, unknown>) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={on}
      className={cn("flex h-7 w-7 items-center justify-center rounded text-gray-600 hover:bg-gray-200/70 dark:text-gray-300 dark:hover:bg-white/10", active && "bg-gray-200 text-gray-900 dark:bg-white/15 dark:text-white")}
      {...rest}
    >
      {children}
    </button>
  );
  const sep = <span className="mx-0.5 h-5 w-px bg-gray-200 dark:bg-gray-700" />;
  const c = () => editor.chain().focus();
  return (
    <div className="rounded-lg border border-warning-200 bg-warning-25 shadow-theme-xs focus-within:border-brand-300 focus-within:ring-3 focus-within:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900" data-note-rich>
      <div className="flex flex-wrap items-center gap-0.5 border-b border-warning-100 px-1.5 py-1 dark:border-gray-800" data-rich-toolbar>
        <B title="Negrito (Ctrl+B)" active={editor.isActive("bold")} on={() => c().toggleBold().run()} data-rich-bold>
          <Bold size={15} />
        </B>
        <B title="Itálico (Ctrl+I)" active={editor.isActive("italic")} on={() => c().toggleItalic().run()}>
          <Italic size={15} />
        </B>
        <B title="Sublinhado (Ctrl+U)" active={editor.isActive("underline")} on={() => c().toggleUnderline().run()}>
          <UnderlineIcon size={15} />
        </B>
        <B title="Tachado" active={editor.isActive("strike")} on={() => c().toggleStrike().run()}>
          <Strikethrough size={15} />
        </B>
        <B title="Marca-texto" active={editor.isActive("highlight")} on={() => c().toggleHighlight().run()}>
          <Highlighter size={15} />
        </B>
        {sep}
        <B title="Título" active={editor.isActive("heading", { level: 2 })} on={() => c().toggleHeading({ level: 2 }).run()} data-rich-h2>
          <Heading2 size={15} />
        </B>
        <B title="Subtítulo" active={editor.isActive("heading", { level: 3 })} on={() => c().toggleHeading({ level: 3 }).run()}>
          <Heading3 size={15} />
        </B>
        <B title="Lista com marcadores" active={editor.isActive("bulletList")} on={() => c().toggleBulletList().run()}>
          <List size={15} />
        </B>
        <B title="Lista numerada" active={editor.isActive("orderedList")} on={() => c().toggleOrderedList().run()}>
          <ListOrdered size={15} />
        </B>
        <B title="Citação / destaque" active={editor.isActive("blockquote")} on={() => c().toggleBlockquote().run()}>
          <Quote size={15} />
        </B>
        <B title="Alinhar à esquerda" active={editor.isActive({ textAlign: "left" })} on={() => c().setTextAlign("left").run()}>
          <AlignLeft size={15} />
        </B>
        <B title="Centralizar" active={editor.isActive({ textAlign: "center" })} on={() => c().setTextAlign("center").run()}>
          <AlignCenter size={15} />
        </B>
        <B title="Linha divisória" on={() => c().setHorizontalRule().run()}>
          <Minus size={15} />
        </B>
        {sep}
        <B
          title="Link"
          active={editor.isActive("link")}
          data-rich-link
          on={() => {
            const prev = (editor.getAttributes("link").href as string | undefined) ?? "https://";
            const url = window.prompt("Endereço do link (deixe vazio para tirar o link):", prev);
            if (url === null) return;
            if (!url.trim()) return void c().extendMarkRange("link").unsetLink().run();
            const href = /^https?:\/\//i.test(url) ? url.trim() : `https://${url.trim()}`;
            if (editor.state.selection.empty) c().insertContent(`<a href="${href}">${href}</a> `).run();
            else c().extendMarkRange("link").setLink({ href }).run();
          }}
        >
          <Link2 size={15} />
        </B>
        <B title="Imagem (também dá para colar ou arrastar)" on={() => imageInput.current?.click()}>
          <ImagePlus size={15} />
        </B>
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            handleFiles([...(e.target.files ?? [])], editor);
            e.target.value = "";
          }}
        />
        <B
          title="Vídeo (YouTube ou Vimeo)"
          data-rich-video
          on={() => {
            const url = window.prompt("Link do vídeo (YouTube ou Vimeo):", "https://");
            if (!url || !/^https?:\/\//i.test(url.trim())) return;
            const u = url.trim();
            // YouTube entra como vídeo no texto; os demais, como link "Vídeo: …".
            if (/youtu\.?be/.test(u)) c().setYoutubeVideo({ src: u }).run();
            else c().insertContent(`<p><a href="${u}">Vídeo: ${u}</a></p>`).run();
          }}
        >
          <Video size={15} />
        </B>
        <B title="Tabela" data-rich-table on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
          <TableIcon size={15} />
        </B>
        {editor.isActive("table") && (
          <span className="flex items-center gap-0.5 text-[11px]">
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-gray-200/70" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addRowAfter().run()}>
              + linha
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-gray-200/70" onMouseDown={(e) => e.preventDefault()} onClick={() => c().addColumnAfter().run()}>
              + coluna
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-gray-200/70" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteRow().run()}>
              − linha
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 hover:bg-gray-200/70" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteColumn().run()}>
              − coluna
            </button>
            <button type="button" className="rounded px-1.5 py-0.5 text-error-600 hover:bg-gray-200/70" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteTable().run()}>
              tirar tabela
            </button>
          </span>
        )}
        {sep}
        <B title="Limpar formatação" on={() => c().unsetAllMarks().clearNodes().run()}>
          <RemoveFormatting size={15} />
        </B>
        <B title="Desfazer (Ctrl+Z)" on={() => c().undo().run()}>
          <Undo2 size={15} />
        </B>
        <B title="Refazer (Ctrl+Y)" on={() => c().redo().run()}>
          <Redo2 size={15} />
        </B>
        {toolbarExtra && (
          <>
            {sep}
            {toolbarExtra}
          </>
        )}
      </div>
      <div className="max-h-[520px] overflow-y-auto px-4 py-2.5 text-theme-sm text-gray-800 custom-scrollbar dark:text-white/90">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
});
