// Regras do botão "+" de cadastro rápido (spec 01, seção 3): Tarefa, Contato
// e Organização sempre; Negócio/Ticket/Etapa só se existir funil ativo do tipo.
// Tipos de funil cadastrados (spec 01, seção 2.2) entram depois dos padrão,
// cada um com o tipo de base ao lado: "Licitação (Comercial)".
import type { PipelineType } from "../db/pipelines";
import { PIPELINE_TYPE_LABEL } from "./cardTypes";

export type QuickCreateId = "tarefa" | "contato" | "organizacao" | "negocio" | "ticket" | "projeto" | `tipo:${string}`;

export interface QuickCreateOption {
  id: QuickCreateId;
  label: string;
  requires?: PipelineType;
  /** Tipo de funil cadastrado (o cartão nasce num funil desse tipo). */
  cardTypeId?: string;
}

/** Tipo cadastrado com pelo menos um funil ativo. */
export interface ActiveFunnelType {
  id: string;
  name: string;
  type: PipelineType;
}

export const QUICK_CREATE_OPTIONS: QuickCreateOption[] = [
  { id: "tarefa", label: "Atividade" },
  { id: "contato", label: "Contato" },
  { id: "organizacao", label: "Organização" },
  // O tipo do funil ao lado deixa claro onde o cartão nasce.
  { id: "negocio", label: "Negócio (Comercial)", requires: "comercial" },
  { id: "ticket", label: "Ticket (Operacional)", requires: "operacional" },
  { id: "projeto", label: "Etapa (Projeto)", requires: "projeto" },
];

export function visibleQuickCreateOptions(activeTypes: PipelineType[], funnelTypes: ActiveFunnelType[] = []): QuickCreateOption[] {
  return [
    ...QUICK_CREATE_OPTIONS.filter((o) => !o.requires || activeTypes.includes(o.requires)),
    ...funnelTypes.map((t): QuickCreateOption => ({ id: `tipo:${t.id}`, label: `${t.name} (${PIPELINE_TYPE_LABEL[t.type]})`, requires: t.type, cardTypeId: t.id })),
  ];
}
