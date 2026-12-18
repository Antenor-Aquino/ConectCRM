// Nota a partir da transcrição de uma reunião (arquivo de texto, legenda,
// Word ou PDF): a IA faz o resumo executivo e, se ficou combinada a próxima
// reunião, devolve data, hora e assunto para abrir a atividade já preenchida.
import { aiGenerate, type AiSettings } from "./ai";
import { normalizeText } from "./search";
import type { VoiceActivity } from "./voiceActivity";

/** Até ~40 mil tokens de transcrição. */
export const MAX_TRANSCRIPT = 160_000;
export const TRANSCRIPT_ACCEPT = ".txt,.vtt,.srt,.md,.docx,.pdf";

/** Legenda (VTT/SRT) → só as falas: tira numeração, marcas de tempo e linhas repetidas. */
export function cleanTranscript(raw: string): string {
  const lines = raw.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    const t = l.trim();
    if (!t || t === "WEBVTT" || /^\d+$/.test(t) || /^(NOTE|STYLE|REGION)\b/.test(t)) continue;
    if (/^\d{1,2}:\d{2}(:\d{2})?[.,]\d{1,3}\s*-->/.test(t) || /^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(t)) continue;
    const clean = t.replace(/<\/?v[^>]*>/g, "").replace(/<[^>]+>/g, "");
    if (out[out.length - 1] !== clean) out.push(clean);
  }
  return out.join("\n");
}

/** Contexto da reunião, escolhido antes de enviar a transcrição: orienta o foco do resumo. */
export const MEETING_CONTEXTS = [
  { key: "vendas", label: "Vendas", hint: "Prospecção, apresentação ou proposta", focus: "reunião de VENDAS: destaque necessidades e dores do cliente, interesse demonstrado, objeções, orçamento, quem decide, prazo de compra e o que falta para fechar." },
  { key: "negociacao", label: "Negociação", hint: "Preço, condições, contrato ou renovação", focus: "NEGOCIAÇÃO: destaque valores, descontos, condições de pagamento, cláusulas de contrato, concessões de cada lado e o que ainda está em aberto." },
  { key: "acompanhamento", label: "Acompanhamento de cliente", hint: "Visita, alinhamento ou reunião de rotina", focus: "ACOMPANHAMENTO de cliente: destaque satisfação, uso do produto/serviço, resultados, riscos de perda e oportunidades de ampliar o negócio." },
  { key: "implantacao", label: "Implantação", hint: "Onboarding, treinamento ou projeto", focus: "IMPLANTAÇÃO/projeto: destaque etapas, entregas, responsáveis, prazos, impedimentos e o que depende do cliente." },
  { key: "suporte", label: "Suporte", hint: "Dúvida ou problema técnico", focus: "SUPORTE: destaque o problema relatado, o que já foi tentado, a solução ou contorno combinado e o que ficou pendente." },
  { key: "reclamacao", label: "Reclamação", hint: "Cliente insatisfeito", focus: "RECLAMAÇÃO: destaque a causa da insatisfação, o impacto para o cliente, o que prometemos, o prazo para resolver e o risco de perder o cliente; registre as reclamações com fidelidade." },
  { key: "cancelamento", label: "Cancelamento", hint: "Pedido de cancelamento ou retenção", focus: "CANCELAMENTO: destaque os motivos do pedido, as tentativas de retenção e as condições oferecidas, a decisão final do cliente e os passos do encerramento (prazos, multas, devoluções)." },
  { key: "cobranca", label: "Cobrança", hint: "Pagamento em atraso ou acordo", focus: "COBRANÇA: destaque valores em aberto, motivo do atraso, acordo proposto ou fechado (parcelas, datas) e as garantias combinadas." },
  { key: "interna", label: "Reunião interna", hint: "Só com a equipe", focus: "reunião INTERNA da equipe (sem cliente): destaque decisões, responsáveis e prazos; 'clima' é o da equipe." },
  { key: "outro", label: "Outro", hint: "Descreva abaixo", focus: "" },
] as const;
export type MeetingContextKey = (typeof MEETING_CONTEXTS)[number]["key"];
export interface MeetingContext {
  key: MeetingContextKey;
  /** Detalhe livre ("cliente quer trocar de plano", "2ª reclamação do mês"…). */
  details?: string;
}
export const meetingContextLabel = (c: MeetingContext | null | undefined) => {
  if (!c) return "";
  const label = MEETING_CONTEXTS.find((x) => x.key === c.key)?.label ?? "";
  const d = c.details?.trim();
  return c.key === "outro" ? d || "Outro" : d ? `${label} — ${d}` : label;
};

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export interface SummaryContext {
  cardTitle?: string | null;
  typeNames: string[];
  fileName: string;
  context?: MeetingContext | null;
}

