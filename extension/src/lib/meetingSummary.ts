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

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function summaryPrompt(transcript: string, ctx: { cardTitle?: string | null; typeNames: string[]; fileName: string }, now = new Date()): string {
  return [
    "Você recebe a transcrição de uma reunião de um vendedor/atendente com um cliente, registrada num CRM.",
    ctx.cardTitle ? `Negócio/cartão: ${ctx.cardTitle}.` : "",
    `Arquivo: ${ctx.fileName}. Hoje é ${WEEKDAYS[now.getDay()]}, ${iso(now)}.`,
    "Faça um RESUMO EXECUTIVO em português do Brasil, objetivo, só com o que está na transcrição (não invente; nomes, valores, datas e prazos exatos).",
    "Responda SÓ com um JSON, sem texto em volta:",
    '{"titulo": string, "participantes": string[], "resumo": string, "pontosRelevantes": string[], "pontosAtencao": string[], "demandas": string[], ' +
      '"proximosPassos": [{"acao": string, "responsavel": string|null, "prazo": string|null}], "devolutivas": string[], "reclamacoes": string[], "sugestoes": string[], ' +
      '"proximaReuniao": {"data": "AAAA-MM-DD", "hora": "HH:MM"|null, "duracaoMin": number|null, "assunto": string, "tipo": string|null} | null}',
    "- titulo: assunto da reunião em poucas palavras; resumo: 3 a 6 frases.",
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

export interface MeetingSummary {
  titulo: string;
  participantes: string[];
  resumo: string;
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
  const sec = (title: string, items: string[]) => (items.length ? [`${title}:`, ...items.map((i) => `- ${i}`), ""] : []);
  const dt = s.proximaReuniao ? `${s.proximaReuniao.data.split("-").reverse().join("/")}${s.proximaReuniao.hora ? ` às ${s.proximaReuniao.hora}` : ""}` : "";
  return [
    `Resumo executivo da reunião — ${s.titulo}`,
    `(transcrição: ${fileName})`,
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
  ctx: { cardTitle?: string | null; typeNames: string[]; fileName: string },
  generate: typeof aiGenerate = aiGenerate,
  now = new Date(),
): Promise<MeetingSummary> {
  return parseSummary(await generate(ai, summaryPrompt(transcript, ctx, now), [], 4000));
}
