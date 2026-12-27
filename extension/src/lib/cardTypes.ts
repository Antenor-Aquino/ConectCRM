// Textos de cada tipo de funil/cartão (spec 01).
import type { DealKind, PipelineType } from "../db/pipelines";

export const PIPELINE_TYPE_LABEL: Record<PipelineType, string> = { comercial: "Comercial", operacional: "Operacional", projeto: "Projeto" };

/** Ordem das categorias de funil nas listas (dentro de cada uma, por nome). */
export const PIPELINE_TYPE_ORDER: PipelineType[] = ["comercial", "projeto", "operacional"];

export const CARD_TEXT: Record<
  PipelineType,
  { kind: DealKind; newTitle: string; noun: string; titleLabel: string; titlePlaceholder: string; pipelineSection: string; stageLabel: string }
> = {
  comercial: {
    kind: "deal",
    newTitle: "Nova negociação",
    noun: "negócio",
    titleLabel: "Nome da negociação",
    titlePlaceholder: "Ex.: Proposta de licenças 2026",
    pipelineSection: "Funil",
    stageLabel: "Etapa",
  },
  operacional: {
    kind: "ticket",
    newTitle: "Novo ticket",
    noun: "ticket",
    titleLabel: "Título do ticket",
    titlePlaceholder: "Ex: Falha no acesso do cliente",
    pipelineSection: "Funil operacional",
    stageLabel: "Etapa do ticket",
  },
  projeto: {
    kind: "project",
    newTitle: "Nova etapa",
    noun: "etapa",
    titleLabel: "Título",
    titlePlaceholder: "Ex.: Implantação na unidade Centro",
    pipelineSection: "Funil de projeto",
    stageLabel: "Etapa",
  },
};

/** Desfecho do cartão por tipo de funil. No banco é sempre won/lost; só os
 * termos mudam: Ganho/Perdido (comercial), Resolvido/Não resolvido
 * (operacional), Concluído/Não concluído (projeto). Verde e vermelho em todos.
 * "Pendente" (amarelo) é igual nos três: aguarda a avaliação do usuário para o
 * desfecho final e não conta como fechado. */
export interface OutcomeText {
  won: string;
  lost: string;
  pending: string;
  pendingPlural: string;
  markPending: string;
  markedPending: string;
  wonPlural: string;
  lostPlural: string;
  /** "Marcar como perdido" / "Marcar como não resolvido"... */
  markLost: string;
  /** Histórico: "Marcou como ganho"... */
  markedWon: string;
  markedLost: string;
  lossReason: string;
  lossNote: string;
  rate: string;
  rateDetail: string;
  /** "até o ganho" / "até a resolução" / "até a conclusão" */
  cycle: string;
}

export const OUTCOME_TEXT: Record<PipelineType, OutcomeText> = {
  comercial: {
    won: "Ganho",
    pending: "Pendente",
    pendingPlural: "Pendentes",
    markPending: "Marcar como pendente",
    markedPending: "Marcou como pendente",
    lost: "Perdido",
    wonPlural: "Ganhos",
    lostPlural: "Perdidos",
    markLost: "Marcar como perdido",
    markedWon: "Marcou como ganho",
    markedLost: "Marcou como perdido",
    lossReason: "Motivo da perda",
    lossNote: "Observação da perda",
    rate: "Taxa de conversão",
    rateDetail: "ganhos ÷ (ganhos + perdidos)",
    cycle: "até o ganho",
  },
  operacional: {
    won: "Resolvido",
    pending: "Pendente",
    pendingPlural: "Pendentes",
    markPending: "Marcar como pendente",
    markedPending: "Marcou como pendente",
    lost: "Não resolvido",
    wonPlural: "Resolvidos",
    lostPlural: "Não resolvidos",
    markLost: "Marcar como não resolvido",
    markedWon: "Marcou como resolvido",
    markedLost: "Marcou como não resolvido",
    lossReason: "Motivo (não resolvido)",
    lossNote: "Observação (não resolvido)",
    rate: "Taxa de resolução",
    rateDetail: "resolvidos ÷ (resolvidos + não resolvidos)",
    cycle: "até a resolução",
  },
  projeto: {
    won: "Concluído",
    pending: "Pendente",
    pendingPlural: "Pendentes",
    markPending: "Marcar como pendente",
    markedPending: "Marcou como pendente",
    lost: "Não concluído",
    wonPlural: "Concluídos",
    lostPlural: "Não concluídos",
    markLost: "Marcar como não concluído",
    markedWon: "Marcou como concluído",
    markedLost: "Marcou como não concluído",
    lossReason: "Motivo (não concluído)",
    lossNote: "Observação (não concluído)",
    rate: "Taxa de conclusão",
    rateDetail: "concluídos ÷ (concluídos + não concluídos)",
    cycle: "até a conclusão",
  },
};