export function summaryPrompt(transcript: string, ctx: SummaryContext, now = new Date()): string {
  const c = ctx.context ? MEETING_CONTEXTS.find((x) => x.key === ctx.context!.key) : null;
  const details = ctx.context?.details?.trim();
  return [
    "Você recebe a transcrição de uma reunião de um vendedor/atendente com um cliente, registrada num CRM.",
    ctx.cardTitle ? `Negócio/cartão: ${ctx.cardTitle}.` : "",
    c ? `Contexto informado por quem registrou: ${meetingContextLabel(ctx.context)}.${c.focus ? ` Trata-se de ${c.focus}` : ""}` : "",
    c && details && c.key !== "outro" ? `Observação sobre o contexto: ${details}.` : "",
    c ? "Use o contexto para dar o foco certo ao título, ao resumo e às listas, sem inventar nada que não esteja na transcrição." : "",
    `Arquivo: ${ctx.fileName}. Hoje é ${WEEKDAYS[now.getDay()]}, ${iso(now)}.`,
    "Faça um RESUMO EXECUTIVO em português do Brasil, objetivo, só com o que está na transcrição (não invente; nomes, valores, datas e prazos exatos).",
    "Responda SÓ com um JSON, sem texto em volta:",
    '{"titulo": string, "participantes": string[], "resumo": string, "clima": "positivo"|"neutro"|"tenso"|"negativo", "climaMotivo": string, "decisoes": string[], ' +
      '"pontosRelevantes": string[], "pontosAtencao": string[], "demandas": string[], ' +
      '"proximosPassos": [{"acao": string, "responsavel": string|null, "prazo": string|null}], "devolutivas": string[], "reclamacoes": string[], "sugestoes": string[], ' +
      '"proximaReuniao": {"data": "AAAA-MM-DD", "hora": "HH:MM"|null, "duracaoMin": number|null, "assunto": string, "tipo": string|null} | null}',
    "- titulo: assunto da reunião em poucas palavras; resumo: 3 a 6 frases, tom executivo.",
    "- Em cada item das listas, comece com um rótulo curto seguido de dois-pontos (ex.: \"Migração financeira: validar as planilhas com o Camilo\"); o rótulo vai em negrito na nota. Texto puro: não use markdown (nada de ** ou #).",
    "- clima: o tom geral do cliente na reunião; climaMotivo: uma frase explicando. decisoes: o que ficou decidido.",
    "- pontosAtencao: riscos, objeções, prazos apertados, insatisfação; demandas: o que o cliente pediu; devolutivas: o que ficamos de responder/enviar ao cliente.",
    "- Listas vazias quando não houver.",
    `- proximaReuniao: só se ficou COMBINADA uma nova reunião/conversa com data (converta "terça que vem", "dia 15" etc. a partir de hoje; data sem ano = próxima ocorrência). Sem data combinada: null. tipo: um destes, se fizer sentido: ${ctx.typeNames.join(", ")}.`,
    "",
    "Transcrição:",
    '"""',
    transcript,
    '"""',
  ]
    .filter(Boolean)
    .join("\n");
}

export type MeetingClimate = "positivo" | "neutro" | "tenso" | "negativo";

export interface MeetingSummary {
  /** Contexto escolhido antes de resumir (rótulo pronto para a nota). */
  contexto?: string;
  titulo: string;
  participantes: string[];
  resumo: string;
  clima: MeetingClimate | null;
  climaMotivo: string;
  decisoes: string[];
  pontosRelevantes: string[];
  pontosAtencao: string[];
  demandas: string[];
  proximosPassos: { acao: string; responsavel: string | null; prazo: string | null }[];
  devolutivas: string[];
  reclamacoes: string[];
  sugestoes: string[];
  proximaReuniao: { data: string; hora: string | null; duracaoMin: number | null; assunto: string; tipo: string | null } | null;
}

