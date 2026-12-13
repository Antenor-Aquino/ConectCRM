// Detalhe do cartão (Fase 4): dados editáveis, etapas, desfecho (ganho/perdido,
// resolvido/não resolvido, concluído/não concluído conforme o tipo),
// notas, tarefas e histórico de alterações.
import { NfseDialog } from "./NfseDialog";
import { parseDetailLayout, resolveDetailLayout } from "../../lib/detailLayout";
import { fieldGroups } from "../../lib/fieldGroups";
import { CardOrganizationsField } from "./CardOrganizationsField";
import { ChargeDialog } from "./ChargeDialog";
import { ChatwootDialog, useChatwootButton } from "./ChatwootDialog";
import { useGfActive } from "../useGfActive";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Check,
  Copy,
  CheckCircle2,
  Circle,
  Maximize2,
  Minimize2,
  Pencil,
  PlusCircle,
  Mail,
  MessageCircle,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  X,
  XCircle, Repeat, ListTodo, GitMerge, Hourglass, CalendarDays, Receipt, CreditCard, MessageSquare } from "lucide-react";
import { openUnifiedAgenda } from "../../lib/unifiedAgenda";
import { CalendlyLinkButton } from "./CalendlyLinkButton";
import { CardNavButtons, type CardNav } from "./CardNavButtons";
import { MergeDialog } from "../ui/MergeDialog";
import { TODO_CHANGED_EVENT } from "../todo/useTodoBadge";
import { TaBadge, TaButton, TaInput, TaModal, TaTextarea, cn } from "@tailadmin";
import { call } from "../../rpc/client";
import type { ActivityListItem } from "../../db/activities";
import type { CustomField, CustomValue } from "../../db/customFields";
import type { CardDetail as CardData } from "../../db/deals";
import type { CardCounts } from "../../db/cardCounts";
import type { CardFinance } from "../../db/finance";
import type { HistoryEvent, HistoryRef } from "../../db/cardHistory";
import type { Pipeline, Stage } from "../../db/pipelines";
import { CARD_TEXT, OUTCOME_TEXT } from "../../lib/cardTypes";
import { formatCents, formatDateTime, formatPhone, fromDateInput, toDateInput } from "../../lib/format";
import { Combobox, type ComboItem } from "../ui/Combobox";
import { FieldInput } from "../ui/CustomFieldsForm";
import { ErrorText, Field, SectionLabel } from "../ui/form";
import { MoneyInput } from "../ui/MoneyInput";
import { SlaPicker } from "../ui/SlaPicker";
import { stageColor } from "../ui/StageSelect";
import { TagPicker } from "../ui/TagPicker";
import { UserSelect } from "../ui/UserSelect";
import { OrganizationFormModal } from "../contacts/OrganizationFormModal";
import { PersonFormModal } from "../contacts/PersonFormModal";
import { UserModal } from "../settings/UsersSettings";
import { useSession } from "../session";
import { openCopilot } from "../copilot/CopilotPanel";
import { DocumentsPanel } from "../documents/DocumentsPanel";
import { LinkedTextarea } from "../ui/LinkedTextarea";
import { NotesPanel } from "../ui/NotesPanel";
import { AnnotationsView } from "../annotations/AnnotationsView";
import type { VoiceActivity } from "../../lib/voiceActivity";
import { TaskModal, type TaskRequest } from "../tasks/TaskModal";
import { TaskRowActions } from "../tasks/TaskRowActions";
import { DocumentViewer } from "../documents/DocumentViewer";
import { ActivityIcon } from "../../lib/activityIcons";
import { taskTiming } from "../../lib/taskTiming";
import { ItemsEditor, type ItemDraft } from "./ItemsEditor";
import { LostModal } from "./LostModal";
import { ChangePipelineModal } from "./ChangePipelineModal";
import { createOrganizationQuick, createPersonQuick, organizationCreateLabel, searchOrganizations, searchPersons } from "./searchers";
import { EmailLink, PhoneLink } from "../ui/ContactLinks";
import { errorText } from "../../lib/errors";
import { RECURRENCE_LABEL, type Recurrence } from "../../db/products";
import { ExternalOrigin } from "../ui/ExternalOrigin";
import { FinanceTab, type LaunchPreset } from "./FinanceTab";
import { DeleteBlockedDialog } from "./DeleteBlockedDialog";
import { checkCardsForDelete, type DeleteCheck } from "../../lib/finance/deleteGuard";
import { loadGfSettings } from "../../lib/finance/gfBridge";
import { DraftScope, useDraft, useLeaveGuard } from "../ui/unsaved";
import { useDrafts } from "../../lib/drafts";

type Tab = "notas" | "tarefas" | "documentos" | "historico" | "financeiro" | "anotacoes";

export type CardDetailMode = "drawer" | "full";

type CardDetailProps = {
  cardId: string;
  pipeline: Pipeline;
  /** Funis para "Mudar de funil" (só os do mesmo tipo aparecem). */
  pipelines?: Pipeline[];
  /** Depois de mudar de funil ou clonar: a tela abre o funil com o cartão (o mesmo ou a cópia). */
  onGoToCard?: (pipelineId: string, cardId: string) => void;
  onClose: () => void;
  onChanged: () => void;
  /** drawer = painel lateral sobre o quadro; full = ocupa a área do quadro. */
  mode?: CardDetailMode;
  onToggleMode?: () => void;
  /** Botões Anterior/Próximo (ausente = cartão aberto fora do quadro). */
  nav?: CardNav;
};

/**
 * Tela principal do cartão. O que for digitado nas notas, atividades e campos fica
 * em memória enquanto o cartão estiver aberto; para sair é preciso salvar ou descartar.
 */
export function CardDetail(props: CardDetailProps) {
  return (
    <DraftScope.Provider value={props.cardId}>
      <CardDetailInner {...props} />
    </DraftScope.Provider>
  );
}

