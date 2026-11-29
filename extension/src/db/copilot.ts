// Consultas do Copiloto de IA (Fase 11). A IA nunca recebe o banco nem faz
// contas: escolhe uma destas consultas e recebe o resultado já calculado,
// com valores formatados e dias contados aqui. Tudo respeita a permissão do
// usuário (mesmas regras do quadro e das tarefas). Nomes de funil e de
// responsável são resolvidos aqui; sem correspondência, a resposta traz as
// opções existentes em vez de adivinhar.
import { cardFinance, financeAlerts, financeReport, type FinanceBasis, type FinanceTotals } from "./finance";
import { noteText } from "./notes";
import { OUTCOME_TEXT, PIPELINE_TYPE_BY_KIND } from "../lib/cardTypes";
import type { DealStatus } from "./deals";
import type { DealKind } from "./pipelines";
import { formatCents, formatDateTime } from "../lib/format";
import { normalizeText } from "../lib/search";
import { isSimilar, nameSimilarity } from "../lib/similarity";
import { isOverdue, overdueFrom } from "../lib/taskTiming";
import { activityScope, OVERDUE, overdueParams } from "./activities";
import { cardScope } from "./deals";
import { buildReport } from "./reports";
import { formatCustomRaw } from "./cardHistory";
import { many, type DatabaseSync, type SqlValue } from "./sql";
import { ROLE_LABEL, type Viewer } from "./users";

const DAY = 86_400_000;
const MAX_ROWS = 30;
const KIND = { deal: "negócio", ticket: "ticket", project: "etapa de projeto" } as const;
/** Situação com o termo do tipo: ganho/perdido, resolvido/não resolvido, concluído/não concluído. */
const statusText = (kind: DealKind, status: "open" | "pending" | "won" | "lost") => (status === "open" ? "aberto" : OUTCOME_TEXT[PIPELINE_TYPE_BY_KIND[kind]][status].toLowerCase());

const days = (iso: string | null, now: Date) => (iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY)) : null);
const date = (iso: string | null) => (iso ? formatDateTime(iso) : null);
const cut = (s: string | null, n = 400) => (s && s.length > n ? `${s.slice(0, n)}…` : s);
const like = (s: string) => `%${s.trim().replace(/[%_]/g, "")}%`;

export type Resolved = { ids: string[] } | { erro: string; opcoes: string[] };

/** Nome (ou parte) de funil → ids. */
export function resolvePipeline(db: DatabaseSync, name: string | undefined): Resolved | null {
  if (!name?.trim()) return null;
  const all = many<{ id: string; name: string }>(db, "SELECT id, name FROM pipeline WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY name");
  const hit = all.filter((p) => p.name.toLowerCase().includes(name.trim().toLowerCase()));
  return hit.length ? { ids: hit.map((p) => p.id) } : { erro: `Nenhum funil com o nome "${name}".`, opcoes: all.map((p) => p.name) };
}

/** Nome (ou parte) de usuário ou equipe → ids de usuários. */
export function resolveOwner(db: DatabaseSync, name: string | undefined): Resolved | null {
  if (!name?.trim()) return null;
  const q = name.trim().toLowerCase();
  const users = many<{ id: string; name: string }>(db, "SELECT id, name FROM app_user WHERE deleted_at IS NULL AND active = 1 ORDER BY name");
  const hit = users.filter((u) => u.name.toLowerCase().includes(q));
  if (hit.length) return { ids: hit.map((u) => u.id) };
  const teams = many<{ id: string; name: string }>(db, "SELECT id, name FROM team WHERE deleted_at IS NULL AND active = 1");
  const team = teams.find((t) => t.name.toLowerCase().includes(q));
  if (team) {
    const ids = many<{ user_id: string }>(db, "SELECT user_id FROM team_member WHERE team_id = ? AND deleted_at IS NULL", team.id).map((r) => r.user_id);
    return { ids: ids.length ? ids : ["-"] };
  }
  return { erro: `Nenhum usuário ou equipe com o nome "${name}".`, opcoes: [...users.map((u) => u.name), ...teams.map((t) => `Equipe ${t.name}`)] };
}

const isErr = (r: Resolved | null): r is { erro: string; opcoes: string[] } => !!r && "erro" in r;

export interface CardSearch {
  texto?: string;
  status?: "open" | "pending" | "won" | "lost" | "all";
  funil?: string;
  responsavel?: string;
  limite?: number;
}