const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean) : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseSummary(answer: string): MeetingSummary {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("A IA não devolveu o resumo. Tente de novo.");
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    throw new Error("A IA devolveu o resumo num formato inválido. Tente de novo.");
  }
  const steps = Array.isArray(j.proximosPassos)
    ? (j.proximosPassos as unknown[])
        .map((p) => (typeof p === "string" ? { acao: p.trim(), responsavel: null, prazo: null } : { acao: str((p as Record<string, unknown>)?.acao), responsavel: str((p as Record<string, unknown>)?.responsavel) || null, prazo: str((p as Record<string, unknown>)?.prazo) || null }))
        .filter((p) => p.acao)
    : [];
  const pr = j.proximaReuniao as Record<string, unknown> | null | undefined;
  const data = str(pr?.data);
  return {
    titulo: str(j.titulo) || "Reunião",
    participantes: strs(j.participantes),
    resumo: str(j.resumo),
    clima: (["positivo", "neutro", "tenso", "negativo"] as const).find((c) => c === str(j.clima).toLowerCase()) ?? null,
    climaMotivo: str(j.climaMotivo),
    decisoes: strs(j.decisoes),
    pontosRelevantes: strs(j.pontosRelevantes),
    pontosAtencao: strs(j.pontosAtencao),
    demandas: strs(j.demandas),
    proximosPassos: steps,
    devolutivas: strs(j.devolutivas),
    reclamacoes: strs(j.reclamacoes),
    sugestoes: strs(j.sugestoes),
    proximaReuniao:
      pr && /^\d{4}-\d{2}-\d{2}$/.test(data)
        ? {
            data,
            hora: /^\d{1,2}:\d{2}$/.test(str(pr.hora)) ? str(pr.hora) : null,
            duracaoMin: typeof pr.duracaoMin === "number" && pr.duracaoMin > 0 ? Math.round(pr.duracaoMin) : null,
            assunto: str(pr.assunto) || "Próxima reunião",
            tipo: str(pr.tipo) || null,
          }
        : null,
  };
}

