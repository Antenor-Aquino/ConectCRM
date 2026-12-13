// Limpeza do HTML das notas ricas antes de mostrar ou salvar (DOMPurify).
// Mantém formatação, links, imagens (GED via data-doc-id, ou data:image para
// gráficos e fluxos) e vídeos do YouTube/Vimeo; tira scripts e eventos.
import DOMPurify from "dompurify";

const VIDEO_SRC = /^https:\/\/(www\.)?(youtube-nocookie\.com|youtube\.com|player\.vimeo\.com)\//;
let hooked = false;

function hook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("uponSanitizeElement", (node, data) => {
    if (data.tagName === "iframe") {
      const src = (node as Element).getAttribute("src") ?? "";
      if (!VIDEO_SRC.test(src)) node.parentNode?.removeChild(node);
    }
  });
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") ?? "";
      // Só imagens do GED (data-doc-id), blob: da própria tela ou data:image.
      if (src && !/^(blob:|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/.test(src)) node.removeAttribute("src");
    }
  });
}

export function sanitizeNoteHtml(html: string): string {
  hook();
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["data-doc-id", "allowfullscreen", "frameborder", "target", "data-youtube-video", "colspan", "rowspan", "style"],
    ALLOW_DATA_ATTR: false,
    ADD_DATA_URI_TAGS: ["img"],
  });
}
