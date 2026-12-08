// Radar Caixa Escolar MG (spec 25): os orçamentos que o robô local acha no
// portal Caixa Escolar (SEE-MG) viram cartões num funil comercial e
// acompanham o processo até o resultado. O service worker lê o Radar
// (http://127.0.0.1:8765/api/crm/oportunidades, só leitura) e manda a lista
// para cá. Vínculos em external_ref (provider "radar"):
//   - deal: external_id = idBudget do portal; source_updated_at guarda o que
//     já foi aplicado ao cartão (JSON RadarAplicado), para nunca repetir nem
//     voltar etapa;
//   - organization: external_id = "inep:<INEP>" ou "email:<e-mail>" da escola.
// O prazo de envio da proposta vira a atividade "Enviar proposta no portal"
// (lembrete 1 dia antes), concluída sozinha quando a proposta aparece enviada.
// Regras: o cartão só avança (entrada → proposta enviada → resultado). Com a
// proposta enviada ou o resultado no portal (aprovada, recusada ou cancelada) o cartão fica
// "Pendente": o desfecho final (ganho/perdido) é decisão do usuário. Se o
// usuário já fechou o cartão à mão, o Radar não mexe no status; cartão
// excluído no CRM não volta.
import { createActivity, updateActivity } from "./activities";
import { createOrganization, findOrganizationByCnpj } from "./contacts";
import { getCustomValues, listCustomFields, setCustomValues, type CustomValue } from "./customFields";
import { createCard, getCardRow, moveCard, setCardStatus, updateCard } from "./deals";
import { defaultChoices, mergeRecords } from "./mergeRecords";
import { addNote, listNotes, updateNote } from "./notes";
import { listStages } from "./pipelines";
import { createTag, getEntityTags, listTags, setEntityTags } from "./tags";
import { insertRow, updateRow, type DbContext } from "./repo";
import { many, one, withTransaction, type DatabaseSync } from "./sql";
import { isSimilar, nameSimilarity } from "../lib/similarity";

export const RADAR_PROVIDER = "radar";
export const RADAR_ORIGIN = "Radar Caixa Escolar MG";

export type RadarStatusPortal = "ENVI" | "APRO" | "RECU" | "CANC";

/** Uma oportunidade como o Radar manda (rota /api/crm/oportunidades). */
export interface RadarOportunidade {
  id: number;
  pedido: string | null;
  escola: string;
  municipio: string;
  grupo?: string | null;
  link: string;
  emailEscola?: string | null;
  cnpjEscola?: string | null;
  censo?: { inep: string; nome?: string | null; turmas?: number | null; endereco?: string | null; telefone?: string | null } | null;
  termos: string[];
  iniciativa?: string | null;
  itens: { descricao?: string | null; tipo?: string | null; quantidade?: string | null; unidade?: string | null; garantia?: string | null }[];
  valorEstimado?: number | null;
  prazoEnvio?: string | null;
  entrega?: string | null;
  encontradoEm?: string | null;
  situacao: "nova" | "tratada" | "descartada";
  arquivado: boolean;
  foraDaListagem: boolean;
  statusPortal?: RadarStatusPortal | null;
  statusPortalEm?: string | null;
  motivoCancelamento?: string | null;
  meuValor?: number | null;
  apuracao?: {
    total: number;
    posicao: number | null;
    meuValor: number | null;
    vencedor: string | null;
    valorVencedor: number | null;
    venci: boolean;
    participantes: { nome: string; valor: number | null; posicao: number; vencedor: boolean; eu: boolean }[];
  } | null;
}

/** De onde começar ao ligar a integração. */
export type RadarInicio = "novas" | "abertas" | "historico";

export interface RadarSyncConfig {
  pipelineId: string;
  /** Etapa dos orçamentos novos (vazio = primeira etapa do funil). */
  stageEntrada?: string | null;
  /** Etapa ao enviar a proposta no portal (vazio = não move). */
  stageEnviada?: string | null;
  /** Etapa ao ganhar (vazio = não move; o cartão fica Ganho onde estiver). */
  stageGanha?: string | null;
  /** Só os orçamentos com alguma destas palavras-chave (vazio = todos). */
  termos?: string[];
  inicio: RadarInicio;
  /** Quando a integração foi ligada (ISO): referência de "novas" e "abertas". */
  ativadoEm: string;
  /** Decisões do usuário sobre orçamentos parecidos com cartões que já existem (por idBudget). */
  decisoes?: Record<string, RadarDecisao>;
  /** 0.2.184: orçamentos com esta palavra-chave vão para outro funil (a primeira regra que bater vale). */
  rotas?: RadarRota[];
}

/** Regra "palavra-chave → funil": o orçamento com a palavra (nas palavras-chave que o Radar achou ou
 * na descrição dos itens; ignora caixa e acento, e "certificado" pega "certificados") vira cartão neste funil. */
export interface RadarRota {
  termo: string;
  pipelineId: string;
  stageEntrada?: string | null;
  stageEnviada?: string | null;
  stageGanha?: string | null;
}

/** Funil e etapas de um cartão do Radar. */
export type RadarDestino = Pick<RadarSyncConfig, "pipelineId" | "stageEntrada" | "stageEnviada" | "stageGanha">;

/** "criar" = cartão novo mesmo assim; "ignorar" = não criar; "usar:<id>" = vincular ao cartão existente. */
export type RadarDecisao = "criar" | "ignorar" | `usar:${string}`;

/** Orçamento que não virou cartão porque há cartão de nome parecido: aguarda a decisão do usuário. */
export interface RadarParecido {
  id: number;
  pedido: string | null;
  escola: string;
  municipio: string;
  cartoes: { id: string; titulo: string; funil: string; etapa: string; status: string; score: number }[];
}

export type RadarEstado = "entrada" | "enviada" | "ganha" | "perdida" | "cancelada";
const RANK: Record<RadarEstado, number> = { entrada: 0, enviada: 1, ganha: 2, perdida: 2, cancelada: 2 };