/** Resumo → texto da nota (para revisar antes de salvar). */
export function summaryNote(s: MeetingSummary, fileName: string): string {
  s = { ...s, ...Object.fromEntries((["decisoes", "pontosRelevantes", "pontosAtencao", "demandas", "devolutivas", "reclamacoes", "sugestoes"] as const).map((k) => [k, s[k].map((x) => x.replace(/\*\*/g, ""))])), proximosPassos: s.proximosPassos.map((p) => ({ ...p, acao: p.acao.replace(/\*\*/g, "") })) };
  const sec = (title: string, items: string[]) => (items.length ? [`${title}:`, ...items.map((i) => `- ${i}`), ""] : []);
  const dt = s.proximaReuniao ? `${s.proximaReuniao.data.split("-").reverse().join("/")}${s.proximaReuniao.hora ? ` às ${s.proximaReuniao.hora}` : ""}` : "";
  return [
    `Resumo executivo da reunião — ${s.titulo}`,
    `(transcrição: ${fileName})`,
    ...(s.contexto ? [`Contexto: ${s.contexto}`] : []),
    "",
    ...(s.participantes.length ? [`Participantes: ${s.participantes.join(", ")}`, ""] : []),
    ...(s.resumo ? [s.resumo, ""] : []),
    ...sec("Pontos relevantes", s.pontosRelevantes),
    ...sec("Pontos de atenção", s.pontosAtencao),
    ...sec("Demandas levantadas", s.demandas),
    ...sec(
      "Próximos passos",
      s.proximosPassos.map((p) => [p.acao, p.responsavel && `responsável: ${p.responsavel}`, p.prazo && `prazo: ${p.prazo}`].filter(Boolean).join(" — ")),
    ),
    ...sec("Devolutivas (ficamos de responder/enviar)", s.devolutivas),
    ...sec("Reclamações", s.reclamacoes),
    ...sec("Sugestões", s.sugestoes),
    ...(s.proximaReuniao ? [`Próxima reunião: ${dt} — ${s.proximaReuniao.assunto}`] : ["Próxima reunião: não ficou data combinada."]),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Próxima reunião combinada → atividade para abrir preenchida (mesmo formato do comando de voz). */
export function nextMeetingActivity(s: MeetingSummary, types: { id: string; name: string; is_meeting?: number }[]): VoiceActivity | null {
  const p = s.proximaReuniao;
  if (!p) return null;
  const [y, m, d] = p.data.split("-").map(Number);
  const when = new Date(y!, m! - 1, d!, 9, 0, 0, 0);
  if (p.hora) {
    const [h, mi] = p.hora.split(":").map(Number);
    when.setHours(h!, mi!, 0, 0);
  }
  const want = p.tipo ? normalizeText(p.tipo) : "";
  const type = (want && types.find((t) => normalizeText(t.name) === want)) || types.find((t) => t.is_meeting) || types.find((t) => /reuni/.test(normalizeText(t.name)));
  return {
    typeId: type?.id ?? null,
    title: p.assunto.slice(0, 200),
    description: [`Combinada na reunião "${s.titulo}".`, ...s.proximosPassos.slice(0, 5).map((x) => `- ${x.acao}`)].join("\n"),
    when,
    timeGiven: !!p.hora,
    durationMin: p.duracaoMin ?? 60,
    whatsapp: false,
    minutesBefore: null,
    contactName: null,
  };
}

/** Arquivo → texto da transcrição (legendas limpas, cortado no limite). */
export async function readTranscript(file: File): Promise<{ text: string; truncated: boolean }> {
  const name = file.name.toLowerCase();
  let text: string;
  if (/\.(docx|pdf)$/.test(name)) {
    const { readDocument } = await import("./copilot/docRead");
    text = (await readDocument(file, false)).text;
  } else if (/\.(txt|vtt|srt|md)$/.test(name) || file.type.startsWith("text/")) text = await file.text();
  else throw new Error("Envie a transcrição em texto (.txt, .vtt, .srt, .md), Word (.docx) ou PDF.");
  text = /\.(vtt|srt)$/.test(name) || /^WEBVTT/.test(text) ? cleanTranscript(text) : text.trim();
  if (text.replace(/\s/g, "").length < 50) throw new Error("O arquivo parece vazio: não há transcrição para resumir.");
  return text.length > MAX_TRANSCRIPT ? { text: text.slice(0, MAX_TRANSCRIPT), truncated: true } : { text, truncated: false };
}

export async function summarizeMeeting(
  ai: AiSettings,
  transcript: string,
  ctx: SummaryContext,
  generate: typeof aiGenerate = aiGenerate,
  now = new Date(),
): Promise<MeetingSummary> {
  const s = parseSummary(await generate(ai, summaryPrompt(transcript, ctx, now), [], 4000));
  const label = meetingContextLabel(ctx.context);
  return label ? { ...s, contexto: label } : s;
}

// ---------- Nota rica (HTML) com gráfico e fluxo ----------

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/**
 * "Rótulo: detalhe" → <strong>Rótulo:</strong> detalhe. A IA às vezes manda o
 * negrito em markdown ("**Rótulo:** detalhe"): vira negrito também, sem os asteriscos.
 */
export const labeled = (t: string) => {
  const md = t.trim().match(/^\*\*(.{1,80}?)\*\*\s*:?\s*(.*)$/s);
  if (md) {
    const label = md[1]!.replace(/:$/, "");
    return md[2] ? `<strong>${esc(label)}:</strong> ${inlineMd(md[2])}` : `<strong>${esc(label)}</strong>`;
  }
  const m = t.match(/^([^:*]{2,60}):\s+(.+)$/s);
  return m ? `<strong>${esc(m[1]!)}:</strong> ${inlineMd(m[2]!)}` : inlineMd(t);
};
/** Negrito/itálico em markdown no meio do texto → HTML (o resto escapado). */
const inlineMd = (t: string) =>
  esc(t)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/\*\*/g, "");
const svgImg = (svg: string, alt: string) => {
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(svg)));
  return `<img src="data:image/svg+xml;base64,${b64}" alt="${esc(alt)}">`;
};
const wrapWords = (t: string, max: number, lines: number): string[] => {
  const out: string[] = [];
  let cur = "";
  for (const w of t.split(/\s+/)) {
    if ((cur + " " + w).trim().length > max) {
      out.push(cur.trim());
      cur = w;
      if (out.length === lines) break;
    } else cur = `${cur} ${w}`;
  }
  if (out.length < lines && cur.trim()) out.push(cur.trim());
  if (out.length === lines && t.length > out.join(" ").length) out[lines - 1] = `${out[lines - 1]!.replace(/.{0,1}$/, "")}…`;
  return out;
};
const FONT = "font-family:Inter,Segoe UI,Arial,sans-serif";
const CLIMA: Record<MeetingClimate, { label: string; color: string; pos: number }> = {
  negativo: { label: "Negativo", color: "#f04438", pos: 0.125 },
  tenso: { label: "Tenso", color: "#f79009", pos: 0.375 },
  neutro: { label: "Neutro", color: "#667085", pos: 0.625 },
  positivo: { label: "Positivo", color: "#12b76a", pos: 0.875 },
};

