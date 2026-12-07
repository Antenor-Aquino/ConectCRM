// Testes de tela: escrever e ler o editor de texto rico (TipTap) das notas.
import { act } from "@testing-library/react";

// jsdom não mede layout: o ProseMirror pede retângulos ao rolar até o cursor.
const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
const list = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
for (const proto of [Range.prototype, Element.prototype, Text.prototype] as unknown as Record<string, unknown>[]) {
  proto.getClientRects ??= list;
  proto.getBoundingClientRect ??= rect;
}
(document as unknown as { elementFromPoint?: unknown }).elementFromPoint ??= () => null;

type Ed = { commands: { setContent: (c: string, o?: { emitUpdate?: boolean }) => boolean }; getText: () => string; getHTML: () => string };
export const richEditor = (root: ParentNode = document): Ed => {
  const el = root.querySelector("[data-rich-editor]") as (HTMLElement & { editor?: Ed }) | null;
  if (!el?.editor) throw new Error("editor de texto rico não encontrado");
  return el.editor;
};
/** Troca o texto da nota (como se a pessoa tivesse digitado). */
export function typeRich(text: string, root?: ParentNode): void {
  act(() => {
    richEditor(root).commands.setContent(text ? `<p>${text}</p>` : "", { emitUpdate: true });
  });
}
export const richText = (root?: ParentNode) => richEditor(root).getText();