function CardDetailInner({
  cardId,
  pipeline,
  onClose: onCloseRaw,
  onChanged,
  mode = "drawer",
  onToggleMode,
  pipelines = [],
  onGoToCard: onGoToCardRaw,
  nav: navRaw,
}: CardDetailProps) {
  const text = CARD_TEXT[pipeline.type];
  const showChatwoot = useChatwootButton(pipeline.id, pipeline.type);
  const [card, setCard] = useState<CardData | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("notas");
  // Ao marcar como ganho: abrir já a receita na Gestão Financeira.
  const [launchIncome, setLaunchIncome] = useState<false | "card" | "custom" | LaunchPreset>(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [chatwootOpen, setChatwootOpen] = useState(false);
  /** Muda quando uma cobrança mexe na Gestão Financeira: a aba Financeiro lê de novo. */
  const [financeKey, setFinanceKey] = useState(0);
  // Ganhou/concluiu com valor: pergunta se registra no financeiro (pode não receber o valor todo).
  const [askFinance, setAskFinance] = useState(false);
  // Aba Financeiro e resultado só com a integração com a Gestão Financeira ativada.
  const gfActive = !!useGfActive();
  // Rascunhos (notas, atividades, campos): fechar o cartão ou ir para outro pergunta antes de perder.
  const { guard, dialog: leaveDialog } = useLeaveGuard(cardId);
  const drafts = useDrafts(cardId);
  const onClose = () => guard(onCloseRaw);
  // Anterior/Próximo também perguntam antes de perder o que foi digitado.
  const nav: CardNav | undefined = navRaw && {
    ...navRaw,
    onPrev: navRaw.onPrev && (() => guard(navRaw.onPrev!)),
    onNext: navRaw.onNext && (() => guard(navRaw.onNext!)),
  };
  const onGoToCard = onGoToCardRaw && ((pipelineId: string, id: string) => guard(() => onGoToCardRaw(pipelineId, id)));
  // Atividade minimizada: o modal some para consultar o cartão, mas o que foi digitado continua.
  const [tasksMin, setTasksMin] = useState(false);
  const [openedTaskMin, setOpenedTaskMin] = useState(false);
  const savedCustom = useRef<string | null>(null);
  // Origem aberta a partir do histórico.
  const [noteFocus, setNoteFocus] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState<string | null>(null);
  /** Atividade pedida por voz na nota: abre a tela preenchida para confirmar. */
  const [voiceTask, setVoiceTask] = useState<VoiceActivity | null>(null);
  const [docOpen, setDocOpen] = useState<string | null>(null);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [deleteBlock, setDeleteBlock] = useState<DeleteCheck | null>(null);
  const [pipelineAction, setPipelineAction] = useState<"move" | "clone" | null>(null);
  const [merging, setMerging] = useState(false);
  const [nfseOpen, setNfseOpen] = useState(false);
  // Quantidades nas abas (balão verde) e atividades atrasadas (balão vermelho).
  const [counts, setCounts] = useState<CardCounts | null>(null);
  // Resultado financeiro (cópia dos lançamentos da Gestão Financeira).
  const [finance, setFinance] = useState<CardFinance | null>(null);
  const [countsKey, setCountsKey] = useState(0);
  const recount = useCallback(() => setCountsKey((k) => k + 1), []);
  // Cadastro aberto a partir do nome do contato, da organização ou do responsável.
  const [editing, setEditing] = useState<{ kind: "person" | "organization" | "user"; id: string } | null>(null);
  const { user: me, users, reloadUsers } = useSession();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const load = useCallback(async () => {
    const c = await call("cards.get", { id: cardId });
    if (!c) {
      setError("Cartão não encontrado ou sem permissão de acesso.");
      return;
    }
    setCard(c);
    savedCustom.current = JSON.stringify(c.customValues);
    setTitle(c.title);
    setDescription(c.description ?? "");
  }, [cardId]);
  // Campos personalizados editados e ainda sem "Salvar campos personalizados".
  useDraft("Campos personalizados do cartão", !!card && savedCustom.current !== null && JSON.stringify(card.customValues) !== savedCustom.current, "geral");

  useEffect(() => {
    void load();
    void call("stages.list", { pipelineId: pipeline.id }).then(setStages);
    void call("customFields.list", { entity: text.kind, pipelineId: pipeline.id }).then(setFields);
  }, [load, pipeline.id, text.kind]);

  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await fn();
      await load();
      onChanged();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  const update = (patch: Record<string, unknown>) => run(() => call("cards.update", { id: cardId, patch }));
  const [savingCustom, setSavingCustom] = useState(false);
  const [customMsg, setCustomMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** Grava só os campos deste funil que mudaram; o resultado aparece junto do botão. */
  const saveCustom = async () => {
    if (!card) return;
    const before = JSON.parse(savedCustom.current ?? "{}") as Record<string, unknown>;
    const changed = Object.fromEntries(
      fields
        .filter((f) => JSON.stringify(card.customValues[f.id] ?? null) !== JSON.stringify(before[f.id] ?? null))
        .map((f) => [f.id, card.customValues[f.id] ?? null]),
    );
    setSavingCustom(true);
    setCustomMsg(null);
    try {
      if (Object.keys(changed).length) await call("cards.update", { id: cardId, patch: { customValues: changed } });
      await load();
      onChanged();
      setCustomMsg({ ok: true, text: Object.keys(changed).length ? "Campos salvos." : "Nada mudou." });
    } catch (e) {
      setCustomMsg({ ok: false, text: errorText(e) });
    } finally {
      setSavingCustom(false);
    }
  };

  /** Cartão com financeiro não se exclui (só arquiva): confere ao vivo antes de perguntar. */
  async function requestDelete() {
    setError(null);
    try {
      const check = await checkCardsForDelete([cardId]);
      if (check.blocked.length) {
        setDeleteBlock(check);
        return;
      }
    } catch (e) {
      setError(errorText(e));
      return;
    }
    if (confirm(`Excluir este ${text.noun}? Vai para a lixeira com as atividades e notas, de onde pode ser restaurado.`)) {
      if (await run(() => call("cards.delete", { id: cardId }))) onCloseRaw();
    }
  }

  useEffect(() => {
    void call("cards.counts", { id: cardId })
      .then(setCounts)
      .catch(() => setCounts(null));
    void call("finance.card", { id: cardId })
      .then(setFinance)
      .catch(() => setFinance(null));
  }, [cardId, card?.version, countsKey, tab]);

  if (!card) {
    return (
      <Shell onClose={onClose} mode={mode} onToggleMode={onToggleMode} nav={nav}>
        <ErrorText>{error}</ErrorText>
      </Shell>
    );
  }

  const outcome = OUTCOME_TEXT[pipeline.type];
  const status =
    card.status === "open"
      ? null
      : { color: card.status === "won" ? ("green" as const) : card.status === "pending" ? ("amber" as const) : ("red" as const), label: outcome[card.status] };
  const primaryContact = card.contacts.find((c) => c.is_primary);
  // Telefone e e-mail do contato principal, embaixo do nome.
  const person: ComboItem | null = card.person_id
    ? {
        id: card.person_id,
        label: card.person_name ?? "",
        sublabel: [formatPhone(primaryContact?.phone), primaryContact?.email].filter(Boolean).join(" · ") || null,
      }
    : null;
  const others = card.contacts.filter((c) => !c.is_primary);
  const primary = card.contacts.find((c) => c.is_primary);
  const org: ComboItem | null = card.organization_id ? { id: card.organization_id, label: card.organization_name ?? "" } : null;

  // Ficha do cartão: ordem e visibilidade por funil (Editar funil → Ficha do cartão).
  const visibleFields = fields.filter((f) => !f.hidden);
  const fieldById = new Map(visibleFields.map((f) => [f.id, f]));
  const detailItems = resolveDetailLayout(
    parseDetailLayout(pipeline.detail_layout),
    pipeline.type,
    fieldGroups(visibleFields).flatMap((g) => g.fields.map((f) => f.id)),
  ).filter((it) => !it.hidden);
  const renderBlock = (key: string, prevKey?: string): ReactNode => {
    if (key.startsWith("cf:")) {
      const f = fieldById.get(key.slice(3));
      if (!f) return null;
      // Categoria: o título aparece quando muda em relação ao campo anterior.
      const prev = prevKey?.startsWith("cf:") ? fieldById.get(prevKey.slice(3)) : undefined;
      const group = f.group_id && f.group_name ? f.group_id : null;
      const showGroup = !!group && (!prev || (prev.group_id && prev.group_name ? prev.group_id : null) !== group);
      return (
        <>
          {showGroup && (
            <p className="mb-2 mt-3 border-b border-gray-100 pb-1 text-theme-xs font-semibold uppercase tracking-wide text-gray-500 dark:border-gray-800" data-field-group={f.group_name}>
              {f.group_name}
            </p>
          )}
          <Field label={f.name} required={!!f.required} hint={f.description}>
            <FieldInput field={f} value={card.customValues[f.id]} onChange={(v) => {
              setCustomMsg(null);
              setCard({ ...card, customValues: { ...card.customValues, [f.id]: v } });
            }} />
          </Field>
        </>
      );
    }
    switch (key) {
      case "valor":
        return (
          <>
          {/* Valor e produtos/serviços em todos os tipos de funil. */}
          {
            <>
              <SectionLabel className="mt-0">Valor</SectionLabel>
              <div className="flex items-center gap-3">
                <div className="w-1/2">
                  {card.value_from_items ? (
                    <div className="flex h-10 items-center rounded-lg bg-gray-50 px-3.5 text-theme-sm dark:bg-white/5">{formatCents(card.value_cents)}</div>
                  ) : (
                    <MoneyInput value={card.value_cents} onChange={(c) => c !== card.value_cents && void update({ valueCents: c })} />
                  )}
                </div>
                <button
                  type="button"
                  className="flex items-center gap-1.5 text-theme-sm font-medium text-brand-600 hover:underline"
                  onClick={() => setItemsOpen(true)}
                >
                  <PlusCircle size={16} />
                  {card.items.length ? `${card.items.length} produto(s)` : "Adicionar"}
                </button>
              </div>
              {card.items.length > 0 && <ItemsSummary items={card.items} onEdit={() => setItemsOpen(true)} />}
              {gfActive && finance && finance.entries.length > 0 && (
                <button
                  type="button"
                  data-card-result
                  onClick={() => setTab("financeiro")}
                  className="mt-2 flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg bg-gray-50 px-3 py-2 text-left text-theme-xs text-gray-600 hover:bg-gray-100 dark:bg-white/5 dark:text-gray-400"
                  title="Lançamentos na Gestão Financeira (ver aba Financeiro)"
                >
                  <span>Receitas <b className="text-success-600">{formatCents(finance.summary.incomeCents)}</b></span>
                  <span>Despesas <b className="text-error-600">{formatCents(finance.summary.expenseCents)}</b></span>
                  <span>
                    Resultado{" "}
                    <b className={finance.summary.resultCents >= 0 ? "text-success-600" : "text-error-600"}>{formatCents(finance.summary.resultCents)}</b>
                    {finance.summary.incomeCents > 0 && ` (${Math.round((finance.summary.resultCents / finance.summary.incomeCents) * 100)}%)`}
                  </span>
                  {finance.summary.overdueCount > 0 && <span className="font-medium text-error-600">{finance.summary.overdueCount} atrasado(s)</span>}
                </button>
              )}
            </>
          }
          </>
        );
      case "descricao":
        return (
          <>
          {pipeline.type !== "comercial" && (
            <Field label="Descrição">
              <LinkedTextarea
                className="min-h-[84px] w-full rounded-lg border border-gray-300 bg-transparent px-3.5 py-2.5 text-theme-sm text-gray-800 shadow-theme-xs outline-none focus:border-brand-300 focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:text-white/90"
                value={description}
                onChange={setDescription}
                onBlur={() => description !== (card.description ?? "") && void update({ description })}
              />
            </Field>
          )}
          </>
        );
      case "sla":
        return (
          <>
          {pipeline.type === "operacional" && (
            <Field label="SLA">
              <SlaPicker value={card.sla_at} onChange={(v) => void update({ slaAt: v })} />
            </Field>
          )}
          </>
        );
      case "datas":
        return (
          <>
          {pipeline.type === "projeto" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Início">
                <TaInput type="date" value={toDateInput(card.start_at)} onChange={(e) => void update({ startAt: fromDateInput(e.target.value) })} />
              </Field>
              <Field label="Prazo">
                <TaInput type="date" value={toDateInput(card.due_at)} onChange={(e) => void update({ dueAt: fromDateInput(e.target.value) })} />
              </Field>
            </div>
          )}
          </>
        );
      case "secao:relacionamento":
        return (
          <>
          <SectionLabel>Relacionamento</SectionLabel>
          </>
        );
      case "contato":
        return (
          <>
          <Field label="Contato">
            <Combobox
              value={person}
              onChange={(i) => void update({ personId: i?.id ?? null })}
              search={searchPersons}
              placeholder="Buscar por nome, telefone ou e-mail"
              onCreate={createPersonQuick}
              createLabel="Criar contato"
              onOpenValue={(i) => setEditing({ kind: "person", id: i.id })}
              openTitle="Editar o cadastro do contato"
              sublabelBelow
              valueActions={
                primary && (primary.phone || primary.email) ? (
                  <span className="flex items-center gap-2.5 pr-1" data-primary-contact-actions>
                    {primary.phone && (
                      <PhoneLink phone={primary.phone} className="text-gray-400 hover:text-success-600 hover:no-underline">
                        <MessageCircle size={15} />
                      </PhoneLink>
                    )}
                    {primary.email && (
                      <EmailLink iconOnly email={primary.email} className="text-gray-400 hover:no-underline">
                        <Mail size={15} />
                      </EmailLink>
                    )}
                  </span>
                ) : null
              }
            />
          </Field>
          </>
        );
      case "outros_contatos":
        return (
          <>
          <Field
            label={`Outros contatos${others.length ? ` (${others.length})` : ""}`}
            hint={others.length ? undefined : "Decisor, financeiro, técnico… Todos aparecem no cartão e na ficha de cada contato."}
          >
            {others.map((c) => (
              <div key={c.id} className="mb-1.5 flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700" data-card-contact={c.name}>
                <button
                  type="button"
                  title="Editar o cadastro do contato"
                  onClick={() => setEditing({ kind: "person", id: c.id })}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-theme-sm font-medium text-brand-600 hover:underline">
                    {c.name}
                    {c.name_ext && <span className="font-normal text-gray-500"> - {c.name_ext}</span>}
                  </span>
                  {(c.organization_name || c.phone || c.email) && (
                    <span className="block truncate text-theme-xs text-gray-500">{[c.organization_name, formatPhone(c.phone), c.email].filter(Boolean).join(" · ")}</span>
                  )}
                </button>
                {c.phone && (
                  <PhoneLink phone={c.phone} className="text-gray-400 hover:text-success-600 hover:no-underline">
                    <MessageCircle size={15} />
                  </PhoneLink>
                )}
                {c.email && (
                  <EmailLink iconOnly email={c.email} className="text-gray-400 hover:no-underline">
                    <Mail size={15} />
                  </EmailLink>
                )}
                <button
                  type="button"
                  title="Tornar o contato principal"
                  onClick={() => void run(() => call("cards.contacts.setPrimary", { id: cardId, personId: c.id }))}
                  className="text-gray-400 hover:text-warning-500"
                >
                  <Star size={15} />
                </button>
                <button
                  type="button"
                  title="Remover do cartão"
                  onClick={() => void run(() => call("cards.contacts.remove", { id: cardId, personId: c.id }))}
                  className="text-gray-400 hover:text-error-600"
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            <Combobox
              value={null}
              onChange={(i) => i && void run(() => call("cards.contacts.add", { id: cardId, personId: i.id }))}
              search={searchPersons}
              placeholder="Buscar por nome, telefone ou e-mail"
              onCreate={createPersonQuick}
              createLabel="Criar contato"
              dashed={
                <>
                  <PlusCircle size={15} /> Adicionar outro contato
                </>
              }
            />
          </Field>
          </>
        );
      case "organizacao":
        return (
          <>
          <Field label="Organização">
            <Combobox
              value={org}
              onChange={(i) => void update({ organizationId: i?.id ?? null })}
              search={searchOrganizations}
              placeholder="Buscar organização ou digitar o CNPJ"
              onCreate={createOrganizationQuick}
              createLabel="Criar organização"
              createLabelFor={organizationCreateLabel}
              dashed={
                <>
                  <PlusCircle size={15} /> Vincular ou criar organização
                </>
              }
              onOpenValue={(i) => setEditing({ kind: "organization", id: i.id })}
              openTitle="Editar o cadastro da organização"
            />
          </Field>
          </>
        );
      case "outras_organizacoes":
        return (
          <>
          <CardOrganizationsField
            cardId={cardId}
            organizations={card.organizations}
            run={run}
            onOpen={(id) => setEditing({ kind: "organization", id })}
          />
          </>
        );
      case "secao:detalhes":
        return (
          <>
          <SectionLabel>Mais detalhes</SectionLabel>
          </>
        );
      case "responsavel":
        return (
          <>
          <Field label="Responsável">
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <UserSelect value={card.owner_id} onChange={(id) => void update({ ownerId: id })} />
              </div>
              {/* Usuários: administrador edita qualquer um; os demais, só o próprio cadastro. */}
              {card.owner_id && (me.role === "admin" || me.id === card.owner_id) && (
                <button
                  type="button"
                  title="Editar o cadastro do responsável"
                  onClick={() => setEditing({ kind: "user", id: card.owner_id! })}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-500 hover:text-brand-600 dark:border-gray-700"
                >
                  <Pencil size={15} />
                </button>
              )}
            </div>
          </Field>
          </>
        );
      case "tags":
        return (
          <>
          <Field label="Tags">
            <TagPicker entity={text.kind} value={card.tags.map((t) => t.id)} onChange={(ids) => void update({ tagIds: ids })} />
          </Field>
          </>
        );
      default:
        return null;
    }
  };
  const items: ItemDraft[] = card.items.map((i) => ({
    id: i.id,
    productId: i.product_id,
    description: i.description,
    quantity: i.quantity,
    unitPriceCents: i.unit_price_cents,
    discountCents: i.discount_cents,
    recurrence: i.recurrence,
  }));

  return (
    <Shell onClose={onClose} mode={mode} onToggleMode={onToggleMode} nav={nav} ticketNumber={card.kind === "ticket" ? card.ticket_number : null} cardId={card.id}>
      {/* Cabeçalho */}
      <div className={cn("flex items-start gap-3", onToggleMode ? "pr-60" : "pr-48")}>
        <input
          className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-theme-xl font-semibold text-gray-800 hover:border-gray-200 focus:border-brand-300 focus:outline-none dark:text-white/90"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== card.title && void update({ title })}
        />
        {card.title_ext && (
          <span className="mt-2 max-w-[40%] shrink-0 truncate text-theme-sm text-gray-500" title="Campos exibidos junto com o nome" data-title-ext>
            {card.title_ext}
          </span>
        )}
        {status && <TaBadge color={status.color} label={status.label} />}
      </div>
      <p className="mb-4 flex flex-wrap items-center gap-1 px-1 text-theme-xs text-gray-500">
        {onGoToCard ? (
          <button
            type="button"
            title="Mudar de funil"
            onClick={() => setPipelineAction("move")}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10"
          >
            {pipeline.name} <ArrowLeftRight size={12} />
          </button>
        ) : (
          pipeline.name
        )}
        <span>· criado em {formatDateTime(card.created_at)}</span>
      </p>

      {/* Etapas: clicar move o cartão */}
      <div className="mb-4 flex overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800">
        {stages.map((s, i) => {
          const reached = stages.findIndex((x) => x.id === card.stage_id) >= i;
          return (
            <button
              key={s.id}
              type="button"
              title={`Mover para ${s.name}`}
              onClick={() => s.id !== card.stage_id && void run(() => call("cards.move", { id: cardId, stageId: s.id }))}
              className={cn(
                "flex-1 truncate border-r border-white/40 px-2 py-1.5 text-theme-xs font-medium last:border-r-0",
                reached ? "text-white" : "bg-gray-50 text-gray-500 hover:bg-gray-100 dark:bg-white/5",
              )}
              style={reached ? { background: stageColor(s.color) } : undefined}
            >
              {s.name}
            </button>
          );
        })}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {card.status === "open" || card.status === "pending" ? (
          <>
            <TaButton
              className="!bg-success-600 !text-white !ring-0 hover:!bg-success-700"
              startIcon={pipeline.type === "comercial" ? <Trophy size={15} /> : <CheckCircle2 size={15} />}
              onClick={() =>
                void run(() => call("cards.setStatus", { id: cardId, status: "won" })).then(async (ok) => {
                  // Ganho com valor e Gestão Financeira conectada: oferece lançar a receita.
                  const gf = await loadGfSettings();
                  if (!ok || !card.value_cents || !((gf.gfId && gf.direct) || gf.package)) return;
                  setAskFinance(true);
                })
              }
            >
              {outcome.won}
            </TaButton>
            <TaButton variant="danger" startIcon={<XCircle size={15} />} onClick={() => setLostOpen(true)}>
              {outcome.lost}
            </TaButton>
            {card.status === "open" ? (
              <TaButton
                className="!bg-yellow-400 !text-yellow-950 !ring-0 hover:!bg-yellow-500"
                startIcon={<Hourglass size={15} />}
                title="Aguardando a sua avaliação para o desfecho final"
                data-card-pending
                onClick={() => void run(() => call("cards.setStatus", { id: cardId, status: "pending" }))}
              >
                {outcome.pending}
              </TaButton>
            ) : (
              <TaButton startIcon={<RotateCcw size={15} />} onClick={() => void run(() => call("cards.setStatus", { id: cardId, status: "open" }))}>
                Reabrir
              </TaButton>
            )}
          </>
        ) : (
          <TaButton startIcon={<RotateCcw size={15} />} onClick={() => void run(() => call("cards.setStatus", { id: cardId, status: "open" }))}>
            Reabrir
          </TaButton>
        )}
        <TaButton
          className="ml-auto"
          startIcon={<Sparkles size={15} />}
          onClick={() =>
            openCopilot({
              cardId,
              question: `Resuma ${card.kind === "deal" ? "este negócio" : card.kind === "ticket" ? "este ticket" : "esta etapa do projeto"} e sugira o próximo passo.`,
            })
          }
        >
          Perguntar ao Copiloto
        </TaButton>
        <AddToTodo cardId={cardId} />
        <TaButton variant="ghost" startIcon={<Receipt size={15} />} data-card-nfse title="Preparar a nota fiscal de serviço deste cartão" onClick={() => setNfseOpen(true)}>
          Nota fiscal
        </TaButton>
        <TaButton variant="ghost" startIcon={<CreditCard size={15} />} data-card-charge title="Gerar a cobrança (link de pagamento InfinitePay) deste cartão" onClick={() => setChargeOpen(true)}>
          Cobrança
        </TaButton>
        {showChatwoot && (
          <TaButton variant="ghost" startIcon={<MessageSquare size={15} />} data-card-chatwoot title="Abrir o ticket de ativação no Chatwoot com os dados deste cartão" onClick={() => setChatwootOpen(true)}>
            Ativação Chatwoot
          </TaButton>
        )}
        <CalendlyLinkButton cardId={cardId} pipelineId={card.pipeline_id} personId={card.person_id ?? null} />
        <TaButton variant="ghost" startIcon={<GitMerge size={15} />} data-card-merge title={`Juntar este ${text.noun} com outro duplicado`} onClick={() => setMerging(true)}>
          Mesclar
        </TaButton>
        {onGoToCard && (
          <TaButton variant="ghost" startIcon={<Copy size={15} />} onClick={() => setPipelineAction("clone")}>
            Clonar
          </TaButton>
        )}
        <TaButton
          variant="ghost"
          startIcon={card.archived_at ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          title={card.archived_at ? "Volta para o quadro" : "Sai do quadro, mas continua nos relatórios, na busca e na ficha do contato"}
          onClick={() => void run(() => call("cards.archive", { id: cardId, archived: !card.archived_at }))}
        >
          {card.archived_at ? "Desarquivar" : "Arquivar"}
        </TaButton>
        <TaButton
          variant="ghost"
          startIcon={<Trash2 size={15} />}
          onClick={() => void requestDelete()}
        >
          Excluir
        </TaButton>
      </div>
      {card.archived_at && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-warning-300 bg-warning-50 px-3 py-2 text-theme-sm text-warning-800 dark:border-warning-500/40 dark:bg-warning-500/10 dark:text-warning-300" data-archived>
          <Archive size={15} /> Arquivado em {formatDateTime(card.archived_at)}: não aparece no quadro (filtro “Arquivados” mostra).
        </p>
      )}
      {card.status !== "open" && (
        // Faixa do desfecho: verde (ganho/resolvido/concluído) ou vermelha (perdido/não…), com data e motivo.
        <div
          className={cn(
            "mb-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-theme-sm",
            card.status === "won"
              ? "border-success-200 bg-success-50 text-success-800"
              : card.status === "pending"
                ? "border-yellow-300 bg-yellow-50 text-yellow-900 dark:border-yellow-500/40 dark:bg-yellow-500/10 dark:text-yellow-200"
                : "border-error-200 bg-error-50 text-error-800",
          )}
        >
          <span
            className={cn(
              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white",
              card.status === "won" ? "bg-success-500" : card.status === "pending" ? "bg-yellow-400" : "bg-error-500",
            )}
          >
            {card.status === "won" ? <Check size={13} strokeWidth={3} /> : card.status === "pending" ? <Hourglass size={12} strokeWidth={2.5} /> : <X size={13} strokeWidth={3} />}
          </span>
          <span>
            <b>{outcome[card.status]}</b>
            {card.status === "pending" && ": aguardando a sua avaliação para definir o desfecho final."}
            {card.closed_at && ` em ${formatDateTime(card.closed_at)}`}
            {card.status === "lost" && card.loss_reason_name && (
              <span className="block">
                {outcome.lossReason}: {card.loss_reason_name}
              </span>
            )}
            {card.status === "lost" && card.loss_note && <span className="block">{card.loss_note}</span>}
          </span>
        </div>
      )}
      <ErrorText>{error}</ErrorText>

      {/* Colunas pela largura do próprio painel (não da janela): estreito, uma coluna só. */}
      <div className="grid gap-6 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] @6xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        {/* Dados */}
        <div>
          {detailItems.map((it, idx) => (
            <Fragment key={it.key}>{renderBlock(it.key, detailItems[idx - 1]?.key)}</Fragment>
          ))}
          {fields.some((f) => !f.hidden) && (
            <div className="flex flex-wrap items-center gap-3" data-save-custom>
              <TaButton size="sm" disabled={savingCustom} onClick={() => void saveCustom()}>
                Salvar campos personalizados
              </TaButton>
              {customMsg && (
                <span className={cn("text-theme-xs", customMsg.ok ? "text-success-600" : "text-error-600")} data-save-custom-msg>
                  {customMsg.text}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Atividade */}
        <div>
          <div className="mb-3 flex gap-1 rounded-lg bg-gray-100 p-1 dark:bg-white/5">
            {(
              [
                ["historico", "Histórico"],
                ["notas", "Notas"],
                ["tarefas", "Atividades"],
                ["documentos", "Documentos"],
                ["anotacoes", "Anotações"],
                ...(gfActive ? ([["financeiro", "Financeiro"]] as [Tab, string][]) : []),
              ] as [Tab, string][]
            ).map(([id, label]) => {
              const count = counts && { historico: counts.history, notas: counts.notes, tarefas: counts.activities, documentos: counts.documents, financeiro: counts.finance || null, anotacoes: null }[id];
              const overdue = id === "tarefas" ? (counts?.activitiesOverdue ?? 0) : 0;
              const unsaved = drafts.some((d) => d.tab === (id === "notas" ? "notas" : id === "tarefas" ? "tarefas" : id));
              return (
                <button
                  key={id}
                  type="button"
                  data-tab={id}
                  onClick={() => {
                    setTab(id);
                    setNoteFocus(null);
                  }}
                  className={cn(
                    "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-theme-sm font-medium",
                    tab === id ? "bg-white text-brand-600 shadow-theme-xs dark:bg-gray-900" : "text-gray-600 dark:text-gray-400",
                  )}
                >
                  {label}
                  {count != null && (
                    <span
                      className="min-w-5 rounded-full bg-success-500 px-1.5 text-center text-[11px] font-semibold leading-5 text-white"
                      title="Quantidade"
                      data-count
                    >
                      {count}
                    </span>
                  )}
                  {overdue > 0 && (
                    <span
                      className="min-w-5 rounded-full bg-error-500 px-1.5 text-center text-[11px] font-semibold leading-5 text-white"
                      title="Atividades atrasadas"
                      data-overdue
                    >
                      {overdue}
                    </span>
                  )}
                  {unsaved && <span className="h-2 w-2 rounded-full bg-warning-500" title="Há algo digitado e ainda não salvo nesta aba" data-unsaved-dot />}
                </button>
              );
            })}
          </div>
          {/* Notas e atividades ficam montadas (só escondidas) para não perder o que foi digitado ao trocar de aba. */}
          <div hidden={tab !== "notas"}>
            <NotesPanel
              entityType="deal"
              entityId={cardId}
              onChanged={() => {
                onChanged();
                recount();
              }}
              highlightId={noteFocus}
              onVoiceActivity={setVoiceTask}
              title={card.title}
            />
          </div>
          <div hidden={tab !== "tarefas"}>
            <TasksTab
              cardId={cardId}
              visible={tab === "tarefas"}
              minimized={tasksMin}
              onMinimizedChange={setTasksMin}
              onChanged={() => {
                onChanged();
                recount();
              }}
            />
          </div>
          {tab === "documentos" && <DocumentsPanel type="deal" id={cardId} onChanged={recount} />}
          {tab === "anotacoes" && <AnnotationsView embedded={{ dealId: cardId, dealTitle: card.title, pipelineId: card.pipeline_id }} />}
          {gfActive && tab === "financeiro" && (
            <FinanceTab
              key={financeKey}
              cardId={cardId}
              title={card.title}
              valueCents={card.value_cents}
              cardLabel={text.noun.charAt(0).toUpperCase() + text.noun.slice(1)}
              concluded={card.status === "won" ? outcome.won : null}
              items={card.items}
              autoLaunch={launchIncome}
              financeSkip={!!card.finance_skip}
              onFinanceSkip={(skip) => void run(() => call("finance.setSkip", { dealId: cardId, skip }))}
              onAutoLaunchDone={() => setLaunchIncome(false)}
              onSynced={recount}
            />
          )}
          {tab === "historico" && (
            <HistoryTab
              cardId={cardId}
              stageHistory={card.stageHistory}
              refreshKey={card.version}
              onOpen={(ref) => {
                if (ref.kind === "note") {
                  setNoteFocus(ref.id);
                  setTab("notas");
                } else if (ref.kind === "activity") setTaskOpen(ref.id);
                else setDocOpen(ref.id);
              }}
            />
          )}
        </div>
      </div>

      {taskOpen && (
        <TaskModal
          request={{ id: taskOpen }}
          minimized={openedTaskMin}
          onMinimizedChange={setOpenedTaskMin}
          onClose={() => {
            setTaskOpen(null);
            setOpenedTaskMin(false);
          }}
          onSaved={() => {
            setTaskOpen(null);
            setOpenedTaskMin(false);
            void load();
            onChanged();
          }}
        />
      )}
      {voiceTask && (
        <TaskModal
          request={{ dealId: cardId, voice: voiceTask }}
          onClose={() => setVoiceTask(null)}
          onSaved={() => {
            setVoiceTask(null);
            void load();
            onChanged();
          }}
        />
      )}
      {docOpen && <DocumentViewer documentId={docOpen} onClose={() => setDocOpen(null)} />}
      {leaveDialog}
      {nfseOpen && <NfseDialog cardId={cardId} onClose={() => setNfseOpen(false)} />}
      {chatwootOpen && (
        <ChatwootDialog
          cardId={cardId}
          onClose={() => setChatwootOpen(false)}
          onChanged={() => {
            void load();
            onChanged();
            recount();
          }}
        />
      )}
      {chargeOpen && (
        <ChargeDialog
          cardId={cardId}
          gfActive={gfActive}
          onClose={() => setChargeOpen(false)}
          onChanged={() => {
            onChanged();
            recount();
            if (tab === "financeiro") setFinanceKey((k) => k + 1);
          }}
          onLaunchFinance={(preset) => {
            setTab("financeiro");
            setLaunchIncome(preset);
          }}
        />
      )}
      {merging && (
        <MergeDialog
          entity="deal"
          aId={cardId}
          search={async (t) =>
            (await call("cards.search", { search: t }))
              .filter((c) => c.kind === card.kind && c.id !== cardId)
              .map((c) => ({ id: c.id, label: c.title, sublabel: `${c.pipeline_name}${c.person_name ? ` · ${c.person_name}` : ""}` }))
          }
          onClose={() => setMerging(false)}
          onMerged={(keepId) => {
            setMerging(false);
            onChanged();
            // Ficou o outro cartão: este deixou de existir; abre o que ficou.
            if (keepId !== cardId) {
              if (onGoToCardRaw) void call("cards.get", { id: keepId }).then((c) => c && onGoToCardRaw(c.pipeline_id, keepId));
              else onCloseRaw();
            } else void load();
          }}
        />
      )}
      {deleteBlock && (
        <DeleteBlockedDialog
          items={deleteBlock.blocked.map((b) => ({ ...b, title: card.title, archived: !!card.archived_at }))}
          freeCount={0}
          offlineReason={deleteBlock.offlineReason}
          onClose={() => setDeleteBlock(null)}
          onOpenFinance={
            gfActive
              ? () => {
                  setDeleteBlock(null);
                  setTab("financeiro");
                }
              : undefined
          }
          onArchive={() => void run(() => call("cards.archive", { id: cardId, archived: true })).then(() => setDeleteBlock(null))}
        />
      )}

      <ItemsEditor
        open={itemsOpen}
        items={items}
        onClose={() => setItemsOpen(false)}
        onSave={(list) => {
          setItemsOpen(false);
          void run(() => call("cards.setItems", { id: cardId, items: list }));
        }}
      />
      {editing?.kind === "person" && (
        <PersonFormModal
          personId={editing.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
            onChanged();
          }}
        />
      )}
      {editing?.kind === "organization" && (
        <OrganizationFormModal
          organizationId={editing.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
            onChanged();
          }}
        />
      )}
      {editing?.kind === "user" && users.some((u) => u.id === editing.id) && (
        <UserModal
          target={users.find((u) => u.id === editing.id)!}
          isAdmin={me.role === "admin"}
          isSelf={me.id === editing.id}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reloadUsers();
            void load();
            onChanged();
          }}
        />
      )}
      {pipelineAction && onGoToCard && (
        <ChangePipelineModal
          mode={pipelineAction}
          cardId={cardId}
          cardTitle={card.title}
          pipeline={pipeline}
          currentStage={stages.find((x) => x.id === card.stage_id)}
          pipelines={pipelines}
          onClose={() => setPipelineAction(null)}
          onDone={(pipelineId, id) => {
            setPipelineAction(null);
            onChanged();
            onGoToCard(pipelineId, id);
          }}
        />
      )}
      {askFinance && (
        <WinFinanceDialog
          outcome={outcome.won}
          valueCents={card.value_cents}
          hasItems={card.items.length > 0}
          onClose={() => setAskFinance(false)}
          onChoose={(choice) => {
            setAskFinance(false);
            if (choice === "skip") return void run(() => call("finance.setSkip", { dealId: cardId, skip: true }));
            if (card.finance_skip) void run(() => call("finance.setSkip", { dealId: cardId, skip: false }));
            setLaunchIncome(choice);
            setTab("financeiro");
          }}
        />
      )}
      <LostModal
        cardId={lostOpen ? cardId : null}
        type={pipeline.type}
        onClose={() => setLostOpen(false)}
        onDone={() => {
          setLostOpen(false);
          void load();
          onChanged();
        }}
      />
    </Shell>
  );
}

/** Resumo dos produtos/serviços logo abaixo do valor (clique abre o editor). */
function ItemsSummary({ items, onEdit }: { items: CardData["items"]; onEdit: () => void }) {
  const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800">
      <table className="w-full text-theme-xs">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50 text-left uppercase tracking-wide text-gray-400 dark:border-gray-800 dark:bg-white/5">
            <th className="px-2.5 py-2 font-semibold">Produto/serviço</th>
            <th className="px-2.5 py-2 text-right font-semibold">Qtd</th>
            <th className="px-2.5 py-2 text-right font-semibold">Preço unit.</th>
            <th className="px-2.5 py-2 text-right font-semibold">Desc.</th>
            <th className="px-2.5 py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr
              key={i.id}
              onClick={onEdit}
              className="cursor-pointer border-b border-gray-100 last:border-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"
            >
              <td className="px-2.5 py-2 text-gray-800 dark:text-white/90">
                {i.description}
                {i.recurrence !== "avulso" && <span className="ml-1 text-gray-400">({RECURRENCE_LABEL[i.recurrence as Recurrence] ?? i.recurrence})</span>}
              </td>
              <td className="px-2.5 py-2 text-right tabular-nums text-gray-700 dark:text-gray-300">{qty(i.quantity)}</td>
              <td className="px-2.5 py-2 text-right tabular-nums text-gray-700 dark:text-gray-300">{formatCents(i.unit_price_cents)}</td>
              <td className="px-2.5 py-2 text-right tabular-nums text-gray-700 dark:text-gray-300">{i.discount_cents ? formatCents(i.discount_cents) : "—"}</td>
              <td className="px-2.5 py-2 text-right font-medium tabular-nums text-gray-800 dark:text-white/90">{formatCents(i.total_cents)}</td>
            </tr>
          ))}
        </tbody>
        {items.length > 1 && (
          <tfoot>
            <tr className="border-t border-gray-200 bg-gray-50 font-semibold dark:border-gray-800 dark:bg-white/5">
              <td className="px-2.5 py-2 text-gray-700 dark:text-gray-300" colSpan={4}>
                Total
              </td>
              <td className="px-2.5 py-2 text-right tabular-nums text-gray-800 dark:text-white/90">
                {formatCents(items.reduce((a, i) => a + i.total_cents, 0))}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function Shell({
  children,
  onClose,
  mode,
  onToggleMode,
  ticketNumber,
  cardId,
  nav,
}: {
  children: React.ReactNode;
  onClose: () => void;
  mode: CardDetailMode;
  onToggleMode?: () => void;
  nav?: CardNav;
  /** Tickets (funil Operacional): "Ticket: 123" abaixo do X. */
  ticketNumber?: number | null;
  /** Para "Importado do Pipedrive ↗" abaixo do X. */
  cardId?: string;
}) {
  const buttons = (
    <div className="absolute right-5 top-5 flex flex-col items-end gap-1.5">
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => void openUnifiedAgenda()}
          title="Abrir a Agenda Unificada (Google e Outlook juntos)"
          data-unified-agenda
          className="flex h-8 items-center gap-1.5 rounded-lg bg-gray-100 px-2.5 text-theme-xs font-medium text-gray-600 hover:bg-gray-200 hover:text-brand-600 dark:bg-white/5 dark:text-gray-300"
        >
          <CalendarDays size={15} /> Agenda Unificada
        </button>
        {onToggleMode && (
          <button
            type="button"
            onClick={onToggleMode}
            title={mode === "full" ? "Voltar ao painel lateral" : "Abrir em tela cheia (no lugar do quadro)"}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-white/5"
          >
            {mode === "full" ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          title="Fechar"
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-white/5"
        >
          <X size={18} />
        </button>
      </div>
      {nav && <CardNavButtons nav={nav} />}
      {ticketNumber != null && (
        <span
          className="rounded-md bg-purple-50 px-2 py-0.5 text-theme-xs font-semibold text-purple-700 dark:bg-purple-500/10 dark:text-purple-300"
          data-ticket-number
        >
          Ticket: {ticketNumber}
        </span>
      )}
      {cardId && <ExternalOrigin localId={cardId} />}
    </div>
  );
  // Mesma estrutura nos dois modos (só muda o CSS): alternar painel lateral/tela cheia não remonta
  // o conteúdo, então o que foi digitado nas notas e atividades não se perde.
  const full = mode === "full";
  return (
    <div className={full ? "relative flex min-w-0 flex-1" : "fixed inset-0 z-[9999] flex justify-end"}>
      {!full && <div className="fixed inset-0 bg-gray-900/40" onClick={onClose} aria-hidden />}
      <div
        className={cn(
          "@container relative",
          full
            ? "min-w-0 flex-1 rounded-2xl border border-gray-200 bg-white p-6 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900"
            : "h-full w-full max-w-[1100px] overflow-y-auto bg-white p-6 shadow-theme-xl dark:bg-gray-900",
        )}
      >
        {buttons}
        {children}
      </div>
    </div>
  );
}

function TasksTab({
  cardId,
  visible,
  minimized,
  onMinimizedChange,
  onChanged,
}: {
  cardId: string;
  /** A aba continua montada quando escondida; ao voltar a ficar visível, relê a lista. */
  visible: boolean;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  onChanged: () => void;
}) {
  const [tasks, setTasks] = useState<ActivityListItem[]>([]);
  const [modal, setModal] = useState<TaskRequest | null>(null);
  const load = useCallback(() => call("activities.list", { dealId: cardId }).then(setTasks), [cardId]);
  useEffect(() => {
    if (visible) void load();
  }, [load, visible]);
  // Já há uma atividade em edição (minimizada): reabre ela em vez de começar outra e perder o que foi digitado.
  const open = (request: TaskRequest) => {
    if (modal) onMinimizedChange(false);
    else setModal(request);
  };
  const after = async () => {
    await load();
    onChanged();
  };
  return (
    <div>
      <TaButton variant="primary" startIcon={<PlusCircle size={15} />} onClick={() => open({ dealId: cardId })}>
        Nova atividade
      </TaButton>
      <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800">
        {tasks.map((t) => {
          const timing = taskTiming(t);
          const overdue = timing.tone === "danger";
          return (
            <li key={t.id} className="flex items-center gap-3 py-2">
              <button
                type="button"
                title={t.done ? "Reabrir" : "Concluir"}
                onClick={async () => {
                  await call("activities.setDone", { id: t.id, done: !t.done });
                  await after();
                }}
                className={t.done ? "text-success-600" : "text-gray-400 hover:text-success-600"}
              >
                {t.done ? <CheckCircle2 size={18} /> : <Circle size={18} />}
              </button>
              <span className="text-brand-500">
                <ActivityIcon name={t.type_icon} />
              </span>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open({ id: t.id })}>
                <p className={cn("truncate text-theme-sm", t.done ? "text-gray-400 line-through" : "text-gray-800 dark:text-white/90")}>
                  {t.title}
                  {t.title_ext && <span className="font-normal text-gray-500" data-name-ext> - {t.title_ext}</span>}
{t.series_id && <Repeat size={12} className="ml-1 inline align-[-1px] text-brand-500" aria-label="Recorrente" data-recurring />}
                </p>
                <p className={cn("text-theme-xs", overdue ? "text-error-600" : "text-gray-400")}>
                  {t.type_name} · {formatDateTime(t.due_at)} · {timing.label}
                  {t.owner_name && ` · ${t.owner_name}`}
                </p>
              </button>
              <TaskRowActions task={t} onDuplicate={() => setModal({ copyFrom: t.id, dealId: cardId })} onDeleted={() => void after()} />
            </li>
          );
        })}
        {tasks.length === 0 && <p className="py-2 text-theme-sm text-gray-400">Nenhuma atividade.</p>}
      </ul>
      {modal && (
        <TaskModal
          request={modal}
          minimized={minimized}
          onMinimizedChange={onMinimizedChange}
          onClose={() => {
            setModal(null);
            onMinimizedChange(false);
          }}
          onSaved={async () => {
            setModal(null);
            onMinimizedChange(false);
            await after();
          }}
        />
      )}
    </div>
  );
}

const REF_TITLE: Record<HistoryRef["kind"], string> = { note: "Abrir a nota", activity: "Abrir a atividade", document: "Abrir o documento" };

function HistoryTab({
  cardId,
  stageHistory,
  refreshKey,
  onOpen,
}: {
  cardId: string;
  stageHistory: CardData["stageHistory"];
  refreshKey: unknown;
  onOpen: (ref: HistoryRef) => void;
}) {
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  useEffect(() => {
    void call("cards.history", { id: cardId }).then(setEvents);
  }, [cardId, refreshKey]);
  return (
    <div>
      <SectionLabel className="mt-0">Etapas</SectionLabel>
      <ul className="mb-4 space-y-1 text-theme-sm">
        {stageHistory.map((h, i) => (
          <li key={i} className="flex justify-between text-gray-700 dark:text-gray-300">
            <span>{h.stage_name}</span>
            <span className="text-theme-xs text-gray-400">
              {formatDateTime(h.entered_at)}
              {h.left_at ? ` → ${formatDateTime(h.left_at)}` : " (atual)"}
            </span>
          </li>
        ))}
      </ul>
      <SectionLabel>Alterações</SectionLabel>
      <ol className="relative space-y-3 border-l border-gray-200 pl-4 dark:border-gray-800">
        {events.map((e, i) => (
          <li key={i} className="relative">
            <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500 dark:border-gray-900" />
            <p className="text-theme-xs text-gray-400">
              <span className="font-medium text-gray-700 dark:text-gray-300">{e.userName}</span> · {formatDateTime(e.at)}
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {e.lines.map((line, j) => {
                const ref = e.refs?.[j];
                return (
                  <li key={j} className="break-words text-theme-sm text-gray-700 dark:text-gray-300">
                    {ref ? (
                      <button
                        type="button"
                        title={REF_TITLE[ref.kind]}
                        className="text-left text-brand-600 hover:underline dark:text-brand-400"
                        onClick={() => onOpen(ref)}
                      >
                        {line}
                      </button>
                    ) : (
                      line
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
        {events.length === 0 && <li className="text-theme-sm text-gray-400">Nenhuma alteração registrada.</li>}
      </ol>
    </div>
  );
}

/** Ao ganhar/concluir um cartão com valor: registrar no financeiro? (spec 13) */
function WinFinanceDialog({
  outcome,
  valueCents,
  hasItems,
  onChoose,
  onClose,
}: {
  outcome: string;
  valueCents: number;
  hasItems: boolean;
  onChoose: (c: "card" | "custom" | "skip") => void;
  onClose: () => void;
}) {
  const opt = (c: "card" | "custom" | "skip", label: string, hint: string, primary = false) => (
    <button
      type="button"
      onClick={() => onChoose(c)}
      data-win-finance={c}
      className={cn(
        "block w-full rounded-xl border px-4 py-3 text-left",
        primary ? "border-success-300 bg-success-25 hover:bg-success-50 dark:bg-success-500/10" : "border-gray-200 hover:border-brand-300 hover:bg-brand-25 dark:border-gray-800 dark:hover:bg-white/5",
      )}
    >
      <span className="block text-theme-sm font-medium text-gray-800 dark:text-white/90">{label}</span>
      <span className="block text-theme-xs text-gray-500">{hint}</span>
    </button>
  );
  return (
    <TaModal isOpen onClose={onClose} title={`${outcome}! Registrar no financeiro?`} width="max-w-md">
      <p className="mb-3 text-theme-sm text-gray-600 dark:text-gray-400">
        Este cartão tem {hasItems ? "produtos/serviços somando" : "valor de"} <b>{formatCents(valueCents)}</b>. Quer lançar a receita na Gestão Financeira?
      </p>
      <div className="space-y-2" data-win-finance-dialog>
        {opt("card", `Sim, lançar ${formatCents(valueCents)}`, "Abre a receita já preenchida (com os produtos nas observações). Confira e salve.", true)}
        {opt("custom", "Lançar outro valor", "Quando vai receber só uma parte: abre a receita para você informar o valor.")}
        {opt("skip", "Não registrar no financeiro", "O valor do cartão não vai para a Gestão Financeira e o cartão sai dos avisos de receita a lançar. Dá para lançar avulso depois.")}
      </div>
      <div className="mt-3 text-right">
        <TaButton size="sm" variant="ghost" onClick={onClose}>
          Decidir depois
        </TaButton>
      </div>
    </TaModal>
  );
}

/** "Adicionar ao To Do": tarefa pessoal ligada a este cartão (e ao contato), no Meu Dia. */
function AddToTodo({ cardId }: { cardId: string }) {
  const [state, setState] = useState<"idle" | "done" | string>("idle");
  return (
    <TaButton
      variant="ghost"
      startIcon={state === "done" ? <Check size={15} /> : <ListTodo size={15} />}
      title={state === "idle" ? "Põe este cartão na sua lista do To Do (Meu Dia)" : state === "done" ? "Está no Meu Dia do To Do" : state}
      data-card-to-todo
      disabled={state === "done"}
      onClick={async () => {
        try {
          await call("todo.fromCard", { id: cardId });
          setState("done");
          window.dispatchEvent(new Event(TODO_CHANGED_EVENT));
        } catch (e) {
          setState(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      {state === "done" ? "No To Do" : "Adicionar ao To Do"}
    </TaButton>
  );
}
