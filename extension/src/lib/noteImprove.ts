// "Melhorar com IA" na nota: a IA corrige o português ou melhora a ideia do
// texto (todo ou só o trecho selecionado) e devolve HTML. Imagens e vídeos não
// vão para a IA: viram marcadores [[MIDIA_n]] e voltam no lugar depois.
import { aiGenerate, type AiSettings } from "./ai";

export type ImproveMode = "corrigir" | "melhorar";

export const IMPROVE_LABEL: Record<ImproveMode, string> = {
  corrigir: "Corrigir o português",
  melhorar: "Melhorar o texto",
};

/** Tira imagens e vídeos do HTML (marcadores no lugar) para devolver depois. */
export function protectMedia(html: string): { html: string; media: string[] } {
  const media: string[] = [];
  const out = html.replace(/<img\b[^>]*>|<div[^>]*data-youtube-video[^>]*>[\s\S]*?<\/div>|<iframe\b[\s\S]*?<\/iframe>/gi, (m) => {
    media.push(m);
    return `[[MIDIA_${media.length}]]`;
  });
  return { html: out, media };
}

/** Devolve as imagens/vídeos; marcador que a IA apagou volta no fim (nada se perde). */
export function restoreMedia(html: string, media: string[]): string {
  let out = html;
  const missing: string[] = [];
  media.forEach((m, i) => {
    const tag = `[[MIDIA_${i + 1}]]`;
    if (out.includes(tag)) out = out.split(tag).join(m);
    else missing.push(m);
  });
  return out + missing.join("");
}

export function improvePrompt(html: string, mode: ImproveMode, o: { previous?: string | null; instruction?: string | null } = {}): string {
  return [
    "Você revisa notas escritas por vendedores/atendentes num CRM, em português do Brasil.",
    mode === "corrigir"
      ? "Tarefa: CORRIJA o texto: ortografia, acentuação, concordância, pontuação e digitação. Mantenha as palavras, o estilo e a estrutura; mude só o que estiver errado."
      : "Tarefa: MELHORE o texto: deixe a ideia mais clara, objetiva e profissional, corrija o português, organize em parágrafos ou tópicos quando ajudar e destaque o essencial em negrito. Não invente fatos: mantenha nomes, valores, datas, prazos e combinados.",
    o.instruction?.trim() ? `Pedido do usuário para esta versão: ${o.instruction.trim()}` : "",
    o.previous ? "A versão anterior (abaixo) não agradou: faça uma versão DIFERENTE dela, seguindo a tarefa." : "",
    "Responda SÓ com o HTML do texto final, sem comentários, sem ``` e sem <html>/<body>.",
    "Use apenas: <p>, <br>, <strong>, <em>, <u>, <mark>, <h2>, <h3>, <ul>, <ol>, <li>, <blockquote>, <a href>, <table>, <tr>, <th>, <td>, <hr>.",
    "Mantenha cada marcador [[MIDIA_n]] exatamente como está, no lugar certo (são imagens e vídeos).",
    "",
    "Texto atual (HTML):",
    '"""',
    html,
    '"""',
    ...(o.previous ? ["", "Versão anterior (não usar igual):", '"""', o.previous, '"""'] : []),
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/** Limpa a resposta: cercas de código, <html>/<body>, texto puro vira parágrafos. */
export function cleanImproved(answer: string): string {
  let t = answer.trim().replace(/^```[a-z]*\s*|\s*```$/gi, "").trim();
  t = t.replace(/<\/?(html|body|head)[^>]*>/gi, "").trim();
  if (!/<\/?(p|br|strong|b|em|i|u|mark|h[1-6]|ul|ol|li|blockquote|a|table|tr|th|td|hr|div|span)\b[^>]*>/i.test(t)) {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    t = t
      .split(/\n{2,}/)
      .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
      .join("");
  }
  // Negrito em markdown que escapou.
  return t.replace(/\*\*([^*<>]{1,120}?)\*\*/g, "<strong>$1</strong>");
}

export async function improveNote(
  ai: AiSettings,
  html: string,
  mode: ImproveMode,
  o: { previous?: string | null; instruction?: string | null } = {},
  generate: typeof aiGenerate = aiGenerate,
): Promise<string> {
  const { html: safe, media } = protectMedia(html);
  const prev = o.previous ? protectMedia(o.previous).html : null;
  const answer = await generate(ai, improvePrompt(safe, mode, { previous: prev, instruction: o.instruction }), [], 4000);
  const out = cleanImproved(answer);
  if (!out.replace(/<[^>]+>/g, "").trim()) throw new Error("A IA não devolveu texto. Tente de novo.");
  return restoreMedia(out, media);
}