/** Gráfico de barras: quantos itens em cada parte do resumo, e o clima da reunião. */
export function panoramaSvg(s: MeetingSummary): string | null {
  const rows = [
    ["Decisões", s.decisoes.length, "#465fff"],
    ["Pontos relevantes", s.pontosRelevantes.length, "#2e90fa"],
    ["Pontos de atenção", s.pontosAtencao.length, "#f79009"],
    ["Demandas", s.demandas.length, "#7a5af8"],
    ["Próximos passos", s.proximosPassos.length, "#12b76a"],
    ["Devolutivas", s.devolutivas.length, "#06aed4"],
    ["Reclamações", s.reclamacoes.length, "#f04438"],
    ["Sugestões", s.sugestoes.length, "#ee46bc"],
  ].filter((r) => (r[1] as number) > 0) as [string, number, string][];
  if (rows.length < 2 && !s.clima) return null;
  const W = 640;
  const top = 44;
  const rowH = 26;
  const climaH = s.clima ? 70 : 0;
  const H = top + rows.length * rowH + climaH + 12;
  const max = Math.max(1, ...rows.map((r) => r[1]));
  const barX = 170;
  const barW = W - barX - 60;
  const bars = rows
    .map(([label, n, color], i) => {
      const y = top + i * rowH;
      const w = Math.max(6, (n / max) * barW);
      return `<text x="${barX - 10}" y="${y + 15}" text-anchor="end" font-size="12" fill="#344054">${esc(label)}</text><rect x="${barX}" y="${y + 3}" width="${w}" height="16" rx="4" fill="${color}"/><text x="${barX + w + 8}" y="${y + 15}" font-size="12" font-weight="700" fill="#101828">${n}</text>`;
    })
    .join("");
  let clima = "";
  if (s.clima) {
    const y = top + rows.length * rowH + 22;
    const c = CLIMA[s.clima];
    const segs = (Object.keys(CLIMA) as MeetingClimate[])
      .map((k, i) => `<rect x="${barX + (i * barW) / 4}" y="${y}" width="${barW / 4 - 2}" height="12" rx="3" fill="${CLIMA[k].color}" opacity="${k === s.clima ? 1 : 0.25}"/>`)
      .join("");
    clima = `<text x="${barX - 10}" y="${y + 11}" text-anchor="end" font-size="12" fill="#344054">Clima da reunião</text>${segs}<circle cx="${barX + c.pos * barW}" cy="${y + 6}" r="8" fill="#fff" stroke="${c.color}" stroke-width="3"/><text x="${barX + c.pos * barW}" y="${y + 32}" text-anchor="middle" font-size="12" font-weight="700" fill="${c.color}">${c.label}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="${FONT}"><rect width="${W}" height="${H}" rx="10" fill="#f9fafb"/><text x="16" y="26" font-size="14" font-weight="700" fill="#101828">Panorama da reunião</text>${bars}${clima}</svg>`;
}

/** Fluxo dos próximos passos: caixas numeradas ligadas por setas, com responsável e prazo. */
export function stepsFlowSvg(s: MeetingSummary): string | null {
  const steps = s.proximosPassos.slice(0, 8);
  if (steps.length < 2) return null;
  const perRow = 4;
  const boxW = 140;
  const boxH = 102;
  const gap = 28;
  const W = perRow * boxW + (perRow - 1) * gap + 32;
  const rows = Math.ceil(steps.length / perRow);
  const H = 40 + rows * (boxH + 34);
  const parts: string[] = [`<rect width="${W}" height="${H}" rx="10" fill="#f9fafb"/><text x="16" y="26" font-size="14" font-weight="700" fill="#101828">Fluxo dos próximos passos</text>`];
  steps.forEach((p, i) => {
    const row = Math.floor(i / perRow);
    const col = row % 2 === 0 ? i % perRow : perRow - 1 - (i % perRow); // em "S": a 2ª linha volta
    const x = 16 + col * (boxW + gap);
    const y = 40 + row * (boxH + 34);
    const lines = wrapWords(p.acao.replace(/^[^:]{2,60}:\s+/, ""), 22, 3);
    const meta = [p.responsavel, p.prazo].filter(Boolean).join(" · ");
    parts.push(
      `<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="10" fill="#fff" stroke="#465fff" stroke-width="1.5"/>` +
        `<circle cx="${x + 16}" cy="${y + 16}" r="10" fill="#465fff"/><text x="${x + 16}" y="${y + 20}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${i + 1}</text>` +
        lines.map((l, k) => `<text x="${x + 10}" y="${y + 42 + k * 14}" font-size="11" fill="#101828">${esc(l)}</text>`).join("") +
        (meta ? `<text x="${x + 10}" y="${y + boxH - 8}" font-size="10" fill="#667085">${esc(wrapWords(meta, 24, 1)[0] ?? "")}</text>` : ""),
    );
    const next = i + 1 < steps.length ? i + 1 : null;
    if (next !== null) {
      const nrow = Math.floor(next / perRow);
      if (nrow === row) {
        const dir = row % 2 === 0 ? 1 : -1;
        const ax = dir === 1 ? x + boxW + 4 : x - 4;
        const bx = dir === 1 ? x + boxW + gap - 4 : x - gap + 4;
        parts.push(`<line x1="${ax}" y1="${y + boxH / 2}" x2="${bx}" y2="${y + boxH / 2}" stroke="#98a2b3" stroke-width="2"/><polygon points="${bx},${y + boxH / 2} ${bx - 7 * dir},${y + boxH / 2 - 5} ${bx - 7 * dir},${y + boxH / 2 + 5}" fill="#98a2b3"/>`);
      } else {
        const cx = x + boxW / 2;
        parts.push(`<line x1="${cx}" y1="${y + boxH + 4}" x2="${cx}" y2="${y + boxH + 28}" stroke="#98a2b3" stroke-width="2"/><polygon points="${cx},${y + boxH + 30} ${cx - 5},${y + boxH + 22} ${cx + 5},${y + boxH + 22}" fill="#98a2b3"/>`);
      }
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="${FONT}">${parts.join("")}</svg>`;
}

/** Resumo → HTML da nota rica: títulos, destaques, tabela, gráfico e fluxo. */
export function summaryHtml(s: MeetingSummary, fileName: string): string {
  const list = (items: string[], mark = false) => `<ul>${items.map((i) => `<li><p>${mark ? `<mark>${labeled(i)}</mark>` : labeled(i)}</p></li>`).join("")}</ul>`;
  const sec = (title: string, items: string[], mark = false) => (items.length ? `<h3>${title}</h3>${list(items, mark)}` : "");
  const out: string[] = [`<h2>Resumo executivo — ${esc(s.titulo)}</h2>`];
  const meta = [s.contexto ? `<strong>Contexto:</strong> ${esc(s.contexto)}` : "", s.participantes.length ? `<strong>Participantes:</strong> ${esc(s.participantes.join(", "))}` : "", `<strong>Transcrição:</strong> ${esc(fileName)}`].filter(Boolean);
  out.push(`<p>${meta.join(" · ")}</p>`);
  if (s.resumo) out.push(`<blockquote><p>${esc(s.resumo)}</p></blockquote>`);
  if (s.clima) out.push(`<p><strong>Clima da reunião:</strong> ${CLIMA[s.clima].label}${s.climaMotivo ? ` — ${esc(s.climaMotivo)}` : ""}</p>`);
  const pano = panoramaSvg(s);
  if (pano) out.push(svgImg(pano, "Panorama da reunião"));
  out.push(sec("Decisões", s.decisoes), sec("Pontos relevantes", s.pontosRelevantes), sec("Pontos de atenção", s.pontosAtencao, true), sec("Demandas levantadas", s.demandas));
  if (s.proximosPassos.length) {
    out.push(
      `<h3>Próximos passos</h3><table><tbody><tr><th><p>#</p></th><th><p>Ação</p></th><th><p>Responsável</p></th><th><p>Prazo</p></th></tr>${s.proximosPassos
        .map((p, i) => `<tr><td><p>${i + 1}</p></td><td><p>${labeled(p.acao)}</p></td><td><p>${esc(p.responsavel ?? "—")}</p></td><td><p>${esc(p.prazo ?? "—")}</p></td></tr>`)
        .join("")}</tbody></table>`,
    );
    const flow = stepsFlowSvg(s);
    if (flow) out.push(svgImg(flow, "Fluxo dos próximos passos"));
  }
  out.push(sec("Devolutivas (ficamos de responder ou enviar)", s.devolutivas), sec("Reclamações", s.reclamacoes, true), sec("Sugestões", s.sugestoes));
  const pr = s.proximaReuniao;
  out.push(
    pr
      ? `<p><mark><strong>Próxima reunião:</strong> ${pr.data.split("-").reverse().join("/")}${pr.hora ? ` às ${esc(pr.hora)}` : ""} — ${esc(pr.assunto)}</mark></p>`
      : "<p><strong>Próxima reunião:</strong> não ficou data combinada.</p>",
  );
  return out.filter(Boolean).join("");
}