/** O que já foi aplicado ao cartão (fica em external_ref.source_updated_at). */
interface RadarAplicado {
  e: RadarEstado;
  /** Valor da proposta já levado ao cartão. */
  v?: number | null;
  /** Nota do mapa de apuração já criada. */
  m?: boolean;
  /** Atividade "Enviar proposta no portal" criada pelo Radar. */
  a?: string | null;
  /** 0.2.161: já conferido se o Radar tinha fechado o cartão (ganho/perdido) para virar Pendente. */
  p?: number;
  /** 0.2.163: o usuário já disse que não é duplicado de nenhum cartão (ou já juntou). */
  d?: number;
  /** Notas, campos (Processo SGD, Qtd Turmas) e etiquetas (MG, Pública) já aplicados. */
  x?: number;
  /** 0.2.164: link da oportunidade já posto na nota "Contato e prazos". */
  l?: number;
  /** 0.2.164: já conferido se o cartão com proposta enviada devia estar Pendente. */
  q?: number;
  /** 0.2.168: nota com o histórico de status do portal já registrada nos cartões anteriores. */
  h?: number;
  /** 0.2.168: já conferido se outro cartão do Radar tem o mesmo pedido (ou o usuário decidiu). */
  s?: number;
}

/** Versão do pacote "notas + campos + etiquetas"; cartões com x menor recebem uma vez. */
const EXTRAS_VERSAO = 1;
export const RADAR_TAGS = ["MG", "Pública"];

export interface RadarSyncItem {
  kind: "created" | "sent" | "won" | "lost" | "canceled";
  dealId: string;
  title: string;
}

export interface RadarSyncResult {
  created: number;
  updated: number;
  skipped: number;
  items: RadarSyncItem[];
  errors: { id: number; error: string }[];
  /** Esperando a confirmação do usuário (cartão de nome parecido que não veio do Radar). */
  parecidos: RadarParecido[];
  /** Cartões fechados pelo Radar antes da 0.2.160 que voltaram para Pendente. */
  convertidos: number;
  /** Quantos ficaram de fora, por motivo. */
  fora: Partial<Record<RadarMotivo, number>>;
  /** Quantos o Radar mandou e quantos já tinham cartão. */
  recebidos: number;
  comCartao: number;
}