export const PIPELINE_TYPE_BY_KIND: Record<DealKind, PipelineType> = { deal: "comercial", ticket: "operacional", project: "projeto" };

/** Termo do status de um cartão ("Ganho", "Resolvido", "Pendente"...); null se aberto. */
export function outcomeLabel(type: PipelineType, status: "open" | "pending" | "won" | "lost"): string | null {
  return status === "open" ? null : OUTCOME_TEXT[type][status];
}

// ---------- Tipos de funil cadastrados (spec 01, seção 2.2) ----------
// Um tipo cadastrado ("Licitação", "Chamado"...) tem por base um tipo padrão e
// se comporta igual a ele; só os textos do cartão mudam. A "categoria" de um
// funil é o tipo cadastrado (id) ou, sem ele, o tipo padrão.

/** O que as telas precisam saber do funil para os textos. */
export interface TypedPipeline {
  type: PipelineType;
  card_type_id?: string | null;
  card_type_name?: string | null;
  card_type_gender?: "m" | "f" | null;
}

export type CardText = (typeof CARD_TEXT)[PipelineType];

/** Comparação de nomes de tipo: sem acento, sem maiúsculas, espaços simples. */
export function normalizeTypeName(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** "Licitação" → "licitação"; siglas ("OS", "RH") ficam como estão. */
export function typeNoun(name: string): string {
  const n = name.trim();
  return n.length > 1 && n[1] === n[1]!.toLowerCase() ? n[0]!.toLowerCase() + n.slice(1) : n;
}

/** Textos do cartão do funil: os do tipo padrão, com o nome do tipo cadastrado quando houver. */
export function cardText(p: TypedPipeline): CardText {
  const base = CARD_TEXT[p.type];
  if (!p.card_type_id || !p.card_type_name) return base;
  const noun = typeNoun(p.card_type_name);
  const f = p.card_type_gender === "f";
  return {
    ...base,
    newTitle: `${f ? "Nova" : "Novo"} ${noun}`,
    noun,
    titleLabel: `Título ${f ? "da" : "do"} ${noun}`,
    pipelineSection: "Funil",
    stageLabel: "Etapa",
  };
}

/** Chave da categoria do funil: id do tipo cadastrado ou o tipo padrão. */
export function categoryKey(p: TypedPipeline): string {
  return p.card_type_id ?? p.type;
}

/** Nome da categoria: "Licitação" (tipo cadastrado) ou "Comercial". */
export function categoryLabel(p: TypedPipeline): string {
  return p.card_type_id && p.card_type_name ? p.card_type_name : PIPELINE_TYPE_LABEL[p.type];
}

export interface FunnelCategory {
  key: string;
  type: PipelineType;
  cardTypeId: string | null;
  label: string;
  /** Um funil da categoria (para os textos). */
  sample: TypedPipeline;
}

/** Categorias dos funis, na ordem das listas: cada tipo padrão seguido dos tipos com essa base. */
export function funnelCategories(pipelines: TypedPipeline[]): FunnelCategory[] {
  const seen = new Map<string, FunnelCategory>();
  for (const p of pipelines) {
    const key = categoryKey(p);
    if (!seen.has(key)) seen.set(key, { key, type: p.type, cardTypeId: p.card_type_id ?? null, label: categoryLabel(p), sample: p });
  }
  return [...seen.values()].sort(
    (a, b) =>
      PIPELINE_TYPE_ORDER.indexOf(a.type) - PIPELINE_TYPE_ORDER.indexOf(b.type) ||
      Number(!!a.cardTypeId) - Number(!!b.cardTypeId) ||
      a.label.localeCompare(b.label, "pt-BR", { sensitivity: "base" }),
  );
}
