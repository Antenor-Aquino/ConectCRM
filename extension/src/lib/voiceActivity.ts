// Comando de voz na nota ditada: "gerar uma atividade para o dia 3 de
// dezembro às 10h, ligação, e mandar lembrete pelo WhatsApp". A IA lê a
// transcrição e devolve os dados da atividade; a tela da atividade abre já
// preenchida para o usuário confirmar (nada é salvo sozinho).
import { aiGenerate, type AiSettings } from "./ai";
import { normalizeText } from "./search";

export interface VoiceActivity {
  /** Id do tipo de atividade (achado pelo nome dito), ou null = padrão da tela. */
  typeId: string | null;
  title: string;
  description: string;
  /** Início, no horário local. */
  when: Date;
  /** A hora foi dita (senão, 09:00). */
  timeGiven: boolean;
  durationMin: number | null;
  /** Lembrar o contato pelo WhatsApp. */
  whatsapp: boolean;
  /** Minutos antes do início para o lembrete do contato (null = padrão). */
  minutesBefore: number | null;
  /** Nome de quem recebe o lembrete, se foi dito. */
  contactName: string | null;
}

/** Só pergunta à IA quando o áudio parece pedir uma atividade. */
export function mayHaveActivityCommand(text: string): boolean {
  return /\b(atividade|tarefa|agend|marc|lembr|follow|compromisso|reuniao|ligacao|visita)/.test(normalizeText(text));
}

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function activityPrompt(text: string, typeNames: string[], now: Date): string {
  return [
    "Você lê uma nota ditada por voz num CRM. Diga se o usuário pediu para CRIAR/GERAR/AGENDAR uma atividade (tarefa, ligação, reunião, visita etc.) e extraia os dados.",
    `Hoje é ${WEEKDAYS[now.getDay()]}, ${iso(now)}. Converta datas relativas ("amanhã", "sexta", "dia 3 de dezembro", "semana que vem") em AAAA-MM-DD; datas sem ano são a próxima ocorrência.`,
    `Tipos de atividade cadastrados: ${typeNames.join(", ")}. Em "tipo", use exatamente um desses nomes (o mais próximo do que foi dito) ou null.`,
    "Responda SÓ com um JSON, sem texto em volta:",
    '{"criar": true|false, "tipo": string|null, "titulo": string, "descricao": string, "data": "AAAA-MM-DD"|null, "hora": "HH:MM"|null, ' +
      '"duracaoMin": number|null, "lembreteWhatsapp": true|false, "minutosAntes": number|null, "contato": string|null}',
    "- criar: true só se houver um pedido claro de criar/agendar uma atividade; mencionar algo que já aconteceu não conta.",
    "- titulo: curto e no imperativo (ex.: \"Solicitar à Rose a emissão do contrato\"); descricao: o objetivo e os detalhes citados no pedido.",
    "- lembreteWhatsapp: true só se pedir para lembrar/avisar o CONTATO pelo WhatsApp (o tipo de atividade 'WhatsApp' sozinho não conta).",
    "- minutosAntes: antecedência do lembrete do contato se foi dita (\"1 hora antes\" = 60, \"um dia antes\" = 1440); contato: nome de quem recebe o lembrete, se dito.",
    "",
    "Nota:",
    '"""',
    text.trim(),
    '"""',
  ].join("\n");
}

/** Lê a resposta da IA → atividade (ou null se não houve pedido). */
export function parseActivityAnswer(answer: string, types: { id: string; name: string }[], now: Date): VoiceActivity | null {
  const m = answer.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (j.criar !== true) return null;
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
  const tipo = normalizeText(s(j.tipo));
  const type = tipo ? (types.find((t) => normalizeText(t.name) === tipo) ?? types.find((t) => normalizeText(t.name).includes(tipo) || tipo.includes(normalizeText(t.name)))) : undefined;
  const date = s(j.data).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const time = s(j.hora).match(/^(\d{1,2}):(\d{2})$/);
  const when = date ? new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (time && Number(time[1]) < 24 && Number(time[2]) < 60) when.setHours(Number(time[1]), Number(time[2]), 0, 0);
  else when.setHours(9, 0, 0, 0);
  return {
    typeId: type?.id ?? null,
    title: s(j.titulo) || (type ? type.name : "Atividade"),
    description: s(j.descricao),
    when,
    timeGiven: !!time,
    durationMin: n(j.duracaoMin),
    whatsapp: j.lembreteWhatsapp === true,
    minutesBefore: n(j.minutosAntes),
    contactName: s(j.contato) || null,
  };
}

/** Pergunta à IA se a nota pede uma atividade. Falha da IA = sem atividade (a nota segue normal). */
export async function extractVoiceActivity(
  ai: AiSettings,
  text: string,
  types: { id: string; name: string }[],
  now = new Date(),
  generate: typeof aiGenerate = aiGenerate,
): Promise<VoiceActivity | null> {
  if (!mayHaveActivityCommand(text) || !types.length) return null;
  try {
    return parseActivityAnswer(await generate(ai, activityPrompt(text, types.map((t) => t.name), now), [], 800), types, now);
  } catch {
    return null;
  }
}