/** Cartões com etapa, valor, contato, responsável, dias na etapa e próxima tarefa. */
export function searchCardsForCopilot(db: DatabaseSync, viewer: Viewer | null, f: CardSearch, now = new Date()) {
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const where = ["d.deleted_at IS NULL"];
  const params: SqlValue[] = [];
  // Texto: filtrado abaixo (sem acento e tolerante a erro de digitação/ditado).
  const status = f.status ?? "open";
  if (status !== "all") {
    where.push("d.status = ?");
    params.push(status);
  }
  if (pipe) {
    where.push(`d.pipeline_id IN (${pipe.ids.map(() => "?").join(", ")})`);
    params.push(...pipe.ids);
  }
  if (owner) {
    where.push(`d.owner_id IN (${owner.ids.map(() => "?").join(", ")})`);
    params.push(...owner.ids);
  }
  const scope = cardScope(db, viewer);
  const all = many<{
    id: string; title: string; kind: DealKind; status: DealStatus; value_cents: number; pipeline: string; stage: string;
    probability: number | null; person: string | null; organization: string | null; owner: string | null; stage_entered_at: string;
    closed_at: string | null; next_task: string | null; next_due: string | null; overdue: number;
  }>(
    db,
    `SELECT d.id, d.title, d.kind, d.status, d.value_cents, p.name AS pipeline, s.name AS stage, s.probability,
       pe.name AS person, o.name AS organization, u.name AS owner, d.stage_entered_at, d.closed_at,
       (SELECT a.title FROM activity a WHERE a.deal_id = d.id AND a.deleted_at IS NULL AND a.done = 0 ORDER BY COALESCE(a.end_at, a.due_at) LIMIT 1) AS next_task,
       (SELECT COALESCE(a.end_at, a.due_at) FROM activity a WHERE a.deal_id = d.id AND a.deleted_at IS NULL AND a.done = 0 ORDER BY COALESCE(a.end_at, a.due_at) LIMIT 1) AS next_due,
       (SELECT COUNT(*) FROM activity a WHERE a.deal_id = d.id AND a.deleted_at IS NULL AND ${OVERDUE}) AS overdue
     FROM deal d JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
     LEFT JOIN person pe ON pe.id = d.person_id LEFT JOIN organization o ON o.id = d.organization_id
     LEFT JOIN app_user u ON u.id = d.owner_id
     WHERE ${where.join(" AND ")}${scope.sql}
     ORDER BY d.status IN ('open', 'pending') DESC, d.value_cents DESC, d.updated_at DESC`,
    ...overdueParams(now),
    ...params,
    ...scope.params,
  );
  // Contém o texto (título, contato ou organização) ou título parecido (> 70%):
  // "Concerto gaveta" acha "Conserto Gaveta Miguel". Os exatos vêm primeiro.
  const q = f.texto?.trim() ? normalizeText(f.texto) : "";
  const contains = (r: (typeof all)[number]) => [r.title, r.person, r.organization].some((v) => v && normalizeText(v).includes(q));
  const exact = q ? all.filter(contains) : all;
  const similar = q ? all.filter((r) => !contains(r) && isSimilar(nameSimilarity(f.texto!, r.title))) : [];
  const rows = [...exact, ...similar];
  const fuzzy = new Set(similar.map((r) => r.id));
  const limit = Math.min(Math.max(1, f.limite ?? 20), MAX_ROWS);
  return {
    total: rows.length,
    valorTotal: formatCents(rows.reduce((a, r) => a + r.value_cents, 0)),
    mostrando: Math.min(limit, rows.length),
    cartoes: rows.slice(0, limit).map((r) => ({
      id: r.id,
      titulo: r.title,
      tipo: KIND[r.kind],
      status: statusText(r.kind, r.status),
      funil: r.pipeline,
      etapa: r.stage,
      probabilidade: r.probability == null ? null : `${r.probability}%`,
      valor: formatCents(r.value_cents),
      contato: r.person,
      organizacao: r.organization,
      responsavel: r.owner ?? "Sem responsável",
      diasNaEtapa: r.status === "open" ? days(r.stage_entered_at, now) : null,
      fechadoEm: date(r.closed_at),
      proximaTarefa: r.next_task ? `${r.next_task} (${date(r.next_due)})` : null,
      tarefasAtrasadas: r.overdue,
      ...(fuzzy.has(r.id) ? { nomeParecido: true } : {}),
    })),
  };
}