export function radarEstado(o: Pick<RadarOportunidade, "statusPortal">): RadarEstado {
  switch (o.statusPortal) {
    case "APRO":
      return "ganha";
    case "RECU":
      return "perdida";
    case "CANC":
      return "cancelada";
    case "ENVI":
      return "enviada";
    default:
      return "entrada";
  }
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Passa no filtro de palavras-chave (vazio = todas). Quem bate numa regra de funil passa sempre. */
export function radarTemTermo(o: Pick<RadarOportunidade, "termos"> & Partial<Pick<RadarOportunidade, "itens" | "iniciativa">>, termos: string[] | undefined, rotas?: RadarRota[]): boolean {
  if (rotas?.some((r) => radarBateRota(o, r))) return true;
  const quer = (termos ?? []).map(semAcento).filter(Boolean);
  if (!quer.length) return true;
  return o.termos.some((t) => quer.includes(semAcento(t)));
}

/** O orçamento tem a palavra da regra (nas palavras-chave achadas pelo Radar ou nos itens). */
export function radarBateRota(o: Pick<RadarOportunidade, "termos"> & Partial<Pick<RadarOportunidade, "itens" | "iniciativa">>, r: Pick<RadarRota, "termo">): boolean {
  const quer = semAcento(r.termo);
  if (!quer) return false;
  const textos = [...o.termos, ...(o.itens ?? []).map((i) => i.descricao ?? ""), o.iniciativa ?? ""];
  return textos.some((t) => semAcento(t).includes(quer));
}

/** Funil e etapas do cartão novo: a primeira regra que bater (com funil válido) ou o funil padrão. */
export function radarDestino(o: RadarOportunidade, cfg: RadarSyncConfig, funilExiste: (id: string) => boolean = () => true): RadarDestino {
  const r = cfg.rotas?.find((x) => x.pipelineId && funilExiste(x.pipelineId) && radarBateRota(o, x));
  return r ? { pipelineId: r.pipelineId, stageEntrada: r.stageEntrada, stageEnviada: r.stageEnviada, stageGanha: r.stageGanha } : cfg;
}

/** Etapas para um cartão que já existe: as do funil em que ele está (regra ou padrão). */
function destinoDoFunil(cfg: RadarSyncConfig, pipelineId: string): RadarDestino | null {
  if (pipelineId === cfg.pipelineId) return cfg;
  const r = cfg.rotas?.find((x) => x.pipelineId === pipelineId);
  return r ? { pipelineId: r.pipelineId, stageEntrada: r.stageEntrada, stageEnviada: r.stageEnviada, stageGanha: r.stageGanha } : null;
}

/** Por que um orçamento ficou de fora (para a tela de configurações). */
export type RadarMotivo = "descartada" | "arquivada" | "termos" | "inicio" | "excluido" | "parecido" | "ignorado";
export const RADAR_MOTIVO_TEXTO: Record<RadarMotivo, string> = {
  descartada: "descartado(s) no Radar",
  arquivada: "arquivado(s) no Radar sem proposta enviada",
  termos: "sem as palavras-chave marcadas",
  inicio: "anteriores ao ponto de partida escolhido",
  excluido: "com cartão excluído no CRM",
  parecido: "aguardando a sua confirmação (cartão parecido)",
  ignorado: "marcado(s) como Não criar",
};

/** Motivo para não virar cartão novo, ou null se pode (o que já tem cartão segue sempre). */
export function radarMotivoFora(o: RadarOportunidade, cfg: RadarSyncConfig): RadarMotivo | null {
  if (o.situacao === "descartada") return "descartada";
  if (o.arquivado && !o.statusPortal) return "arquivada";
  if (!radarTemTermo(o, cfg.termos, cfg.rotas)) return "termos";
  if (cfg.inicio === "historico") return null;
  const nova = !!o.encontradoEm && new Date(o.encontradoEm).getTime() >= new Date(cfg.ativadoEm).getTime();
  if (nova) return null;
  if (cfg.inicio === "novas") return "inicio";
  // "abertas": ainda no prazo na listagem do portal, ou proposta enviada aguardando resultado.
  const noPrazo = !o.foraDaListagem && (!o.prazoEnvio || new Date(o.prazoEnvio).getTime() > Date.now());
  return noPrazo || o.statusPortal === "ENVI" ? null : "inicio";
}

/** Pode virar cartão novo, conforme as configurações. */
export function radarElegivel(o: RadarOportunidade, cfg: RadarSyncConfig): boolean {
  return radarMotivoFora(o, cfg) === null;
}

const moeda = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const toCents = (v: number | null | undefined) => (v == null || !Number.isFinite(v) || v < 0 ? 0 : Math.round(v * 100));

/** Valor do cartão: a proposta enviada; senão o estimado (o portal usa R$ 1,00 quando a escola não estima). */
function valorCartao(o: RadarOportunidade): number {
  if (o.meuValor != null && o.meuValor > 0) return toCents(o.meuValor);
  return o.valorEstimado != null && o.valorEstimado > 1 ? toCents(o.valorEstimado) : 0;
}

export function radarTitulo(o: RadarOportunidade): string {
  return `${o.escola || "Escola"}${o.pedido ? ` — Pedido ${o.pedido}` : ""}`.slice(0, 200);
}

export function radarDescricao(o: RadarOportunidade): string {
  const l: string[] = ["Orçamento do portal Caixa Escolar (SEE-MG), trazido pelo Radar Caixa Escolar MG."];
  l.push([o.pedido && `Pedido: ${o.pedido}`, o.municipio && `Município: ${o.municipio}`, o.grupo && `Grupo: ${o.grupo}`].filter(Boolean).join(" · "));
  if (o.censo) l.push([o.censo.turmas != null && `Turmas (Censo): ${o.censo.turmas}`, `INEP: ${o.censo.inep}`].filter(Boolean).join(" · "));
  if (o.termos.length) l.push(`Palavras-chave: ${o.termos.join(", ")}`);
  if (o.valorEstimado != null && o.valorEstimado > 1) l.push(`Valor estimado pela escola: ${moeda(o.valorEstimado)}`);
  if (o.itens.length) {
    l.push("Itens:");
    for (const i of o.itens.slice(0, 20)) {
      const qtd = i.quantidade ? `${Number(i.quantidade).toLocaleString("pt-BR")} ${i.unidade ?? ""}`.trim() : "";
      l.push(`- ${[qtd, i.tipo, i.descricao].filter(Boolean).join(" — ")}`.slice(0, 600));
    }
    if (o.itens.length > 20) l.push(`(+${o.itens.length - 20} itens)`);
  }
  if (o.link) l.push(`Abrir no portal: ${o.link}`);
  return l.join("\n");
}

const RESULTADO: Partial<Record<RadarEstado, string>> = { ganha: "APROVADA", perdida: "RECUSADA", cancelada: "CANCELADA" };
const temMapa = (o: RadarOportunidade) => !!o.apuracao?.participantes.length;

/** Nota do resultado: status no portal e o resumo do mapa de apuração (se o Radar já leu). */
export function radarNotaResultado(o: RadarOportunidade, e: RadarEstado): string | null {
  const st = RESULTADO[e];
  const a = o.apuracao;
  if (!st && !temMapa(o)) return null;
  const l = [`Resultado no portal (pedido ${o.pedido ?? o.id}): ${st ?? "mapa de apuração publicado"}${e === "ganha" && a?.venci ? " — você venceu" : ""}`];
  if (e === "cancelada") l.push(`Motivo: ${o.motivoCancelamento || "não informado pelo portal"}`);
  if (a && temMapa(o)) {
    const meu = a.meuValor ?? o.meuValor ?? null;
    l.push(
      [
        a.posicao ? `Sua posição: ${a.posicao}º de ${a.total}` : `${a.total} participante(s)`,
        meu != null && `seu valor ${moeda(meu)}`,
        a.venci ? null : `vencedor ${a.vencedor ?? "não informado"} (${moeda(a.valorVencedor)})`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    l.push("", "Mapa de apuração:");
    for (const p of a.participantes) {
      const dif = !p.eu && meu && p.valor != null ? ` (${p.valor >= meu ? "+" : ""}${(((p.valor - meu) / meu) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% do seu)` : "";
      l.push(`${p.posicao}º ${p.nome}${p.eu ? " (você)" : ""}${p.vencedor ? " · vencedor" : ""} — ${moeda(p.valor)}${dif}`);
    }
  } else if (e !== "cancelada") {
    l.push("O mapa de apuração ainda não foi lido pelo Radar; quando for, entra numa nota nova.");
  }
  return l.join("\n");
}

const dataHora = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const limpo = (t: string | null | undefined) => (t ?? "").trim();

/** "30/11/2026 às 09:56" (ou null sem data válida). */
export function radarDataAs(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("pt-BR", o);
  return `${f({ day: "2-digit", month: "2-digit", year: "numeric" })} às ${f({ hour: "2-digit", minute: "2-digit" })}`;
}

/** Nome do status como no Radar/portal. */
export const RADAR_STATUS_NOME: Record<RadarEstado, string> = { entrada: "Nova", enviada: "Enviada", ganha: "Aprovada", perdida: "Recusada", cancelada: "Cancelada" };

/** Nota de mudança de status do portal: "Status no portal: Nova → Enviada em 30/11/2026 às 09:56". */
export function radarNotaStatus(o: Pick<RadarOportunidade, "pedido" | "id">, de: RadarEstado, para: RadarEstado, em: string | null | undefined): string {
  const quando = radarDataAs(em);
  return `Status no portal (pedido ${o.pedido ?? o.id}): ${RADAR_STATUS_NOME[de]} → ${RADAR_STATUS_NOME[para]}${quando ? ` em ${quando}` : " (data não informada pelo portal)"}`;
}

/** Cartões anteriores (uma vez): o histórico de status que existe no Radar (quando foi encontrado e a data do status atual). */
export function radarNotaHistorico(o: RadarOportunidade, e: RadarEstado, novo = false): string {
  const l = [novo ? `Status no portal (pedido ${o.pedido ?? o.id}):` : `Status no portal (pedido ${o.pedido ?? o.id}) — histórico até agora; daqui em diante cada mudança entra numa nota:`];
  const achado = radarDataAs(o.encontradoEm);
  l.push(`Nova${achado ? ` — encontrado pelo Radar em ${achado}` : " — data não registrada"}`);
  const atual = radarDataAs(o.statusPortalEm);
  const em = atual ? ` em ${atual}` : " (data não informada pelo portal)";
  if (e === "enviada") l.push(`Nova → Enviada${em}`);
  else if (e === "cancelada" && !((o.meuValor ?? 0) > 0)) l.push(`Nova → Cancelada${em}`);
  else if (e !== "entrada") l.push("Nova → Enviada (data não registrada)", `Enviada → ${RADAR_STATUS_NOME[e]}${em}`);
  return l.join("\n");
}

/** Um texto por item; com mais de um item, numera. Vazio se nenhum item tem o campo. */
function porItem(o: RadarOportunidade, campo: "descricao" | "garantia"): string {
  const itens = o.itens.map((i, n) => ({ n: n + 1, tipo: limpo(i.tipo), texto: limpo(i[campo]) })).filter((i) => i.texto);
  if (!itens.length) return "";
  if (o.itens.length === 1) return itens[0]!.texto;
  return itens.map((i) => `Item ${i.n}${i.tipo ? ` (${i.tipo})` : ""}: ${i.texto}`).join("\n\n");
}

/** As três notas do orçamento: descrição do processo, garantia exigida e contato/prazos. */
export function radarNotas(o: RadarOportunidade): string[] {
  const ped = o.pedido ?? String(o.id);
  const notas: string[] = [];
  const desc = porItem(o, "descricao");
  if (desc) notas.push(`Descrição do processo (pedido ${ped}):\n${desc}`);
  const gar = porItem(o, "garantia");
  if (gar) notas.push(`Garantia exigida (pedido ${ped}):\n${gar}`);
  const emails = (o.emailEscola ?? "").split(/[;,\s]+/).filter(Boolean);
  notas.push(
    [
      `Contato e prazos (pedido ${ped}):`,
      `E-mail da escola: ${emails.join("; ") || "não informado"}`,
      `Envio da proposta: ${dataHora(o.prazoEnvio)}`,
      `Entrega: ${dataHora(o.entrega)}`,
      ...(o.link ? [`Link da oportunidade: ${o.link}`] : []),
    ].join("\n"),
  );
  return notas;
}

const chaveNome = (s: string) => semAcento(s).replace(/\s+/g, " ");

/** Preenche Processo SGD e Qtd Turmas (campos do cartão achados pelo nome), sem apagar o que o usuário digitou. */
function preencherCampos(db: DatabaseSync, ctx: DbContext, dealId: string, pipelineId: string, o: RadarOportunidade): void {
  const campos = listCustomFields(db, "deal", { pipelineId });
  const atuais = getCustomValues(db, dealId);
  const valores: Record<string, CustomValue> = {};
  const por = (nomes: string[]) => campos.find((f) => nomes.includes(chaveNome(f.name)));
  const poe = (nomes: string[], v: string | number | null | undefined) => {
    const f = por(nomes);
    if (!f || v == null || v === "" || atuais[f.id] !== undefined) return;
    if (f.field_type === "number") valores[f.id] = Number(v);
    else if (["text", "textarea"].includes(f.field_type)) valores[f.id] = String(v);
  };
  poe(["processo sgd"], o.pedido);
  poe(["qtd turmas", "qtd. turmas", "quantidade de turmas", "turmas"], o.censo?.turmas ?? null);
  for (const [id, v] of Object.entries(valores)) {
    try {
      setCustomValues(db, ctx, "deal", dealId, { [id]: v }, { pipelineId });
    } catch {
      // Valor fora do formato do campo: fica em branco, sem impedir o resto.
    }
  }
}

/** Acrescenta as etiquetas MG e Pública (cria se não existirem), mantendo as que o cartão já tem. */
function vincularEtiquetas(db: DatabaseSync, ctx: DbContext, dealId: string): void {
  const todas = listTags(db, "deal", { includeInactive: true });
  const ids = RADAR_TAGS.map((nome) => todas.find((t) => chaveNome(t.name) === chaveNome(nome))?.id ?? createTag(db, ctx, { entity: "deal", name: nome }));
  const atuais = getEntityTags(db, dealId).map((t) => t.id);
  if (ids.every((id) => atuais.includes(id))) return;
  setEntityTags(db, ctx, "deal", dealId, [...new Set([...atuais, ...ids])]);
}

/**
 * Cartões criados antes da 0.2.164: acrescenta o link da oportunidade à nota
 * "Contato e prazos" que o Radar criou (se o usuário apagou a nota, não recria).
 */
function linkNaNotaContato(db: DatabaseSync, ctx: DbContext, dealId: string, o: RadarOportunidade): void {
  if (!o.link) return;
  const ped = o.pedido ?? String(o.id);
  const nota = listNotes(db, "deal", dealId).find((n) => n.body.startsWith(`Contato e prazos (pedido ${ped}):`));
  if (!nota || nota.body.includes(o.link)) return;
  updateNote(db, ctx, nota.id, { body: `${nota.body.trimEnd()}\nLink da oportunidade: ${o.link}` });
}

/** Notas, campos e etiquetas: uma vez por cartão (cartões antigos recebem na próxima leitura). */
function aplicarExtras(db: DatabaseSync, ctx: DbContext, dealId: string, o: RadarOportunidade): void {
  const card = getCardRow(db, dealId);
  if (!card) return;
  for (const n of radarNotas(o)) addNote(db, ctx, "deal", dealId, n);
  preencherCampos(db, ctx, dealId, card.pipeline_id, o);
  vincularEtiquetas(db, ctx, dealId);
}

function ref(db: DatabaseSync, entity: "deal" | "organization", externalId: string) {
  return one<{ id: string; local_id: string; source_updated_at: string | null }>(
    db,
    "SELECT id, local_id, source_updated_at FROM external_ref WHERE provider = ? AND entity_type = ? AND external_id = ? AND deleted_at IS NULL",
    RADAR_PROVIDER,
    entity,
    externalId,
  );
}

function link(db: DatabaseSync, ctx: DbContext, entity: "deal" | "organization", externalId: string, localId: string, aplicado: string | null): void {
  insertRow(db, ctx, "external_ref", {
    provider: RADAR_PROVIDER,
    entity_type: entity,
    external_id: externalId,
    local_id: localId,
    source_updated_at: aplicado,
    imported_at: new Date().toISOString(),
  });
}

/** Chave da escola: INEP do Censo; senão o e-mail institucional. */
function chaveEscola(o: RadarOportunidade): string | null {
  if (o.censo?.inep) return `inep:${o.censo.inep}`;
  const email = (o.emailEscola ?? "").split(/[;,\s]+/).find(Boolean);
  return email ? `email:${email.toLowerCase()}` : null;
}

/** Organização da escola: a já vinculada, a de mesmo CNPJ ou mesmo nome e cidade; senão cria. */
function organizacaoDaEscola(db: DatabaseSync, ctx: DbContext, o: RadarOportunidade): string | null {
  const chave = chaveEscola(o);
  if (chave) {
    const r = ref(db, "organization", chave);
    if (r && one(db, "SELECT 1 FROM organization WHERE id = ? AND deleted_at IS NULL", r.local_id)) return r.local_id;
  }
  const cnpj = (o.cnpjEscola ?? "").replace(/\D/g, "");
  let id =
    (cnpj.length === 14 ? findOrganizationByCnpj(db, cnpj)?.id : undefined) ??
    one<{ id: string }>(
      db,
      "SELECT id FROM organization WHERE lower(name) = lower(?) AND lower(coalesce(city, '')) = lower(?) AND deleted_at IS NULL ORDER BY created_at LIMIT 1",
      o.escola,
      o.municipio ?? "",
    )?.id;
  if (!id) {
    const end = o.censo?.endereco ?? "";
    const cep = /CEP\s*([\d.-]{8,10})/i.exec(end)?.[1] ?? null;
    const base = { name: o.escola || "Escola", orgType: "cliente" as const, city: o.municipio || null, state: "MG", segment: "Escola estadual (MG)" };
    const extras = {
      cnpj: cnpj.length === 14 ? cnpj : null,
      email: (o.emailEscola ?? "").split(/[;,\s]+/).find(Boolean) ?? null,
      phone: o.censo?.telefone ?? null,
      street: end ? end.replace(/\s*-\s*[^-]*\/MG.*$/i, "").trim() || null : null,
      cep: cep ? cep.replace(/\D/g, "") : null,
      description: o.censo?.inep ? `INEP ${o.censo.inep}` : null,
    };
    try {
      id = createOrganization(db, ctx, { ...base, ...extras });
    } catch {
      // Algum dado fora do formato que o CRM aceita (telefone, CEP...): cadastra o essencial.
      id = createOrganization(db, ctx, { ...base, description: extras.description });
    }
  }
  if (chave && !ref(db, "organization", chave)) link(db, ctx, "organization", chave, id, null);
  return id;
}

function stageDoFunil(db: DatabaseSync, pipelineId: string, stageId: string | null | undefined): string | null {
  if (!stageId) return null;
  return listStages(db, pipelineId).some((s) => s.id === stageId) ? stageId : null;
}

/** Leva o cartão ao estado novo: etapa (se configurada) e, com a proposta enviada ou o resultado
 * no portal, Pendente (o usuário avalia e define ganho/perdido). Não mexe em cartão já fechado à mão. */
function aplicarEstado(db: DatabaseSync, ctx: DbContext, cfg: RadarSyncConfig, dealId: string, o: RadarOportunidade, e: RadarEstado): void {
  const card = getCardRow(db, dealId);
  if (!card || (card.status !== "open" && card.status !== "pending")) return;
  // Etapas do funil em que o cartão está (o padrão ou o de uma regra); movido para outro funil, não move.
  const d = destinoDoFunil(cfg, card.pipeline_id);
  const alvo = !d ? null : e === "enviada" ? stageDoFunil(db, d.pipelineId, d.stageEnviada) : e === "ganha" ? stageDoFunil(db, d.pipelineId, d.stageGanha) : null;
  if (alvo && card.stage_id !== alvo) moveCard(db, ctx, dealId, { stageId: alvo });
  if (PENDENTE[e] && card.status !== "pending") setCardStatus(db, ctx, dealId, { status: "pending" });
}

/** Estados do portal que deixam o cartão Pendente: proposta enviada e resultado. */
const PENDENTE: Record<RadarEstado, boolean> = { entrada: false, enviada: true, ganha: true, perdida: true, cancelada: true };

const ITEM_KIND: Record<RadarEstado, RadarSyncItem["kind"] | null> = { entrada: null, enviada: "sent", ganha: "won", perdida: "lost", cancelada: "canceled" };


/** Cartão do Radar (não excluído) de outro orçamento com o mesmo nº de pedido. */
export function radarCartaoDoPedido(db: DatabaseSync, pedido: string | null | undefined, exceto?: string): string | null {
  const p = (pedido ?? "").trim();
  if (p.length < 4) return null;
  return (
    one<{ id: string }>(
      db,
      `SELECT d.id FROM external_ref x JOIN deal d ON d.id = x.local_id AND d.deleted_at IS NULL
       WHERE x.provider = ? AND x.entity_type = 'deal' AND x.deleted_at IS NULL AND d.title LIKE ? AND d.id <> ?
       ORDER BY d.created_at LIMIT 1`,
      RADAR_PROVIDER,
      `% — Pedido ${p}`,
      exceto ?? "",
    )?.id ?? null
  );
}

/** Cartões que não vieram do Radar com nome parecido com a escola (ou com o nº do pedido no título). */
export function radarCartoesParecidos(db: DatabaseSync, o: Pick<RadarOportunidade, "escola" | "pedido">): RadarParecido["cartoes"] {
  const rows = many<{ id: string; title: string; funil: string; etapa: string; status: string }>(
    db,
    `SELECT d.id, d.title, p.name AS funil, s.name AS etapa, d.status FROM deal d
     JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
     WHERE d.deleted_at IS NULL AND d.kind = 'deal'
       AND d.id NOT IN (SELECT local_id FROM external_ref WHERE provider = ? AND entity_type = 'deal' AND deleted_at IS NULL)`,
    RADAR_PROVIDER,
  );
  const pedido = (o.pedido ?? "").trim();
  return rows
    .map((r) => ({ ...r, score: pedido.length >= 6 && r.title.includes(pedido) ? 1 : o.escola ? nameSimilarity(o.escola, r.title) : 0 }))
    .filter((r) => r.score === 1 || isSimilar(r.score))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((r) => ({ id: r.id, titulo: r.title, funil: r.funil, etapa: r.etapa, status: r.status, score: Math.round(r.score * 100) }));
}

/**
 * Uma vez por cartão: o que o Radar fechou como ganho/perdido antes da 0.2.160
 * volta para Pendente (o desfecho final é do usuário). Reconhece pelo registro de
 * alterações: a mudança de status foi gravada no mesmo instante que a atualização
 * do vínculo do Radar; perdido também pelo motivo que o Radar escrevia.
 * Cartão fechado à mão fica como está.
 */
export function radarConverterFechados(db: DatabaseSync, ctx: DbContext): number {
  const refs = many<{ id: string; local_id: string; source_updated_at: string | null; status: string; loss_note: string | null }>(
    db,
    `SELECT x.id, x.local_id, x.source_updated_at, d.status, d.loss_note FROM external_ref x
     JOIN deal d ON d.id = x.local_id AND d.deleted_at IS NULL
     WHERE x.provider = ? AND x.entity_type = 'deal' AND x.deleted_at IS NULL`,
    RADAR_PROVIDER,
  );
  let n = 0;
  for (const r of refs) {
    let m: RadarAplicado;
    try {
      m = JSON.parse(r.source_updated_at ?? "") as RadarAplicado;
    } catch {
      continue;
    }
    if (m.p) continue;
    withTransaction(db, () => {
      if (RESULTADO[m.e] && (r.status === "won" || r.status === "lost")) {
        const nota = r.loss_note ?? "";
        let peloRadar = r.status === "lost" && (nota.startsWith("Recusada no portal") || nota.startsWith("Cancelado no portal"));
        if (!peloRadar) {
          const st = many<{ at: string; changes: string }>(db, "SELECT at, changes FROM change_log WHERE table_name = 'deal' AND row_id = ? ORDER BY at DESC", r.local_id).find(
            (c) => /"status"\s*:/.test(c.changes),
          );
          if (st) {
            const t = new Date(st.at).getTime();
            peloRadar = many<{ at: string }>(db, "SELECT at FROM change_log WHERE table_name = 'external_ref' AND row_id = ?", r.id).some(
              (c) => Math.abs(new Date(c.at).getTime() - t) < 5000,
            );
          }
        }
        if (peloRadar) {
          setCardStatus(db, ctx, r.local_id, { status: "pending" });
          n++;
        }
      }
      updateRow(db, ctx, "external_ref", r.id, { source_updated_at: JSON.stringify({ ...m, p: 1 }) });
    });
  }
  return n;
}

/** Cria ou atualiza os cartões. Repetir a mesma lista não muda nada. */
export function syncRadar(db: DatabaseSync, ctx: DbContext, cfg: RadarSyncConfig, lista: RadarOportunidade[]): RadarSyncResult {
  const out: RadarSyncResult = { created: 0, updated: 0, skipped: 0, items: [], errors: [], parecidos: [], convertidos: 0, fora: {}, recebidos: lista.length, comCartao: 0 };
  const fora = (m: RadarMotivo) => {
    out.skipped++;
    out.fora[m] = (out.fora[m] ?? 0) + 1;
  };
  if (!one(db, "SELECT 1 FROM pipeline WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL", cfg.pipelineId))
    throw new Error("O funil escolhido para o Radar não existe mais ou está arquivado. Escolha outro em Configurações → Integrações → Radar.");
  const funilAtivo = (id: string) => !!one(db, "SELECT 1 FROM pipeline WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL", id);
  out.convertidos = radarConverterFechados(db, ctx);
  for (const o of lista) {
    try {
      withTransaction(db, () => {
        const extId = String(o.id);
        let r = ref(db, "deal", extId);
        const e = radarEstado(o);
        if (!r && radarElegivel(o, cfg)) {
          // Cartão de nome parecido que não veio do Radar → pergunta antes (qualquer ponto de partida).
          const dec = cfg.decisoes?.[extId];
          if (dec === "ignorar") {
            fora("ignorado");
            return;
          }
          if (dec?.startsWith("usar:")) {
            const alvo = dec.slice(5);
            if (one(db, "SELECT 1 FROM deal WHERE id = ? AND deleted_at IS NULL", alvo)) {
              link(db, ctx, "deal", extId, alvo, JSON.stringify({ e: "entrada", p: 1, d: 1 } satisfies RadarAplicado));
              r = ref(db, "deal", extId);
            }
          } else if (!dec) {
            const cartoes = radarCartoesParecidos(db, o);
            if (cartoes.length) {
              out.parecidos.push({ id: o.id, pedido: o.pedido, escola: o.escola, municipio: o.municipio, cartoes });
              fora("parecido");
              return;
            }
          }
        }
        if (!r) {
          const motivo = radarMotivoFora(o, cfg);
          if (motivo) {
            fora(motivo);
            return;
          }
          // Outro orçamento do mesmo pedido (o portal pode ter mais de um): segue no cartão que já existe.
          const irmao = radarCartaoDoPedido(db, o.pedido);
          if (irmao) {
            link(db, ctx, "deal", extId, irmao, JSON.stringify({ e: "entrada", p: 1, d: 1, x: EXTRAS_VERSAO, l: 1, q: 1, h: 1, s: 1 } satisfies RadarAplicado));
            addNote(db, ctx, "deal", irmao, `Outro orçamento do mesmo pedido (${o.pedido}) no portal: nº ${o.id}${o.link ? `\n${o.link}` : ""}`);
            r = ref(db, "deal", extId);
          }
        }
        if (!r) {
          const orgId = organizacaoDaEscola(db, ctx, o);
          const dest = radarDestino(o, cfg, funilAtivo);
          const stageId = stageDoFunil(db, dest.pipelineId, e === "entrada" ? dest.stageEntrada : (dest.stageEnviada ?? dest.stageEntrada)) ?? undefined;
          const dealId = createCard(db, ctx, {
            pipelineId: dest.pipelineId,
            stageId,
            title: radarTitulo(o),
            description: radarDescricao(o),
            valueCents: valorCartao(o),
            expectedCloseAt: o.entrega ?? null,
            organizationId: orgId,
            origin: RADAR_ORIGIN,
          });
          // Criado agora: já passou pela pergunta de parecidos (ou não havia).
          const aplicado: RadarAplicado = { e: "entrada", v: o.meuValor ?? null, p: 1, d: 1, l: 1, q: 1, h: 1, s: 1 };
          if (e === "entrada" && o.prazoEnvio && new Date(o.prazoEnvio).getTime() > Date.now())
            aplicado.a = createActivity(db, ctx, {
              title: `Enviar proposta no portal — pedido ${o.pedido ?? o.id}`,
              description: `Prazo de envio da proposta no portal Caixa Escolar.${o.link ? `
${o.link}` : ""}`,
              dueAt: o.prazoEnvio,
              reminderMin: 24 * 60,
              dealId,
            });
          aplicarExtras(db, ctx, dealId, o);
          aplicado.x = EXTRAS_VERSAO;
          // Histórico de status: chegou já com status no portal → a mudança com a data do portal.
          addNote(db, ctx, "deal", dealId, radarNotaHistorico(o, e, true));
          if (e !== "entrada") aplicarEstado(db, ctx, cfg, dealId, o, e);
          aplicado.e = e;
          const nota = radarNotaResultado(o, e);
          if (nota) {
            addNote(db, ctx, "deal", dealId, nota);
            aplicado.m = temMapa(o);
          }
          link(db, ctx, "deal", extId, dealId, JSON.stringify(aplicado));
          out.created++;
          out.items.push({ kind: "created", dealId, title: radarTitulo(o) });
          return;
        }
        // Já tem cartão: só avança.
        if (!one(db, "SELECT 1 FROM deal WHERE id = ? AND deleted_at IS NULL", r.local_id)) {
          fora("excluido"); // excluído no CRM: não volta
          return;
        }
        out.comCartao++;
        let antes: RadarAplicado;
        try {
          antes = JSON.parse(r.source_updated_at ?? "") as RadarAplicado;
        } catch {
          antes = { e: "entrada" };
        }
        const depois: RadarAplicado = { ...antes };
        let mudou = false;
        if ((antes.x ?? 0) < EXTRAS_VERSAO) {
          aplicarExtras(db, ctx, r.local_id, o);
          depois.x = EXTRAS_VERSAO;
          depois.l = 1;
          mudou = true;
        } else if (!antes.l) {
          linkNaNotaContato(db, ctx, r.local_id, o);
          depois.l = 1;
          mudou = true;
        }
        if (!antes.q) {
          // 0.2.164: proposta enviada também fica Pendente (cartões que já estavam em "enviada" e abertos).
          if (antes.e === "enviada" && getCardRow(db, r.local_id)?.status === "open") setCardStatus(db, ctx, r.local_id, { status: "pending" });
          depois.q = 1;
          mudou = true;
        }
        if (!antes.h) {
          // 0.2.168: cartões anteriores recebem uma vez o histórico de status que o Radar tem.
          addNote(db, ctx, "deal", r.local_id, radarNotaHistorico(o, RANK[e] > RANK[antes.e] ? antes.e : e));
          depois.h = 1;
          mudou = true;
        }
        let notaFeita = false;
        if (RANK[e] > RANK[antes.e]) {
          addNote(db, ctx, "deal", r.local_id, radarNotaStatus(o, antes.e, e, o.statusPortalEm ?? new Date().toISOString()));
          aplicarEstado(db, ctx, cfg, r.local_id, o, e);
          // Saiu o resultado (aprovada, recusada ou cancelada): nota nova com o resumo da apuração.
          const notaRes = RESULTADO[e] ? radarNotaResultado(o, e) : null;
          if (notaRes) {
            addNote(db, ctx, "deal", r.local_id, notaRes);
            if (temMapa(o)) depois.m = true;
            notaFeita = true;
          }
          if (antes.a && one(db, "SELECT 1 FROM activity WHERE id = ? AND done = 0 AND deleted_at IS NULL", antes.a))
            updateActivity(db, ctx, antes.a, { done: true });
          depois.e = e;
          mudou = true;
          const k = ITEM_KIND[e];
          if (k) out.items.push({ kind: k, dealId: r.local_id, title: radarTitulo(o) });
        }
        if (o.meuValor != null && o.meuValor > 0 && antes.v !== o.meuValor) {
          updateCard(db, ctx, r.local_id, { valueCents: toCents(o.meuValor) });
          depois.v = o.meuValor;
          mudou = true;
        }
        // Mapa lido depois do resultado (ou numa leitura seguinte): nota com o resumo, uma vez.
        const nota = !notaFeita && !antes.m && temMapa(o) ? radarNotaResultado(o, e) : null;
        if (nota) {
          addNote(db, ctx, "deal", r.local_id, nota);
          depois.m = true;
          mudou = true;
        }
        if (mudou) {
          updateRow(db, ctx, "external_ref", r.id, { source_updated_at: JSON.stringify(depois), imported_at: new Date().toISOString() });
          out.updated++;
        }
      });
    } catch (err) {
      out.errors.push({ id: o.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}

/** Cartão do Radar que pode ser duplicado de um cartão feito à mão. */
export interface RadarDuplicado {
  dealId: string;
  titulo: string;
  funil: string;
  etapa: string;
  status: string;
  /** 0.2.168: o outro cartão também veio do Radar, com o mesmo nº de pedido. */
  mesmoPedido?: boolean;
  cartoes: RadarParecido["cartoes"];
}

/** Cartões criados pelo Radar com cartão parecido feito à mão (ainda sem decisão do usuário). */
export function radarDuplicados(db: DatabaseSync): RadarDuplicado[] {
  const rows = many<{ local_id: string; source_updated_at: string | null; title: string; funil: string; etapa: string; status: string; created_at: string }>(
    db,
    `SELECT x.local_id, x.source_updated_at, d.title, p.name AS funil, s.name AS etapa, d.status, d.created_at FROM external_ref x
     JOIN deal d ON d.id = x.local_id AND d.deleted_at IS NULL
     JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
     WHERE x.provider = ? AND x.entity_type = 'deal' AND x.deleted_at IS NULL ORDER BY d.title`,
    RADAR_PROVIDER,
  );
  const out: RadarDuplicado[] = [];
  const vistos = new Set<string>();
  for (const r of rows) {
    // Um cartão pode ter mais de um vínculo (orçamentos do mesmo pedido): confere uma vez.
    if (vistos.has(r.local_id)) continue;
    vistos.add(r.local_id);
    let ap: RadarAplicado = { e: "entrada" };
    try {
      ap = JSON.parse(r.source_updated_at ?? "{}") as RadarAplicado;
    } catch {
      /* marcador antigo: confere */
    }
    const m = /^(.*?) — Pedido (\S+)$/.exec(r.title);
    // 0.2.168: outro cartão do Radar, criado antes, com o mesmo pedido (outro orçamento do mesmo pedido).
    if (!ap.s && m) {
      const irmao = radarCartaoDoPedido(db, m[2], r.local_id);
      const alvo = irmao
        ? one<{ id: string; title: string; funil: string; etapa: string; status: string; created_at: string }>(
            db,
            "SELECT d.id, d.title, p.name AS funil, s.name AS etapa, d.status, d.created_at FROM deal d JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id WHERE d.id = ?",
            irmao,
          )
        : undefined;
      if (alvo && alvo.created_at <= r.created_at) {
        out.push({ dealId: r.local_id, titulo: r.title, funil: r.funil, etapa: r.etapa, status: r.status, mesmoPedido: true, cartoes: [{ id: alvo.id, titulo: alvo.title, funil: alvo.funil, etapa: alvo.etapa, status: alvo.status, score: 100 }] });
        continue;
      }
    }
    if (ap.d) continue;
    const cartoes = radarCartoesParecidos(db, { escola: m ? m[1]! : r.title, pedido: m ? m[2]! : null });
    if (cartoes.length) out.push({ dealId: r.local_id, titulo: r.title, funil: r.funil, etapa: r.etapa, status: r.status, cartoes });
  }
  return out;
}

/**
 * Decisão sobre um possível duplicado: "juntar" no cartão feito à mão (o Radar
 * passa a acompanhar esse cartão; notas, tarefas, etiquetas e campos vazios vêm
 * do cartão do Radar, que sai) ou "diferentes" (não pergunta mais).
 */
export function radarResolverDuplicado(db: DatabaseSync, ctx: DbContext, dealId: string, acao: { juntarEm: string } | "diferentes"): void {
  withTransaction(db, () => {
    let alvo = dealId;
    if (acao !== "diferentes") {
      mergeRecords(db, ctx, { entity: "deal", keepId: acao.juntarEm, removeId: dealId, ...defaultChoices(db, "deal", acao.juntarEm, dealId) });
      alvo = acao.juntarEm;
    }
    for (const x of many<{ id: string; source_updated_at: string | null }>(
      db,
      "SELECT id, source_updated_at FROM external_ref WHERE provider = ? AND entity_type = 'deal' AND local_id = ? AND deleted_at IS NULL",
      RADAR_PROVIDER,
      alvo,
    )) {
      let m: RadarAplicado;
      try {
        m = JSON.parse(x.source_updated_at ?? "") as RadarAplicado;
      } catch {
        m = { e: "entrada" };
      }
      updateRow(db, ctx, "external_ref", x.id, { source_updated_at: JSON.stringify({ ...m, d: 1, s: 1 }) });
    }
  });
}

/** Quantos cartões vieram do Radar (para a tela de configurações). */
export function radarResumo(db: DatabaseSync): { cartoes: number; abertos: number } {
  const r = one<{ n: number; abertos: number }>(
    db,
    `SELECT COUNT(*) AS n, SUM(CASE WHEN d.status IN ('open', 'pending') THEN 1 ELSE 0 END) AS abertos
     FROM external_ref x JOIN deal d ON d.id = x.local_id AND d.deleted_at IS NULL
     WHERE x.provider = ? AND x.entity_type = 'deal' AND x.deleted_at IS NULL`,
    RADAR_PROVIDER,
  );
  return { cartoes: r?.n ?? 0, abertos: r?.abertos ?? 0 };
}