/** Tudo de um cartão: dados, itens, tarefas, últimas notas e etapas percorridas. */
export function cardDigest(db: DatabaseSync, viewer: Viewer | null, id: string, now = new Date()) {
  const scope = cardScope(db, viewer);
  const ok = many(db, `SELECT 1 FROM deal d WHERE d.id = ? AND d.deleted_at IS NULL${scope.sql}`, id, ...scope.params).length > 0;
  if (!ok) return { erro: "Cartão não encontrado ou sem permissão de acesso. Use buscar_cartoes para achar o id certo." };
  const base = many<{
    title: string; kind: DealKind; status: DealStatus; value_cents: number; description: string | null; pipeline: string; stage: string;
    probability: number | null; person: string | null; person_phone: string | null; person_email: string | null; organization: string | null;
    owner: string | null; created_at: string; stage_entered_at: string; closed_at: string | null; expected_close_at: string | null;
    sla_at: string | null; due_at: string | null; origin: string | null; loss_reason: string | null; loss_note: string | null;
  }>(
    db,
    `SELECT d.title, d.kind, d.status, d.value_cents, d.description, p.name AS pipeline, s.name AS stage, s.probability,
       pe.name AS person, pe.phone AS person_phone, pe.email AS person_email, o.name AS organization, u.name AS owner,
       d.created_at, d.stage_entered_at, d.closed_at, d.expected_close_at, d.sla_at, d.due_at, d.origin, lr.name AS loss_reason, d.loss_note
     FROM deal d JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
     LEFT JOIN person pe ON pe.id = d.person_id LEFT JOIN organization o ON o.id = d.organization_id
     LEFT JOIN app_user u ON u.id = d.owner_id LEFT JOIN loss_reason lr ON lr.id = d.loss_reason_id
     WHERE d.id = ?`,
    id,
  )[0]!;
  const tasks = many<{ title: string; due_at: string; end_at: string | null; done: number; type: string; owner: string | null }>(
    db,
    `SELECT a.title, a.due_at, a.end_at, a.done, t.name AS type, u.name AS owner FROM activity a JOIN activity_type t ON t.id = a.type_id
     LEFT JOIN app_user u ON u.id = a.owner_id WHERE a.deal_id = ? AND a.deleted_at IS NULL ORDER BY a.done, a.due_at DESC LIMIT 20`,
    id,
  );
  const notes = many<{ body: string; created_at: string; author: string | null }>(
    db,
    `SELECT n.body, n.created_at, u.name AS author FROM note n LEFT JOIN app_user u ON u.id = n.created_by
     WHERE n.entity_type = 'deal' AND n.entity_id = ? AND n.deleted_at IS NULL ORDER BY n.created_at DESC LIMIT 10`,
    id,
  ).map((n) => ({ ...n, body: noteText(n.body) }));
  const items = many<{ description: string; quantity: number; total_cents: number; recurrence: string }>(
    db,
    "SELECT description, quantity, total_cents, recurrence FROM deal_item WHERE deal_id = ? AND deleted_at IS NULL ORDER BY position",
    id,
  );
  const history = many<{ stage: string; entered_at: string; left_at: string | null }>(
    db,
    `SELECT s.name AS stage, h.entered_at, h.left_at FROM deal_stage_history h JOIN stage s ON s.id = h.stage_id
     WHERE h.deal_id = ? AND h.deleted_at IS NULL ORDER BY h.entered_at`,
    id,
  );
  const attachments = many<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM document_link l JOIN document d ON d.id = l.document_id AND d.deleted_at IS NULL AND d.purged_at IS NULL
     WHERE l.entity_type = 'deal' AND l.entity_id = ? AND l.deleted_at IS NULL`,
    id,
  )[0]!.n;
  const chatwoot = many<{ conversation_id: number; link: string; created_at: string; canceled_at: string | null }>(
    db,
    "SELECT conversation_id, link, created_at, canceled_at FROM chatwoot_ticket WHERE card_id = ? AND deleted_at IS NULL ORDER BY created_at DESC",
    id,
  ).map((t) => ({ conversa: t.conversation_id, link: t.link, abertoEm: date(t.created_at), ...(t.canceled_at ? { canceladoEm: date(t.canceled_at) } : {}) }));
  return {
    id,
    titulo: base.title,
    ticketsChatwoot: chatwoot,
    tipo: KIND[base.kind],
    status: statusText(base.kind, base.status),
    funil: base.pipeline,
    etapa: base.stage,
    probabilidade: base.probability == null ? null : `${base.probability}%`,
    valor: formatCents(base.value_cents),
    descricao: cut(base.description),
    contato: base.person ? { nome: base.person, telefone: base.person_phone, email: base.person_email } : null,
    organizacao: base.organization,
    responsavel: base.owner ?? "Sem responsável",
    origem: base.origin,
    criadoEm: date(base.created_at),
    diasDesdeCriacao: days(base.created_at, now),
    diasNaEtapaAtual: base.status === "open" ? days(base.stage_entered_at, now) : null,
    previsaoFechamento: date(base.expected_close_at),
    sla: date(base.sla_at),
    prazo: date(base.due_at),
    fechadoEm: date(base.closed_at),
    motivoPerda: base.status === "lost" ? (base.loss_reason ?? "não informado") : null,
    observacaoPerda: base.loss_note,
    itens: items.map((i) => ({ descricao: i.description, quantidade: i.quantity, total: formatCents(i.total_cents), recorrencia: i.recurrence })),
    tarefasPendentes: tasks
      .filter((t) => !t.done)
      .map((t) => ({ titulo: t.title, tipo: t.type, inicio: date(t.due_at), finalizacao: date(t.end_at), atrasada: isOverdue(t, now), responsavel: t.owner })),
    tarefasConcluidasRecentes: tasks.filter((t) => t.done).slice(0, 5).map((t) => ({ titulo: t.title, tipo: t.type, quando: date(t.due_at) })),
    ultimasNotas: notes.map((n) => ({ em: date(n.created_at), autor: n.author, texto: cut(n.body, 600) })),
    etapasPercorridas: history.map((h) => ({ etapa: h.stage, entrou: date(h.entered_at), dias: days(h.entered_at, h.left_at ? new Date(h.left_at) : now) })),
    anexos: attachments,
  };
}

/** Abertos sem movimento: nem mudança de etapa, nem tarefa concluída, nem nota há X dias. */
export function staleDeals(db: DatabaseSync, viewer: Viewer | null, f: { dias?: number; funil?: string; responsavel?: string }, now = new Date()) {
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const where = ["d.deleted_at IS NULL", "d.status IN ('open', 'pending')"];
  const params: SqlValue[] = [];
  if (pipe) {
    where.push(`d.pipeline_id IN (${pipe.ids.map(() => "?").join(", ")})`);
    params.push(...pipe.ids);
  }
  if (owner) {
    where.push(`d.owner_id IN (${owner.ids.map(() => "?").join(", ")})`);
    params.push(...owner.ids);
  }
  const scope = cardScope(db, viewer);
  const rows = many<{ id: string; title: string; value_cents: number; pipeline: string; stage: string; stale_days: number | null; owner: string | null; last: string; pending: number }>(
    db,
    `SELECT d.id, d.title, d.value_cents, p.name AS pipeline, s.name AS stage, s.stale_days, u.name AS owner,
       MAX(d.stage_entered_at,
           COALESCE((SELECT MAX(a.done_at) FROM activity a WHERE a.deal_id = d.id AND a.deleted_at IS NULL AND a.done = 1), ''),
           COALESCE((SELECT MAX(n.created_at) FROM note n WHERE n.entity_type = 'deal' AND n.entity_id = d.id AND n.deleted_at IS NULL), '')) AS last,
       (SELECT COUNT(*) FROM activity a WHERE a.deal_id = d.id AND a.deleted_at IS NULL AND a.done = 0) AS pending
     FROM deal d JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id LEFT JOIN app_user u ON u.id = d.owner_id
     WHERE ${where.join(" AND ")}${scope.sql}`,
    ...params,
    ...scope.params,
  );
  const list = rows
    .map((r) => ({ r, idle: days(r.last, now)!, limit: f.dias ?? r.stale_days ?? 14 }))
    .filter((x) => x.idle >= x.limit)
    .sort((a, b) => b.idle - a.idle);
  return {
    criterio: f.dias ? `sem movimento há ${f.dias} dias ou mais` : "sem movimento além do limite da etapa (ou 14 dias quando a etapa não tem limite)",
    total: list.length,
    valorParado: formatCents(list.reduce((a, x) => a + x.r.value_cents, 0)),
    cartoes: list.slice(0, MAX_ROWS).map(({ r, idle }) => ({
      id: r.id,
      titulo: r.title,
      funil: r.pipeline,
      etapa: r.stage,
      valor: formatCents(r.value_cents),
      responsavel: r.owner ?? "Sem responsável",
      diasSemMovimento: idle,
      ultimoMovimento: date(r.last),
      temTarefaPendente: r.pending > 0,
    })),
  };
}

export type TaskSituation = "atrasadas" | "hoje" | "proximos_7_dias" | "pendentes";

export function tasksForCopilot(db: DatabaseSync, viewer: Viewer | null, f: { situacao?: TaskSituation; responsavel?: string }, now = new Date()) {
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const where = ["a.deleted_at IS NULL", "a.done = 0"];
  const params: SqlValue[] = [];
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const situacao = f.situacao ?? "pendentes";
  if (situacao === "atrasadas") {
    // Atrasada = finalização vencida; sem finalização, início antes de hoje.
    where.push(OVERDUE);
    params.push(...overdueParams(now));
  } else if (situacao === "hoje") {
    where.push("((a.due_at >= ? AND a.due_at < ?) OR (a.end_at >= ? AND a.end_at < ?))");
    const s = start.toISOString(), e = new Date(start.getTime() + DAY).toISOString();
    params.push(s, e, s, e);
  } else if (situacao === "proximos_7_dias") {
    where.push("((a.due_at >= ? AND a.due_at < ?) OR (a.end_at >= ? AND a.end_at < ?))");
    const s = now.toISOString(), e = new Date(start.getTime() + 8 * DAY).toISOString();
    params.push(s, e, s, e);
  }
  if (owner) {
    where.push(`a.owner_id IN (${owner.ids.map(() => "?").join(", ")})`);
    params.push(...owner.ids);
  }
  const scope = activityScope(db, viewer);
  if (scope.sql) {
    where.push(scope.sql);
    params.push(...scope.params);
  }
  const rows = many<{ title: string; due_at: string; end_at: string | null; type: string; owner: string | null; deal_id: string | null; deal: string | null; person: string | null }>(
    db,
    `SELECT a.title, a.due_at, a.end_at, t.name AS type, u.name AS owner, d.id AS deal_id, d.title AS deal, pe.name AS person
     FROM activity a JOIN activity_type t ON t.id = a.type_id LEFT JOIN app_user u ON u.id = a.owner_id
     LEFT JOIN deal d ON d.id = a.deal_id AND d.deleted_at IS NULL LEFT JOIN person pe ON pe.id = a.person_id
     WHERE ${where.join(" AND ")} ORDER BY COALESCE(a.end_at, a.due_at)`,
    ...params,
  );
  return {
    situacao,
    total: rows.length,
    tarefas: rows.slice(0, MAX_ROWS).map((r) => ({
      titulo: r.title,
      tipo: r.type,
      inicio: date(r.due_at),
      finalizacao: date(r.end_at),
      atrasadaHaDias: isOverdue({ ...r, done: 0 }, now) ? days(overdueFrom(r), now) : null,
      responsavel: r.owner ?? "Sem responsável",
      cartaoId: r.deal_id,
      cartao: r.deal,
      contato: r.person,
    })),
  };
}

/** Contatos e organizações pelo nome, e-mail ou telefone, com os cartões abertos. */
export function contactsForCopilot(db: DatabaseSync, viewer: Viewer | null, texto: string) {
  if (!texto?.trim()) return { erro: "Informe o texto da busca." };
  const scope = cardScope(db, viewer);
  const digits = texto.replace(/\D/g, "");
  const people = many<{ id: string; name: string; phone: string | null; email: string | null; org: string | null }>(
    db,
    `SELECT p.id, p.name, p.phone, p.email,
       (SELECT o.name FROM person_organization po JOIN organization o ON o.id = po.organization_id WHERE po.person_id = p.id AND po.deleted_at IS NULL AND po.is_primary = 1) AS org
     FROM person p WHERE p.deleted_at IS NULL AND (p.is_private = 0 OR ? IS NULL OR p.owner_id = ? OR p.created_by = ? OR ? = 'admin')
       AND (p.name LIKE ? OR p.email LIKE ?${digits.length >= 4 ? " OR p.phone LIKE ?" : ""})
     ORDER BY p.name LIMIT 15`,
    viewer?.id ?? null,
    viewer?.id ?? null,
    viewer?.id ?? null,
    viewer?.role ?? null,
    like(texto),
    like(texto),
    ...(digits.length >= 4 ? [`%${digits}%`] : []),
  );
  const orgs = many<{ id: string; name: string; cnpj: string | null; city: string | null }>(
    db,
    "SELECT id, name, cnpj, city FROM organization WHERE deleted_at IS NULL AND (name LIKE ? OR legal_name LIKE ?) ORDER BY name LIMIT 10",
    like(texto),
    like(texto),
  );
  const cardsOf = (col: string, id: string) =>
    many<{ id: string; title: string; stage: string; value_cents: number }>(
      db,
      `SELECT d.id, d.title, s.name AS stage, d.value_cents FROM deal d JOIN stage s ON s.id = d.stage_id
       WHERE d.${col} = ? AND d.deleted_at IS NULL AND d.status IN ('open', 'pending')${scope.sql} ORDER BY d.updated_at DESC LIMIT 10`,
      id,
      ...scope.params,
    ).map((c) => ({ id: c.id, titulo: c.title, etapa: c.stage, valor: formatCents(c.value_cents) }));
  return {
    contatos: people.map((p) => ({ nome: p.name, telefone: p.phone, email: p.email, organizacao: p.org, cartoesAbertos: cardsOf("person_id", p.id) })),
    organizacoes: orgs.map((o) => ({ nome: o.name, cnpj: o.cnpj, cidade: o.city, cartoesAbertos: cardsOf("organization_id", o.id) })),
  };
}

/** Funis com etapas, usuários e equipes (para resolver nomes e explicar a estrutura). */
export function crmStructure(db: DatabaseSync) {
  const pipelines = many<{ id: string; name: string; type: string }>(db, "SELECT id, name, type FROM pipeline WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY name");
  const stages = many<{ id: string; pipeline_id: string; name: string; probability: number | null; stale_days: number | null }>(
    db,
    "SELECT id, pipeline_id, name, probability, stale_days FROM stage WHERE deleted_at IS NULL ORDER BY position",
  );
  const users = many<{ id: string; name: string; role: keyof typeof ROLE_LABEL }>(db, "SELECT id, name, role FROM app_user WHERE deleted_at IS NULL AND active = 1 ORDER BY name");
  const teams = many<{ id: string; name: string }>(db, "SELECT id, name FROM team WHERE deleted_at IS NULL AND active = 1 ORDER BY name");
  const members = many<{ team_id: string; name: string }>(
    db,
    "SELECT m.team_id, u.name FROM team_member m JOIN app_user u ON u.id = m.user_id WHERE m.deleted_at IS NULL",
  );
  const lossReasons = many<{ name: string }>(db, "SELECT name FROM loss_reason WHERE deleted_at IS NULL AND active = 1 ORDER BY name").map((r) => r.name);
  const types = many<{ name: string }>(db, "SELECT name FROM activity_type WHERE deleted_at IS NULL AND active = 1 ORDER BY name").map((r) => r.name);
  return {
    funis: pipelines.map((p) => ({
      id: p.id,
      nome: p.name,
      tipo: p.type,
      etapas: stages.filter((s) => s.pipeline_id === p.id).map((s) => ({ id: s.id, nome: s.name, probabilidade: s.probability, paradoApos: s.stale_days })),
    })),
    usuarios: users.map((u) => ({ nome: u.name, papel: ROLE_LABEL[u.role] })),
    equipes: teams.map((t) => ({ nome: t.name, membros: members.filter((m) => m.team_id === t.id).map((m) => m.name) })),
    motivosDePerda: lossReasons,
    tiposDeTarefa: types,
  };
}

/** Resumo comercial (mesmos números da tela de Relatórios), período em datas locais AAAA-MM-DD. */
export function salesSummary(db: DatabaseSync, viewer: Viewer | null, f: { de: string; ate: string; funil?: string; responsavel?: string }) {
  const parse = (s: string, end: boolean) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
    if (!m) return null;
    return new Date(+m[1]!, +m[2]! - 1, +m[3]! + (end ? 1 : 0)).toISOString();
  };
  const from = parse(f.de, false);
  const to = parse(f.ate, true);
  if (!from || !to || from >= to) return { erro: "Período inválido: use de/ate no formato AAAA-MM-DD, com de ≤ ate." };
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const r = buildReport(db, { from, to, pipelineId: pipe?.ids[0] ?? null, ownerIds: owner?.ids ?? null, viewer });
  const pctx = (v: number | null) => (v == null ? null : `${Math.round(v * 1000) / 10}%`);
  const s = r.summary;
  return {
    periodo: `${f.de} a ${f.ate}`,
    funil: f.funil ? (pipe!.ids.length > 1 ? "primeiro funil com esse nome" : f.funil) : "todos os funis comerciais",
    // Nos funis operacionais e de projeto "ganhos/perdidos" se chamam resolvidos/não resolvidos ou concluídos/não concluídos.
    termos: {
      ganhos: OUTCOME_TEXT[r.pipelineType].wonPlural,
      perdidos: OUTCOME_TEXT[r.pipelineType].lostPlural,
      taxaDeConversao: OUTCOME_TEXT[r.pipelineType].rate,
    },
    ganhos: { quantidade: s.won.count, valor: formatCents(s.won.valueCents) },
    perdidos: { quantidade: s.lost.count, valor: formatCents(s.lost.valueCents) },
    taxaDeConversao: pctx(s.winRate),
    ticketMedio: s.avgTicketCents == null ? null : formatCents(s.avgTicketCents),
    cicloMedioDias: s.avgCycleDays == null ? null : Math.round(s.avgCycleDays * 10) / 10,
    criadosNoPeriodo: s.created,
    emAbertoHoje: { quantidade: s.open.count, valor: formatCents(s.open.valueCents) },
    previsaoPonderada: formatCents(s.weightedCents),
    previsaoPorEtapa: r.forecast.map((x) => ({ funil: x.pipelineName, etapa: x.stageName, probabilidade: x.probability, cartoes: x.count, valor: formatCents(x.valueCents), ponderado: formatCents(x.weightedCents) })),
    conversaoDoFunil: r.funnel?.map((x) => ({ etapa: x.name, chegaram: x.reached, daEtapaAnterior: pctx(x.fromPrevious) })) ?? null,
    motivosDePerda: r.lossReasons.map((x) => ({ motivo: x.reason, quantidade: x.count, valor: formatCents(x.valueCents) })),
    porResponsavel: r.owners.map((o) => ({ nome: o.name, ganhos: o.won, valorGanho: formatCents(o.wonValueCents), perdidos: o.lost, conversao: pctx(o.winRate), abertos: o.open, ponderado: formatCents(o.weightedCents) })),
    produtosVendidos: r.products.slice(0, 10).map((p) => ({ nome: p.name, quantidade: p.quantity, total: formatCents(p.totalCents) })),
  };
}

// ---------- Financeiro (spec 13, Fase 4) ----------

const brl = (c: number) => formatCents(c);
const pctOf = (v: number | null) => (v == null ? null : `${Math.round(v * 1000) / 10}%`);
const totalsOut = (t: FinanceTotals) => ({
  receitas: brl(t.incomeCents),
  despesas: brl(t.expenseCents),
  resultado: brl(t.resultCents),
  margem: pctOf(t.margin),
  recebido: brl(t.incomePaidCents),
  pago: brl(t.expensePaidCents),
  aReceber: brl(t.receivableCents),
  aReceberAtrasado: brl(t.overdueReceivableCents),
  aPagar: brl(t.payableCents),
  aPagarAtrasado: brl(t.overduePayableCents),
});

/** Resumo financeiro dos cartões (mesmos números de Relatórios → Financeiro). */
export function financeSummaryForCopilot(db: DatabaseSync, viewer: Viewer | null, f: { de: string; ate: string; base?: FinanceBasis; funil?: string; responsavel?: string }) {
  const ok = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "");
  if (!ok(f.de) || !ok(f.ate) || f.de > f.ate) return { erro: "Período inválido: use de/ate no formato AAAA-MM-DD, com de ≤ ate." };
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const r = financeReport(db, { start: f.de, end: f.ate, basis: f.base ?? "competencia", pipelineId: pipe?.ids[0] ?? null, ownerIds: owner?.ids ?? null, viewer });
  return {
    periodo: `${f.de} a ${f.ate}`,
    base: f.base ?? "competencia",
    dadosDaGestaoFinanceiraDe: r.syncedAt,
    ambienteDeTeste: r.env === "demo" ? true : undefined,
    totais: totalsOut(r.totals),
    porMes: r.months.filter((m) => m.incomeCents || m.expenseCents).map((m) => ({ mes: m.month, receitas: brl(m.incomeCents), despesas: brl(m.expenseCents), resultado: brl(m.resultCents) })),
    melhoresCartoes: r.cards.slice(0, 8).map((c) => ({ id: c.id, cartao: c.title, cliente: c.client, funil: c.pipelineName, valorDoCartao: brl(c.valueCents), ...totalsOut(c) })),
    pioresCartoes: r.cards.length > 8 ? r.cards.slice(-5).reverse().map((c) => ({ id: c.id, cartao: c.title, cliente: c.client, resultado: brl(c.resultCents), margem: pctOf(c.margin) })) : [],
    porCliente: r.clients.slice(0, 10).map((c) => ({ cliente: c.name, cartoes: c.cards, receitas: brl(c.incomeCents), despesas: brl(c.expenseCents), resultado: brl(c.resultCents), aReceber: brl(c.receivableCents) })),
    porFunil: r.pipelines.map((p) => ({ funil: p.name, cartoes: p.cards, receitas: brl(p.incomeCents), despesas: brl(p.expenseCents), resultado: brl(p.resultCents), margem: pctOf(p.margin) })),
    porCategoria: r.categories.slice(0, 15).map((c) => ({ tipo: c.type === "income" ? "receita" : "despesa", categoria: c.name, valor: brl(c.amountCents) })),
    ganhosComReceitaALancar: r.toBill.slice(0, 10).map((b) => ({ id: b.id, cartao: b.title, cliente: b.client, valor: brl(b.valueCents), lancado: brl(b.launchedCents), faltaLancar: brl(b.missingCents) })),
    observacao: r.cards.length ? undefined : "Nenhum lançamento na Gestão Financeira pelos cartões neste período (a integração pode não estar em uso).",
  };
}

/** Pendências financeiras de hoje. */
export function financeAlertsForCopilot(db: DatabaseSync, viewer: Viewer | null, f: { responsavel?: string }) {
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const a = financeAlerts(db, viewer, { ownerIds: owner?.ids ?? null });
  if (!a.inUse) return { observacao: "A integração com a Gestão Financeira ainda não foi usada: não há lançamentos dos cartões." };
  return {
    dadosDaGestaoFinanceiraDe: a.syncedAt,
    receitasAtrasadas: a.overdueReceivables.slice(0, 20).map((x) => ({ cartaoId: x.cardId, cartao: x.cardTitle, cliente: x.client, descricao: x.description, valor: brl(x.amountCents), vencimento: x.dueDate, diasDeAtraso: x.daysLate })),
    totalAtrasado: brl(a.overdueReceivables.reduce((s, x) => s + x.amountCents, 0)),
    vencendoEm7Dias: a.dueSoon.slice(0, 20).map((x) => ({ cartaoId: x.cardId, cartao: x.cardTitle, cliente: x.client, valor: brl(x.amountCents), vencimento: x.dueDate })),
    despesasAtrasadas: { quantidade: a.overduePayables.count, valor: brl(a.overduePayables.amountCents) },
    ganhosComReceitaALancar: a.wonWithoutIncome.slice(0, 20).map((x) => ({ cartaoId: x.cardId, cartao: x.cardTitle, cliente: x.client, valor: brl(x.valueCents), faltaLancar: brl(x.missingCents), diasDesdeOGanho: x.days })),
  };
}

/** Financeiro de um cartão para o detalhar_cartao. */
export function cardFinanceForCopilot(db: DatabaseSync, id: string) {
  const f = cardFinance(db, id);
  if (!f.entries.length) return null;
  return {
    resumo: { receitas: brl(f.summary.incomeCents), despesas: brl(f.summary.expenseCents), resultado: brl(f.summary.resultCents), recebido: brl(f.summary.incomePaidCents), atrasados: f.summary.overdueCount },
    lancamentos: f.entries.slice(0, 20).map((e) => ({
      tipo: e.type === "income" ? "receita" : "despesa",
      descricao: e.description,
      valor: brl(e.amountCents),
      vencimento: e.dueDate ?? e.competenceDate,
      situacao: e.status === "paid" ? (e.type === "income" ? "recebido" : "pago") : "em aberto",
      categoria: e.category,
    })),
    lidoEm: f.syncedAt,
  };
}

export interface ChatwootTicketSearch {
  situacao?: "ativos" | "cancelados" | "todos";
  de?: string;
  ate?: string;
  funil?: string;
  responsavel?: string;
  texto?: string;
  limite?: number;
}

/** Tickets de ativação abertos no Chatwoot pelos cartões, com totais por cartão. */
export function chatwootTicketsForCopilot(db: DatabaseSync, viewer: Viewer | null, f: ChatwootTicketSearch) {
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const where = ["t.deleted_at IS NULL", "d.deleted_at IS NULL"];
  const params: SqlValue[] = [];
  const situacao = f.situacao ?? "ativos";
  if (situacao === "ativos") where.push("t.canceled_at IS NULL");
  if (situacao === "cancelados") where.push("t.canceled_at IS NOT NULL");
  // Datas no horário local: início do dia "de" até o fim do dia "ate".
  const day = (s: string | undefined, end: boolean) => {
    const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (end ? 1 : 0)).toISOString() : null;
  };
  const from = day(f.de, false);
  const to = day(f.ate, true);
  if (from) {
    where.push("t.created_at >= ?");
    params.push(from);
  }
  if (to) {
    where.push("t.created_at < ?");
    params.push(to);
  }
  if (pipe) {
    where.push(`d.pipeline_id IN (${pipe.ids.map(() => "?").join(", ")})`);
    params.push(...pipe.ids);
  }
  if (owner) {
    where.push(`d.owner_id IN (${owner.ids.map(() => "?").join(", ")})`);
    params.push(...owner.ids);
  }
  const scope = cardScope(db, viewer);
  const all = many<{
    card_id: string; title: string; pipeline: string; stage: string; organization: string | null; owner: string | null;
    conversation_id: number; link: string; contact_email: string | null; created_at: string; created_by: string | null;
    canceled_at: string | null; cancel_note: string | null;
  }>(
    db,
    `SELECT d.id AS card_id, d.title, p.name AS pipeline, s.name AS stage, o.name AS organization, u.name AS owner,
       t.conversation_id, t.link, t.contact_email, t.created_at, cu.name AS created_by, t.canceled_at, t.cancel_note
     FROM chatwoot_ticket t JOIN deal d ON d.id = t.card_id JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
     LEFT JOIN organization o ON o.id = d.organization_id LEFT JOIN app_user u ON u.id = d.owner_id
     LEFT JOIN app_user cu ON cu.id = t.created_by
     WHERE ${where.join(" AND ")}${scope.sql}
     ORDER BY t.created_at DESC`,
    ...params,
    ...scope.params,
  );
  const q = f.texto?.trim() ? normalizeText(f.texto) : "";
  const rows = q ? all.filter((r) => [r.title, r.organization, r.contact_email].some((v) => v && normalizeText(v).includes(q))) : all;
  const limit = Math.min(Math.max(1, f.limite ?? 20), MAX_ROWS);
  const porFunil: Record<string, number> = {};
  for (const id of new Set(rows.map((r) => r.card_id))) {
    const r = rows.find((x) => x.card_id === id)!;
    porFunil[r.pipeline] = (porFunil[r.pipeline] ?? 0) + 1;
  }
  return {
    situacao,
    cartoesComTicket: new Set(rows.map((r) => r.card_id)).size,
    tickets: rows.length,
    ativos: rows.filter((r) => !r.canceled_at).length,
    cancelados: rows.filter((r) => r.canceled_at).length,
    cartoesPorFunil: porFunil,
    mostrando: Math.min(limit, rows.length),
    lista: rows.slice(0, limit).map((r) => ({
      cartaoId: r.card_id,
      cartao: r.title,
      funil: r.pipeline,
      etapa: r.stage,
      organizacao: r.organization,
      responsavel: r.owner ?? "Sem responsável",
      conversa: r.conversation_id,
      link: r.link,
      emailContato: r.contact_email,
      abertoEm: date(r.created_at),
      abertoPor: r.created_by,
      ...(r.canceled_at ? { canceladoEm: date(r.canceled_at), motivoCancelamento: r.cancel_note } : {}),
    })),
  };
}

export interface NoteSearch {
  texto: string;
  funil?: string;
  responsavel?: string;
  status?: "open" | "won" | "lost" | "all";
  outrasNotas?: boolean;
  limite?: number;
}

export interface MapaLinha {
  posicao: number;
  empresa: string;
  valor: string | null;
  vencedor: boolean;
  voce: boolean;
}

/** Lê o "Mapa de apuração" de uma nota: "1º Bv Informatica · vencedor — R$ 399,00 (-55% do seu)". */
export function parseMapaApuracao(text: string): { mapa: MapaLinha[]; suaPosicao: string | null } | null {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /mapa\s+de\s+apura/i.test(normalizeText(l)) || /mapa\s+de\s+apura/i.test(l));
  if (start < 0) return null;
  const mapa: MapaLinha[] = [];
  for (const raw of lines.slice(start + 1)) {
    const l = raw.trim();
    if (!l) {
      if (mapa.length) break;
      continue;
    }
    const m = l.match(/^(\d{1,3})\s*[ºo°ª.]?\s+(.+?)(?:\s+[—–-]\s+(R\$\s*[\d.]+(?:,\d{2})?))?(?:\s*\(.*\))?$/);
    if (!m) {
      if (mapa.length) break;
      continue;
    }
    let name = m[2]!.trim();
    const vencedor = /·\s*vencedor/i.test(name);
    const voce = /\(você\)/i.test(name);
    name = name.replace(/\s*·\s*vencedor/i, "").replace(/\s*\(você\)/i, "").trim();
    mapa.push({ posicao: Number(m[1]), empresa: name, valor: m[3]?.replace(/\s+/g, " ") ?? null, vencedor: vencedor || Number(m[1]) === 1, voce });
  }
  if (!mapa.length) return null;
  const pos = text.match(/sua\s+posi[cç][aã]o:\s*([^\n·]+)/i)?.[1]?.trim() ?? (mapa.find((x) => x.voce) ? `${mapa.find((x) => x.voce)!.posicao}º de ${mapa.length}` : null);
  return { mapa, suaPosicao: pos };
}

const MAX_NOTE_CARDS = 80;
const NOTE_BUDGET = 90_000; // caracteres de texto de notas por resposta

/** Cartões cujas notas contêm o texto, com campos personalizados e as notas (para análises e planilhas). */
export function notesForCopilot(db: DatabaseSync, viewer: Viewer | null, f: NoteSearch) {
  const words = normalizeText(f.texto ?? "").split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return { erro: "Diga o que procurar nas notas." };
  const pipe = resolvePipeline(db, f.funil);
  if (isErr(pipe)) return pipe;
  const owner = resolveOwner(db, f.responsavel);
  if (isErr(owner)) return owner;
  const where = ["d.deleted_at IS NULL"];
  const params: SqlValue[] = [];
  const status = f.status ?? "all";
  if (status !== "all") {
    where.push("d.status = ?");
    params.push(status);
  }
  if (pipe) {
    where.push(`d.pipeline_id IN (${pipe.ids.map(() => "?").join(", ")})`);
    params.push(...pipe.ids);
  }
  if (owner) {
    where.push(`d.owner_id IN (${owner.ids.map(() => "?").join(", ")})`);
    params.push(...owner.ids);
  }
  const scope = cardScope(db, viewer);
  const notes = many<{ id: string; deal_id: string; body: string; created_at: string }>(
    db,
    `SELECT n.id, n.entity_id AS deal_id, n.body, n.created_at FROM note n JOIN deal d ON d.id = n.entity_id
     WHERE n.entity_type = 'deal' AND n.deleted_at IS NULL AND ${where.join(" AND ")}${scope.sql}
     ORDER BY n.created_at DESC`,
    ...params,
    ...scope.params,
  ).map((n) => ({ ...n, text: noteText(n.body).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ") }));
  const hits = notes.filter((n) => {
    const t = normalizeText(n.text);
    return words.every((w) => t.includes(w));
  });
  const cardIds = [...new Set(hits.map((n) => n.deal_id))];
  if (!cardIds.length) return { total: 0, mostrando: 0, cartoes: [] };
  const limit = Math.min(Math.max(1, f.limite ?? 60), MAX_NOTE_CARDS);
  const ids = cardIds.slice(0, limit);
  const ph = ids.map(() => "?").join(", ");
  const cards = new Map(
    many<{ id: string; title: string; kind: DealKind; status: DealStatus; value_cents: number; pipeline: string; stage: string; organization: string | null; person: string | null; owner: string | null; organization_id: string | null }>(
      db,
      `SELECT d.id, d.title, d.kind, d.status, d.value_cents, p.name AS pipeline, s.name AS stage, o.name AS organization, pe.name AS person, u.name AS owner, d.organization_id
       FROM deal d JOIN pipeline p ON p.id = d.pipeline_id JOIN stage s ON s.id = d.stage_id
       LEFT JOIN organization o ON o.id = d.organization_id LEFT JOIN person pe ON pe.id = d.person_id LEFT JOIN app_user u ON u.id = d.owner_id
       WHERE d.id IN (${ph})`,
      ...ids,
    ).map((c) => [c.id, c]),
  );
  // Campos personalizados do cartão, já como texto.
  const lookup = (sql: string) => new Map(many<{ id: string; v: string }>(db, sql).map((r) => [r.id, r.v]));
  const names = {
    options: lookup("SELECT id, label AS v FROM custom_field_option"),
    users: lookup("SELECT id, name AS v FROM app_user"),
    persons: lookup("SELECT id, name AS v FROM person"),
    orgs: lookup("SELECT id, name AS v FROM organization"),
  };
  const custom = new Map<string, Record<string, string>>();
  for (const v of many<{ entity_id: string; value: string; name: string; field_type: string }>(
    db,
    `SELECT v.entity_id, v.value, f.name, f.field_type FROM custom_field_value v JOIN custom_field f ON f.id = v.field_id AND f.deleted_at IS NULL
     WHERE v.deleted_at IS NULL AND v.value IS NOT NULL AND v.entity_id IN (${ph}) ORDER BY f.position`,
    ...ids,
  )) {
    const rec = custom.get(v.entity_id) ?? {};
    rec[v.name] = formatCustomRaw(v.value, v.field_type, names);
    custom.set(v.entity_id, rec);
  }
  const hitIds = new Set(hits.map((n) => n.id));
  let budget = NOTE_BUDGET;
  let cortado = false;
  const out = [];
  for (const id of ids) {
    const c = cards.get(id);
    if (!c) continue;
    if (budget <= 0) {
      cortado = true;
      break;
    }
    const mine = notes.filter((n) => n.deal_id === id);
    const found = mine.filter((n) => hitIds.has(n.id)).map((n) => {
      const text = cut(n.text, 3000)!;
      budget -= text.length;
      const mapa = parseMapaApuracao(n.text);
      return { em: date(n.created_at), texto: text, ...(mapa ? { mapaApuracao: mapa.mapa, suaPosicao: mapa.suaPosicao } : {}) };
    });
    const others =
      f.outrasNotas === false
        ? []
        : mine
            .filter((n) => !hitIds.has(n.id))
            .slice(0, 6)
            .map((n) => {
              const text = cut(n.text, 900)!;
              budget -= text.length;
              return { em: date(n.created_at), texto: text };
            });
    out.push({
      id,
      titulo: c.title,
      tipo: KIND[c.kind],
      status: statusText(c.kind, c.status),
      funil: c.pipeline,
      etapa: c.stage,
      organizacao: c.organization,
      contato: c.person,
      responsavel: c.owner ?? "Sem responsável",
      valor: formatCents(c.value_cents),
      campos: custom.get(id) ?? {},
      notasEncontradas: found,
      ...(others.length ? { outrasNotas: others } : {}),
    });
  }
  // Placar dos mapas de apuração (todos os cartões encontrados, não só os mostrados):
  // quantas vezes cada empresa ficou em 1º, com nomes iguais sem acento/maiúscula somados.
  const placar = new Map<string, { empresa: string; vezes: number; cartoes: number }>();
  let mapas = 0;
  for (const id of cardIds) {
    const first = hits.filter((n) => n.deal_id === id).map((n) => parseMapaApuracao(n.text)).find((m) => m?.mapa.length);
    if (!first) continue;
    mapas++;
    const w = first.mapa.find((x) => x.posicao === 1);
    if (!w) continue;
    const k = normalizeText(w.empresa);
    const cur = placar.get(k) ?? { empresa: w.empresa, vezes: 0, cartoes: 0 };
    cur.vezes++;
    cur.cartoes++;
    placar.set(k, cur);
  }
  const primeirosLugares = mapas ? { cartoesComMapa: mapas, ranking: [...placar.values()].sort((a, b) => b.vezes - a.vezes || a.empresa.localeCompare(b.empresa, "pt-BR")).map(({ empresa, vezes }) => ({ empresa, vezes })) } : undefined;
  return { total: cardIds.length, mostrando: out.length, ...(primeirosLugares ? { primeirosLugares } : {}), ...(cortado || out.length < cardIds.length ? { aviso: "Lista cortada: refine com funil, situação ou texto para ver o resto." } : {}), cartoes: out };
}
