// Modal de tarefa (spec 02, mockup): esquerda = concluir + nome + descrição,
// campos personalizados e anexos; direita = Tipo, Responsável, Início
// (duração/lembrete), Finalização (opcional), Vinculado a e Tags.
// Tipos de reunião podem criar o evento no Google Agenda / Outlook.
import { confirmActivityDelete } from "./confirmDelete";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Briefcase, Check, ChevronDown, Circle, Copy, ExternalLink, Link2, MessageCircle, Minus, Paperclip, Pencil, Trash2, User, Video, X } from "lucide-react";
import { TaButton, TaInput, TaModal, cn } from "@tailadmin";
import { call } from "../../rpc/client";
import type { Activity, ActivityType } from "../../db/activities";
import type { CustomField, CustomValue } from "../../db/customFields";
import { ActivityIcon } from "../../lib/activityIcons";
import { PROVIDER_LABEL } from "../../lib/calendar";
import {
  accountForPipeline,
  bookingLink,
  findDraftBooking,
  loadCalendly,
  newDraftKey,
  refreshCalendlyAccount,
  rememberCalendlyDraft,
  saveCalendly,
  type CalendlySettings,
} from "../../lib/calendly";
import type { CalendlyBooking } from "../../db/calendly";
import { useSession } from "../session";
import { Avatar } from "../ui/Avatar";
import { Combobox, type ComboItem } from "../ui/Combobox";
import { createPersonQuick, searchPersons } from "../cards/searchers";
import { PersonFormModal } from "../contacts/PersonFormModal";
import { CustomFieldsForm } from "../ui/CustomFieldsForm";
import { ErrorText, Field } from "../ui/form";
import { Popover } from "../ui/Popover";
import { EndPicker, WhenPicker } from "./WhenPicker";
import { TagPicker } from "../ui/TagPicker";
import { formatBytes, MAX_UPLOAD_BYTES } from "../../lib/files";
import { CONTACT_MAX_FILES, parseAttachments, type ContactAttachments } from "../../lib/notify/contactMessage";
import { DocumentsPanel } from "../documents/DocumentsPanel";
import { UploadModal } from "../documents/UploadModal";
import { errorText } from "../../lib/errors";
import { ACTIVE_CHANNELS, CHANNEL_LABEL, activeSettings, channelReady, loadNotifySettings, type Channel, type NotifySettings, type ReminderRule } from "../../lib/notify/settings";
import { formatDateTime } from "../../lib/format";
import { RemindersEditor } from "../ui/RemindersEditor";
import { ContactTemplateEditor } from "../ui/ContactTemplateEditor";
import { Switch } from "../ui/Switch";
import { UnsavedDialog, useDraft } from "../ui/unsaved";
import { LeadTimeInput } from "../ui/LeadTimeInput";
import { loadSenders, type WhatsAppSender } from "../../lib/whatsappSenders";
import { normalizeText } from "../../lib/search";
import type { VoiceActivity } from "../../lib/voiceActivity";
import { LinkedTextarea } from "../ui/LinkedTextarea";
import { RecurrenceEditor, ScopeDialog, type Scope } from "./RecurrenceEditor";
import { describeRule, type RecurrenceRule } from "../../lib/recurrence";
import { ListTodo, Repeat } from "lucide-react";
import { TODO_CHANGED_EVENT } from "../todo/useTodoBadge";

const KIND_LABEL = { deal: "Negócio", ticket: "Ticket", project: "Projeto" } as const;

export interface TaskRequest {
  /** Editar uma tarefa existente. */
  id?: string;
  dealId?: string;
  personId?: string;
  organizationId?: string;
  /** Já abre como reunião (popup do WhatsApp → "Agendar reunião"). */
  meeting?: boolean;
  /** Duplicar: abre uma atividade nova preenchida com tudo desta (sem repetir, sem anexos). */
  copyFrom?: string;
  /** Vem de uma tarefa do To Do ("Criar atividade no CRM"): título, descrição e dia já preenchidos. */
  fromTodo?: { title: string; description?: string | null; dueDate?: string | null };
  /** Botão "Agendar atividade" da nota: título (1ª linha) e descrição (o resto); tipo padrão Tarefa. */
  fromNote?: { title: string; description: string };
  /** Pedido por voz na nota do cartão: tipo, título, data/hora e lembrete do contato já preenchidos. */
  voice?: VoiceActivity;
}

// "Vinculado a": cartão (negócio, ticket, etapa de projeto) ou contato. O id
// leva o tipo na frente ("deal:…" / "person:…").
const dealItem = (id: string, label: string, sublabel?: string | null): ComboItem => ({ id: `deal:${id}`, label, sublabel, icon: <Briefcase size={14} className="shrink-0 text-gray-400" /> });
const personItem = (id: string, label: string, sublabel?: string | null): ComboItem => ({
  id: `person:${id}`,
  label,
  sublabel: sublabel ? `Contato · ${sublabel}` : "Contato",
  icon: <User size={14} className="shrink-0 text-gray-400" />,
});

export async function searchLinks(text: string): Promise<ComboItem[]> {
  const [cards, persons] = await Promise.all([call("cards.search", { search: text }), searchPersons(text)]);
  return [
    ...cards.map((c) => dealItem(c.id, c.title, `${KIND_LABEL[c.kind]} · ${c.pipeline_name}${c.person_name ? ` · ${c.person_name}` : ""}`)),
    ...persons.map((p) => personItem(p.id, p.label, p.sublabel)),
  ];
}

/** Contato novo pelo próprio campo (com o aviso de nome parecido já cadastrado). */
async function createLinkPerson(name: string): Promise<ComboItem> {
  const p = await createPersonQuick(name);
  return personItem(p.id, p.label);
}

function TypePicker({ types, value, onChange }: { types: ActivityType[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const current = types.find((t) => t.id === value);
  const list = types.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex h-10 w-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 text-left text-theme-sm shadow-theme-xs dark:border-gray-700 dark:bg-gray-900">
        {current && <ActivityIcon name={current.icon} className="text-brand-500" />}
        <span className="flex-1 text-gray-800 dark:text-white/90">{current?.name ?? "Tipo"}</span>
        <ChevronDown size={14} className="text-gray-400" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="w-full py-1">
        <div className="relative px-2 pb-1 pt-1">
          <TaInput autoFocus placeholder="Buscar tipo" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button type="button" className="absolute right-4 top-3.5 text-gray-400" onClick={() => setQ("")}>
              <X size={14} />
            </button>
          )}
        </div>
        {list.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              onChange(t.id);
              setOpen(false);
              setQ("");
            }}
            className={cn("flex w-full items-center gap-3 px-3.5 py-2 text-left text-theme-sm hover:bg-gray-50 dark:hover:bg-white/5", t.id === value ? "bg-brand-50 font-semibold dark:bg-brand-500/15" : "text-gray-700 dark:text-gray-300")}
          >
            <ActivityIcon name={t.icon} className="text-brand-500" />
            {t.name}
          </button>
        ))}
      </Popover>
    </div>
  );
}

export function TaskModal({
  request,
  onClose,
  onSaved,
  onCreated,
  minimized = false,
  onMinimizedChange,
}: {
  request: TaskRequest;
  onClose: () => void;
  onSaved: () => void;
  /** Atividade nova salva (devolve o id) — usado pelo To Do para ligar a tarefa. */
  onCreated?: (id: string) => void;
  /** Minimizada: some da frente (para consultar o cartão) mas o que foi digitado continua aqui. */
  minimized?: boolean;
  /** Se informado, mostra o botão Minimizar. */
  onMinimizedChange?: (minimized: boolean) => void;
}) {
  const { user, users, label } = useSession();
  const [types, setTypes] = useState<ActivityType[]>([]);
  // Duplicar: a atividade de origem (o que está salvo nela).
  const sourceId = request.id ?? request.copyFrom;
  const copying = !request.id && !!request.copyFrom;
  const [loaded, setLoaded] = useState(!sourceId);
  /** Contato e organização da origem (cópia sem cartão vinculado). */
  const [copyLinks, setCopyLinks] = useState<{ personId: string | null; organizationId: string | null }>({ personId: null, organizationId: null });
  /** Na tela de edição: abre a cópia no lugar. */
  const [duplicating, setDuplicating] = useState(false);
  const [existing, setExisting] = useState<Activity | null>(null);
  const voice = request.voice;
  const [title, setTitle] = useState(voice?.title ?? request.fromTodo?.title ?? request.fromNote?.title ?? "");
  const [description, setDescription] = useState(voice?.description ?? request.fromTodo?.description ?? request.fromNote?.description ?? "");
  const [inTodo, setInTodo] = useState<string | null>(null);
  /** Já digitou algo: o carregamento (que pode chegar depois) não apaga o título/descrição. */
  const typed = useRef(false);
  const [done, setDone] = useState(false);
  const [typeId, setTypeId] = useState("");
  const [ownerId, setOwnerId] = useState<string | null>(user.id);
  const [when, setWhen] = useState(() => {
    if (voice) return new Date(voice.when);
    const d = new Date();
    d.setSeconds(0, 0);
    // Da tarefa do To Do com vencimento em outro dia: começa às 09:00 desse dia.
    const due = request.fromTodo?.dueDate;
    if (due && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
      const [y, m, dd] = due.split("-").map(Number);
      const day = new Date(y!, m! - 1, dd!, 9, 0, 0, 0);
      if (day.toDateString() !== d.toDateString()) return day;
    }
    return d;
  });
  const [endAt, setEndAt] = useState<Date | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  /** Arquivos escolhidos antes de salvar uma tarefa nova. */
  const [pending, setPending] = useState<File[]>([]);
  const [uploadAfter, setUploadAfter] = useState<{ taskId: string; files: File[] } | null>(null);
  const [duration, setDuration] = useState(voice?.durationMin ?? 5);
  const [reminders, setReminders] = useState<ReminderRule[]>([]);
  const [notify, setNotify] = useState<NotifySettings | null>(null);
  const [deliveries, setDeliveries] = useState<Awaited<ReturnType<typeof call<"notifications.forActivity">>>>([]);
  const [link, setLink] = useState<ComboItem | null>(null);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [values, setValues] = useState<Record<string, CustomValue>>({});
  // Agendamento pelo Calendly (spec 18): o contato escolhe o horário e a reunião volta para esta atividade.
  const [calendly, setCalendly] = useState<CalendlySettings | null>(null);
  const [calOn, setCalOn] = useState(false);
  const [calAccount, setCalAccount] = useState("");
  const [calType, setCalType] = useState("");
  const [fromCalendly, setFromCalendly] = useState(false);
  /** Chave do link aberto, quando foi aberto e o agendamento achado. */
  const [calDraft, setCalDraft] = useState<string | null>(null);
  const [calSince, setCalSince] = useState("");
  const [calBooking, setCalBooking] = useState<CalendlyBooking | null>(null);
  const [calMsg, setCalMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Recorrência: a regra (null = não repete), a série da atividade aberta e a pergunta "só esta / próximas / todas".
  const [recurrence, setRecurrence] = useState<RecurrenceRule | null>(null);
  const [series, setSeries] = useState<{ id: string; rule: RecurrenceRule; startAt: string; index: number } | null>(null);
  const [askScope, setAskScope] = useState<"save" | "delete" | null>(null);
  // Lembrete para o contato por WhatsApp (0.2.69).
  const [meetingUrl, setMeetingUrl] = useState("");
  const [contactOn, setContactOn] = useState(false);
  const [contact, setContact] = useState<{ personId: string; minutesBefore: number; template: string; senderId: string | null; attachments: ContactAttachments }>({
    personId: "",
    minutesBefore: 60,
    template: "",
    senderId: null,
    attachments: null,
  });
  // Documentos da atividade (para escolher o que vai junto no lembrete do contato).
  const [actDocs, setActDocs] = useState<{ id: string; name: string }[]>([]);
  const [docsRev, setDocsRev] = useState(0);
  const [contactCtx, setContactCtx] = useState<Awaited<ReturnType<typeof call<"contactMessages.context">>> | null>(null);
  const [autoSenders, setAutoSenders] = useState<WhatsAppSender[]>([]);
  // Cadastro do contato aberto daqui (completar celular, e-mail…); ao salvar, os dados entram na atividade.
  const [editPersonId, setEditPersonId] = useState<string | null>(null);
  const [contactRev, setContactRev] = useState(0);

  useEffect(() => {
    void call("activityTypes.list", {}).then((list) => {
      setTypes(list);
      const preferred = (voice?.typeId ? list.find((t) => t.id === voice.typeId) : undefined) ?? (request.meeting ? list.find((t) => t.is_meeting) : list.find((t) => t.name === "Tarefa"));
      setTypeId((cur) => cur || (preferred ?? list[0])?.id || "");
      // Reunião pedida por voz sem duração dita: 60 min, como as outras reuniões.
      if (voice && voice.durationMin == null && preferred?.is_meeting) setDuration(60);
      if (request.meeting && !request.id) {
        setDuration(60);
        setWhen(() => {
          const d = new Date();
          d.setHours(d.getHours() + 1, 0, 0, 0);
          return d;
        });
      }
    });
    void loadNotifySettings(user.id).then((n) => {
      setNotify(activeSettings(n));
      if (!sourceId) setReminders(n.defaults);
      setContact((c) => (c.template ? c : { ...c, template: n.contact.template, minutesBefore: voice?.minutesBefore ?? n.contact.minutes, senderId: n.contact.senderId }));
    });
    void loadSenders(user.id).then((r) => setAutoSenders(r.senders.filter((x) => x.via === "zapi" || x.via === "web")));
    if (request.dealId) {
      void call("cards.get", { id: request.dealId }).then((c) => c && setLink(dealItem(c.id, c.title)));
    } else if (request.personId && !sourceId) {
      // Aberta na ficha do contato: já vem vinculada a ele.
      void call("persons.get", { id: request.personId }).then((p) => p && setLink(personItem(p.id, p.name)));
    }
    if (!sourceId) return;
    void call("activities.get", { id: sourceId }).then(async (a) => {
      if (!a) return;
      if (copying) setCopyLinks({ personId: a.person_id, organizationId: a.organization_id });
      else setExisting(a);
      if (!typed.current) {
        setTitle(a.title);
        setDescription(a.description ?? "");
      }
      setDone(copying ? false : !!a.done);
      setTypeId(a.type_id);
      setOwnerId(a.owner_id);
      setWhen(new Date(a.due_at));
      setEndAt(a.end_at ? new Date(a.end_at) : null);
      setTagIds(a.tagIds);
      setDuration(a.duration_min);
      setReminders(a.reminders);
      if (!copying) void call("notifications.forActivity", { id: a.id }).then(setDeliveries);
      // A cópia é avulsa: a recorrência da origem não vai junto (dá para ligar em Repetir).
      if (a.series_id && !copying) {
        const s = await call("activities.series", { id: a.id });
        if (s) {
          setSeries({ id: s.id, rule: s.rule, startAt: s.startAt, index: s.index });
          setRecurrence(s.rule);
        }
      }
      setValues(a.customValues);
      setMeetingUrl(a.meeting_url ?? "");
      if (a.deal_id) {
        const c = await call("cards.get", { id: a.deal_id });
        if (c) setLink(dealItem(c.id, c.title));
      } else if (a.person_id) {
        const p = await call("persons.get", { id: a.person_id });
        if (p) setLink(personItem(p.id, p.name));
      }
      setLoaded(true);
    });
    // Só recarrega quando muda a atividade/vínculo pedido: quem abre a janela costuma
    // passar o pedido como objeto novo a cada redesenho, e recarregar apagaria o que foi digitado.
  }, [request.id, request.copyFrom, request.dealId, request.personId]); // eslint-disable-line react-hooks/exhaustive-deps

  const type = types.find((t) => t.id === typeId);
  // Tarefa nova: o nome começa com o tipo ("Reunião ") para o usuário completar.
  // Trocar o tipo troca só esse começo; nome reescrito pelo usuário não muda.
  const titlePrefix = useRef("");
  useEffect(() => {
    if (sourceId || !type) return;
    const next = `${type.name} `;
    const prev = titlePrefix.current;
    setTitle((cur) => {
      if (!cur.trim() || cur.trim() === prev.trim()) return next;
      if (prev && cur.startsWith(prev)) return next + cur.slice(prev.length);
      return cur;
    });
    titlePrefix.current = next;
  }, [type, sourceId]);
  const linkDealId = link?.id.startsWith("deal:") ? link.id.slice(5) : null;
  // Campos da atividade: os de todos os funis + os do funil do cartão ligado.
  useEffect(() => {
    void call("customFields.list", { entity: "activity", dealId: linkDealId }).then(setFields);
  }, [linkDealId]);
  const linkPersonId = link?.id.startsWith("person:") ? link.id.slice(7) : null;

  const owner = useMemo(() => users.find((u) => u.id === ownerId), [users, ownerId]);

  // Quem pode receber o lembrete (contato da atividade e do cartão), empresa do funil e o lembrete salvo.
  const personForContact = linkPersonId ?? request.personId ?? existing?.person_id ?? copyLinks.personId ?? null;

  // Calendly: toggle + link; vale para atividade que ainda não veio de um agendamento do Calendly.
  useEffect(() => {
    void loadCalendly().then(setCalendly);
  }, []);
  useEffect(() => {
    if (!request.id) return;
    void call("integrations.refsOf", { id: request.id }).then((refs) => setFromCalendly(refs.some((r) => String(r.provider) === "calendly")));
  }, [request.id]);
  // Conta do funil do cartão vinculado (escolhida em Integrações → Calendly); senão a primeira.
  useEffect(() => {
    if (!calendly?.accounts.length) return;
    void (async () => {
      const pipelineId = linkDealId ? ((await call("cards.get", { id: linkDealId }))?.pipeline_id ?? null) : null;
      const acc = accountForPipeline(calendly, pipelineId)!;
      setCalAccount(acc.email);
      setCalType(acc.eventTypeUri ?? acc.eventTypes[0]?.uri ?? "");
    })();
  }, [calendly, linkDealId]);
  const canCalendly = loaded && !fromCalendly && !!calendly?.accounts.length;
  const calAcc = calendly?.accounts.find((a) => a.email === calAccount);
  const calLink = calAcc?.eventTypes.find((t) => t.uri === calType) ?? calAcc?.eventTypes[0] ?? null;
  /** Lead que vai preenchido no Calendly: o contato da atividade ou o do cartão. */
  async function calendlyPerson(): Promise<{ name: string; email: string | null; phone: string | null } | null> {
    const pid = personForContact ?? (linkDealId ? ((await call("cards.get", { id: linkDealId }))?.person_id ?? null) : null);
    if (!pid) return null;
    const p = await call("persons.get", { id: pid });
    return p ? { name: p.name, email: p.email ?? null, phone: p.phone ?? null } : null;
  }

  /** Abre o Calendly com o lead preenchido (nome, e-mail, celular) e passa a esperar o agendamento. */
  async function openCalendly() {
    if (!calendly || !calAcc || !calLink) return;
    setCalMsg(null);
    let link = calLink;
    // Link sem a posição da pergunta de celular (conta conectada antes da 0.2.100): atualiza agora.
    if (link.phoneParam === undefined) {
      try {
        const fresh = await refreshCalendlyAccount(calAcc);
        const next = { ...calendly, accounts: calendly.accounts.map((a) => (a.email === fresh.email ? fresh : a)) };
        await saveCalendly(next);
        setCalendly(next);
        link = fresh.eventTypes.find((t) => t.uri === link.uri) ?? link;
      } catch {
        /* abre sem o celular */
      }
    }
    const key = calDraft ?? newDraftKey();
    setCalDraft(key);
    setCalSince(new Date().toISOString());
    setCalBooking(null);
    const person = await calendlyPerson();
    void chrome.tabs.create({
      url: bookingLink(link.url, { name: person?.name, email: person?.email, phone: person?.phone, phoneParam: link.phoneParam, dealId: linkDealId, activityId: key }),
    });
  }

  // Espera o agendamento: a cada 5 s (e ao voltar para esta aba), por até 30 min.
  // Achou: início, duração e link da reunião vêm para a atividade.
  useEffect(() => {
    if (!calOn || !calDraft || !calAcc) return;
    if (calBooking?.joinUrl) return;
    let stop = false;
    const started = Date.now();
    const look = async () => {
      if (stop || Date.now() - started > 30 * 60_000) return;
      try {
        const b = await findDraftBooking(calAcc, calDraft, calSince);
        if (!b || stop) return;
        setCalBooking(b);
        setWhen(new Date(b.start));
        setDuration(Math.max(5, Math.round((new Date(b.end).getTime() - new Date(b.start).getTime()) / 60_000)));
        if (b.joinUrl) setMeetingUrl(b.joinUrl);
        setTitle((t) => t || `${b.eventName} — ${b.invitee.name}`);
      } catch (e) {
        setCalMsg(errorText(e));
      }
    };
    void look();
    const t = setInterval(() => void look(), 5000);
    window.addEventListener("focus", look);
    return () => {
      stop = true;
      clearInterval(t);
      window.removeEventListener("focus", look);
    };
  }, [calOn, calDraft, calSince, calAccount, calBooking?.joinUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loaded) return;
    void call("contactMessages.context", { activityId: sourceId ?? null, personId: personForContact, dealId: linkDealId }).then((c) => {
      // Cópia: o lembrete da origem vem preenchido, mas como novo (nunca "já enviado").
      setContactCtx(copying ? { ...c, current: null } : c);
      if (c.current) {
        setContactOn(true);
        setContact({
          personId: c.current.person_id,
          minutesBefore: c.current.minutes_before,
          template: c.current.template,
          senderId: c.current.sender_id,
          attachments: parseAttachments(c.current.attachments),
        });
      } else {
        // Pedido por voz: quem recebe é o contato dito no áudio (com celular), senão o primeiro com celular.
        const said = voice?.contactName ? normalizeText(voice.contactName) : "";
        const named = said ? c.recipients.find((r) => r.phone && (normalizeText(r.name).includes(said) || said.includes(normalizeText(r.name).split(" ")[0] ?? "-"))) : undefined;
        setContact((x) =>
          named ? { ...x, personId: named.id } : x.personId && c.recipients.some((r) => r.id === x.personId) ? x : { ...x, personId: c.recipients.find((r) => r.phone)?.id ?? c.recipients[0]?.id ?? "" },
        );
        if (voice?.whatsapp && c.recipients.some((r) => r.phone)) setContactOn(true);
      }
    });
  }, [loaded, link?.id, personForContact, sourceId, contactRev]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!request.id) return;
    void call("documents.forEntity", { type: "activity", id: request.id }).then((l) => setActDocs(l.map((d) => ({ id: d.id, name: d.name }))));
  }, [request.id, docsRev]);
  const contactSent = contactCtx?.current?.status === "sent";
  const recipient = contactCtx?.recipients.find((r) => r.id === contact.personId) ?? null;
  const withPhone = contactCtx?.recipients.filter((r) => r.phone) ?? [];

  // Rascunho: o que o usuário mexeu e ainda não salvou. Compara com o estado já carregado (sem contar o
  // que a tela preenche sozinha) e também registra qualquer digitação/seleção feita no formulário.
  const snap = JSON.stringify([
    title,
    description,
    done,
    typeId,
    ownerId,
    when.getTime(),
    endAt?.getTime() ?? null,
    tagIds,
    duration,
    reminders,
    values,
    meetingUrl,
    recurrence,
    pending.map((f) => `${f.name}:${f.size}`),
  ]);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  // Marca "mexeu" fora do evento de digitação: atualizar o aviso de rascunho no meio
  // do evento fazia o campo perder a primeira tecla digitada.
  const markTouched = () => {
    typed.current = true;
    if (!touched) startTransition(() => setTouched(true));
  };
  const [confirmClose, setConfirmClose] = useState(false);
  useEffect(() => {
    if (baseline !== null || !loaded || !types.length || !notify) return;
    const t = setTimeout(() => setBaseline(snap), 600);
    return () => clearTimeout(t);
  }, [baseline, loaded, types.length, notify, snap]);
  const dirty = touched || (baseline !== null && snap !== baseline);
  const draftLabel = request.id ? `Edição da atividade “${title.trim() || "sem nome"}”` : `Atividade nova${title.trim() ? ` “${title.trim()}”` : ""}`;
  useDraft(draftLabel, dirty, "tarefas");
  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  const ruleChanged = !!series && JSON.stringify(recurrence) !== JSON.stringify(series.rule);
  const dateChanged = !!existing && new Date(existing.due_at).getTime() !== when.getTime();

  /** Contato e organização a gravar conforme o "Vinculado a". */
  async function linkPeople(): Promise<{ personId?: string | null; organizationId?: string | null }> {
    // Cartão: o contato e a organização vêm dele (o banco herda).
    if (linkDealId) return {};
    // Contato: ele e a organização principal dele.
    if (linkPersonId) {
      // Mesmo contato da atividade (ou da original, na cópia): a organização dela fica.
      if (linkPersonId === existing?.person_id && !existing.deal_id) return { personId: linkPersonId };
      if (copying && linkPersonId === copyLinks.personId) return { personId: linkPersonId, organizationId: request.organizationId ?? copyLinks.organizationId };
      const p = await call("persons.get", { id: linkPersonId });
      const org = p?.organizations.find((o) => o.is_primary) ?? p?.organizations[0];
      return { personId: linkPersonId, organizationId: request.organizationId ?? org?.id ?? null };
    }
    // Sem vínculo: aberta na ficha da organização (ou cópia de uma) continua nela;
    // contato tirado do campo sai da atividade.
    const orgId = request.organizationId ?? copyLinks.organizationId;
    return {
      ...(existing?.person_id && !existing.deal_id ? { personId: null } : {}),
      ...(orgId ? { organizationId: orgId } : {}),
    };
  }

  async function save(scope?: Scope) {
    // Ocorrência de série: pergunta antes se vale para esta, as próximas ou todas.
    if (series && !scope) {
      if (!recurrence) {
        setError("Para parar de repetir, use “Encerrar série” (abaixo do campo Repetir).");
        return;
      }
      setAskScope("save");
      return;
    }
    setAskScope(null);
    setSaving(true);
    setError(null);
    const input = {
      title,
      description,
      typeId,
      ownerId,
      dueAt: when.toISOString(),
      endAt: endAt ? endAt.toISOString() : null,
      tagIds,
      durationMin: duration,
      reminders,
      done,
      dealId: linkDealId,
      ...(await linkPeople()),
      customValues: values,
      meetingUrl: meetingUrl.trim() || null,
    };
    if (contactOn && !contactSent) {
      if (!recipient?.phone) {
        setError("Para lembrar o contato pelo WhatsApp, escolha um contato com celular cadastrado.");
        setSaving(false);
        return;
      }
      if (!contact.senderId) {
        setError("Escolha por qual número o lembrete do contato vai sair (Z-API ou WhatsApp Web).");
        setSaving(false);
        return;
      }
    }
    const contactMessage = contactSent ? undefined : contactOn ? contact : contactCtx?.current ? null : undefined;
    if (endAt && endAt < when) {
      setError("A finalização não pode ser antes do início.");
      setSaving(false);
      return;
    }
    let id = request.id;
    try {
      if (id) {
        await call("activities.update", {
          id,
          patch: input,
          ...(contactMessage !== undefined ? { contactMessage } : {}),
          ...(series ? { scope: scope ?? "this", ...(ruleChanged ? { recurrence } : {}) } : recurrence ? { recurrence } : {}),
        });
      } else {
        id = await call("activities.create", { ...input, recurrence, ...(contactMessage ? { contactMessage } : {}) });
        onCreated?.(id);
      }
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
      return;
    }
    // Calendly: liga ao agendamento achado; senão, guarda a chave para ligar quando o lead marcar.
    if (canCalendly && calOn && calDraft && id) {
      try {
        if (calBooking) await call("calendly.link", { activityId: id, eventUri: calBooking.eventUri });
        else await rememberCalendlyDraft(calDraft, id);
      } catch {
        /* a leitura do Calendly liga depois */
      }
    }
    setSaving(false);
    // Arquivos escolhidos na tarefa nova: a janela Novo documento abre agora,
    // já vinculada à tarefa (e ao cartão, contato e organização dela).
    if (pending.length && id) setUploadAfter({ taskId: id, files: pending });
    else onSaved();
  }

  if (duplicating && request.id) {
    return <TaskModal request={{ copyFrom: request.id }} onClose={onClose} onSaved={onSaved} />;
  }

  const personEditor = editPersonId && (
    <PersonFormModal
      personId={editPersonId}
      onClose={() => setEditPersonId(null)}
      onSaved={async (id) => {
        setEditPersonId(null);
        // Nome e celular atualizados já valem aqui: no campo e no lembrete pelo WhatsApp.
        if (id === linkPersonId) {
          const p = await call("persons.get", { id });
          if (p) setLink(personItem(p.id, p.name));
        }
        setContactRev((n) => n + 1);
      }}
    />
  );

  if (uploadAfter) {
    return <UploadModal files={uploadAfter.files} context={{ type: "activity", id: uploadAfter.taskId }} onClose={onSaved} onSaved={onSaved} />;
  }

  return (
    <>
    <TaModal
      isOpen={!minimized}
      onClose={requestClose}
      title={request.id ? (series ? "Editar atividade recorrente" : "Editar atividade") : copying ? "Nova atividade (cópia)" : "Nova atividade"}
      width="max-w-3xl"
      headerExtra={
        onMinimizedChange && (
          <button
            type="button"
            onClick={() => onMinimizedChange(true)}
            title="Minimizar: continua com o que você digitou e libera o cartão para consulta"
            aria-label="Minimizar"
            data-task-minimize
            className="text-white/90 hover:text-white"
          >
            <Minus size={20} />
          </button>
        )
      }
    >
      {personEditor}
      <div
        onInputCapture={markTouched}
        onChangeCapture={markTouched}
      >
      {voice && !request.id && (
        <p className="mb-3 rounded-lg bg-brand-50 px-3 py-2 text-theme-xs text-brand-700 dark:bg-brand-500/10 dark:text-brand-300" data-voice-activity>
          Preenchida a partir da nota (áudio ou transcrição de reunião): confira o tipo, a data e a hora antes de salvar.
          {!voice.timeGiven && " A hora não foi dita no áudio: ficou 09:00."}
          {voice.whatsapp && contactCtx && !withPhone.length && " Foi pedido lembrete pelo WhatsApp, mas o contato do cartão não tem celular cadastrado."}
        </p>
      )}
      {askScope && (
        <ScopeDialog
          action={askScope}
          ruleChanged={askScope === "save" && ruleChanged}
          onClose={() => setAskScope(null)}
          onChoose={async (scope) => {
            if (askScope === "save") return void save(scope);
            setAskScope(null);
            await call("activities.delete", { id: request.id!, scope });
            onSaved();
          }}
        />
      )}
      {series && (
        <p className="-mt-2 mb-3 flex items-center gap-1.5 text-theme-xs text-brand-700 dark:text-brand-300" data-series-banner>
          <Repeat size={13} /> {describeRule(series.rule, new Date(series.startAt))}
        </p>
      )}
      {!loaded ? (
        <p className="text-theme-sm text-gray-500">Carregando…</p>
      ) : (
        <>
          <div className="grid gap-6 md:grid-cols-[1.3fr_1fr]">
            <div>
              <div className="flex items-start gap-3">
                <button type="button" title={done ? "Reabrir" : "Concluir"} onClick={() => setDone(!done)} className={cn("mt-1.5", done ? "text-success-600" : "text-gray-300 hover:text-success-500")}>
                  {done ? (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-success-500 text-white">
                      <Check size={13} />
                    </span>
                  ) : (
                    <Circle size={20} />
                  )}
                </button>
                {/* Título longo quebra em linhas (antes, o começo sumia na caixa de uma linha). */}
                <textarea
                  autoFocus={!request.id}
                  rows={1}
                  style={{ fieldSizing: "content" } as React.CSSProperties}
                  className={cn("w-full resize-none border-none bg-transparent text-lg font-medium leading-snug text-gray-800 outline-none placeholder:text-gray-400 dark:text-white/90", done && "line-through opacity-60")}
                  placeholder="Nome da atividade"
                  value={title}
                  onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, " "))}
                  onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                  data-task-title
                />
              </div>
              <LinkedTextarea
                className="ml-8 mt-2 min-h-[120px] w-[calc(100%-2rem)] resize-y border-none bg-transparent text-theme-sm text-gray-700 outline-none placeholder:text-gray-400 dark:text-gray-300"
                placeholder="Adicionar descrição…"
                value={description}
                onChange={setDescription}
              />
              {fields.some((f) => !f.hidden) && (
                <div className="ml-8">
                  <CustomFieldsForm fields={fields} values={values} onChange={setValues} />
                </div>
              )}
              <div className="ml-8 mt-3">
                {request.id ? <DocumentsPanel type="activity" id={request.id} compact onChanged={() => setDocsRev((n) => n + 1)} /> : <PendingFiles pending={pending} onPending={setPending} />}
              </div>
              {contactOn && (
                <div className="ml-8 mt-4 rounded-xl border border-success-200 bg-success-25 p-3 dark:border-success-500/30 dark:bg-success-500/5" data-contact-card>
                  <p className="mb-2 flex items-center gap-1.5 text-theme-sm font-semibold text-gray-800 dark:text-white/90">
                    <MessageCircle size={15} className="text-success-600" /> Mensagem para o contato
                  </p>
                  {contactCtx?.current && contactCtx.current.status !== "pending" && (
                    <p
                      className={cn(
                        "mb-2 rounded-lg px-2.5 py-1.5 text-theme-xs",
                        contactSent ? "bg-success-50 text-success-700" : "bg-error-50 text-error-700",
                      )}
                      data-contact-status
                    >
                      {contactSent
                        ? `Enviada em ${formatDateTime(contactCtx.current.sent_at!)}. Não pode mais ser alterada.`
                        : contactCtx.current.status === "canceled"
                          ? `Cancelada: ${contactCtx.current.error ?? ""}`
                          : `Não enviada: ${contactCtx.current.error ?? ""} Salve de novo para reagendar.`}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-theme-xs text-gray-500">
                      Para
                      <select
                        className="mt-1 h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-theme-sm dark:border-gray-700 dark:bg-gray-900"
                        value={contact.personId}
                        disabled={contactSent}
                        onChange={(e) => setContact({ ...contact, personId: e.target.value })}
                        aria-label="Contato que recebe"
                      >
                        {(contactCtx?.recipients ?? []).map((r) => (
                          <option key={r.id} value={r.id} disabled={!r.phone}>
                            {r.name} {r.phone ? `· ${r.phone}` : "(sem celular)"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="text-theme-xs text-gray-500">
                      Quando
                      <LeadTimeInput
                        value={contact.minutesBefore}
                        disabled={contactSent}
                        label="Quando enviar"
                        onChange={(m) => setContact({ ...contact, minutesBefore: m })}
                      />
                    </div>
                    <label className="col-span-2 text-theme-xs text-gray-500">
                      Link da reunião
                      <input
                        className="mt-1 h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-theme-sm dark:border-gray-700 dark:bg-gray-900"
                        placeholder="https://meet.google.com/… (opcional)"
                        value={meetingUrl}
                        disabled={contactSent}
                        onChange={(e) => setMeetingUrl(e.target.value)}
                        aria-label="Link da reunião"
                      />
                    </label>
                    <label className="col-span-2 text-theme-xs text-gray-500">
                      Enviar pelo número
                      <select
                        className="mt-1 h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-theme-sm dark:border-gray-700 dark:bg-gray-900"
                        value={contact.senderId ?? ""}
                        disabled={contactSent}
                        onChange={(e) => setContact({ ...contact, senderId: e.target.value || null })}
                        aria-label="Número de origem do lembrete"
                      >
                        <option value="">{autoSenders.length ? "Escolher…" : "Cadastre em Configurações → WhatsApp"}</option>
                        {autoSenders.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name} ({x.via === "zapi" ? "Z-API" : "WhatsApp Web"})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <p className="my-2 text-theme-xs text-gray-600 dark:text-gray-400" data-contact-when>
                    Envio: <b>{formatDateTime(new Date(when.getTime() - contact.minutesBefore * 60_000).toISOString())}</b>
                    {new Date(when.getTime() - contact.minutesBefore * 60_000) < new Date() && !contactSent && " (já passou: sai assim que salvar, se a atividade ainda não tiver começado)"}
                  </p>
                  <ContactTemplateEditor
                    value={contactSent ? (contactCtx?.current?.sent_text ?? contact.template) : contact.template}
                    disabled={contactSent}
                    onChange={(template) => setContact({ ...contact, template })}
                    now={new Date(when.getTime() - contact.minutesBefore * 60_000)}
                    vars={{
                      personName: recipient?.name ?? "contato",
                      start: when,
                      link: meetingUrl.trim() ? (/^https?:\/\//i.test(meetingUrl.trim()) ? meetingUrl.trim() : `https://${meetingUrl.trim()}`) : null,
                      activityTitle: title,
                      myName: owner?.name ?? user.name,
                      company: contactCtx?.company ?? null,
                    }}
                  />
                  <ContactAttachmentsPicker
                    value={contact.attachments}
                    onChange={(attachments) => setContact({ ...contact, attachments })}
                    docs={request.id ? actDocs : null}
                    pendingCount={pending.length}
                    disabled={contactSent}
                  />
                </div>
              )}
              {existing?.external_event_id && (
                <div className="ml-8 mt-3 rounded-lg bg-brand-25 p-3 text-theme-sm text-gray-700 dark:bg-brand-500/10 dark:text-gray-300">
                  Evento criado no {PROVIDER_LABEL[existing.external_provider === "microsoft" ? "microsoft" : "google"]}.
                  {existing.meeting_url && (
                    <a className="ml-1 inline-flex items-center gap-1 font-medium text-brand-600 hover:underline" href={existing.meeting_url} target="_blank" rel="noopener">
                      <Video size={14} /> Entrar na reunião
                    </a>
                  )}
                </div>
              )}
              <div className="ml-8 mt-5" data-task-link-block>
                <Field label="Vinculado a" hint="Opcional: negócio, ticket, etapa de projeto ou contato (o que não existe pode ser cadastrado aqui).">
                  <Combobox
                    value={link}
                    onChange={setLink}
                    search={searchLinks}
                    placeholder="Buscar negócio, ticket, projeto ou contato"
                    onCreate={createLinkPerson}
                    createLabel="Cadastrar contato"
                    onOpenValue={linkPersonId ? () => setEditPersonId(linkPersonId) : undefined}
                    openTitle="Abrir o cadastro do contato (celular, e-mail…)"
                  />
                </Field>
                <Field label="Tags">
                  <TagPicker entity="activity" value={tagIds} onChange={setTagIds} />
                </Field>

                {link && (
                  <p className="mt-1 flex items-center gap-1 text-theme-xs text-gray-500">
                    <Link2 size={12} />{" "}
                    {linkDealId ? "Contato e organização vêm do cartão vinculado." : "Vinculada ao contato (e à organização principal dele). Clique no nome para completar o cadastro."}
                  </p>
                )}
              </div>
            </div>

            <div>
              <Field label="Tipo">
                <TypePicker types={types} value={typeId} onChange={setTypeId} />
              </Field>
              <Field label="Responsável">
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-2.5">
                    <Avatar name={owner?.name} size={22} />
                  </span>
                  <select
                    className="h-10 w-full appearance-none rounded-lg border border-gray-300 bg-white pl-11 pr-8 text-theme-sm text-gray-800 shadow-theme-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
                    value={ownerId ?? ""}
                    onChange={(e) => setOwnerId(e.target.value || null)}
                  >
                    <option value="">Sem responsável</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {label(u)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} className="pointer-events-none absolute right-3 top-3 text-gray-400" />
                </div>
              </Field>
              {canCalendly && (
                <div className="mb-4 rounded-lg border border-gray-200 p-2.5 dark:border-gray-800" data-calendly-toggle>
                  <div className="flex items-center gap-2.5">
                    <Switch checked={calOn} onChange={setCalOn} />
                    <span className="min-w-0 flex-1 text-theme-sm font-medium text-gray-800 dark:text-white/90">Agendar pelo Calendly</span>
                  </div>
                  <p className="mt-1 text-theme-xs text-gray-500">Marque no Calendly; início, duração e link da reunião vêm para cá.</p>
                  {calOn && calendly && (
                    <div className="mt-2 space-y-2">
                      {calendly.accounts.length > 1 && (
                        <select
                          data-calendly-account
                          className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2 text-theme-sm dark:border-gray-700 dark:bg-gray-900"
                          value={calAccount}
                          onChange={(e) => {
                            const a = calendly.accounts.find((x) => x.email === e.target.value)!;
                            setCalAccount(a.email);
                            setCalType(a.eventTypeUri ?? a.eventTypes[0]?.uri ?? "");
                          }}
                        >
                          {calendly.accounts.map((a) => (
                            <option key={a.email} value={a.email}>
                              {a.email}
                            </option>
                          ))}
                        </select>
                      )}
                      <div className="flex gap-2">
                        <select
                          data-calendly-type
                          className="h-9 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2 text-theme-sm dark:border-gray-700 dark:bg-gray-900"
                          value={calLink?.uri ?? ""}
                          onChange={(e) => setCalType(e.target.value)}
                        >
                          {!calAcc?.eventTypes.length && <option value="">Nenhum link ativo nesta conta</option>}
                          {calAcc?.eventTypes.map((t) => (
                            <option key={t.uri} value={t.uri}>
                              {t.name} ({t.duration} min)
                            </option>
                          ))}
                        </select>
                        <TaButton size="sm" variant="primary" className="whitespace-nowrap" startIcon={<ExternalLink size={14} />} disabled={!calLink} onClick={() => void openCalendly()} data-calendly-open>
                          Abrir Calendly
                        </TaButton>
                      </div>
                    </div>
                  )}
                  {calOn && calBooking && (
                    <p className="mt-2 rounded-lg bg-success-50 px-2.5 py-1.5 text-theme-xs text-success-700 dark:bg-success-500/10" data-calendly-booked>
                      Agendado no Calendly:{" "}
                      {new Date(calBooking.start).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} ·{" "}
                      {Math.round((new Date(calBooking.end).getTime() - new Date(calBooking.start).getTime()) / 60_000)} min
                      {calBooking.joinUrl ? " · link da reunião preenchido" : " · link da reunião ainda não gerado (vem sozinho depois)"}. Clique em Salvar.
                    </p>
                  )}
                  {calOn && calDraft && !calBooking && (
                    <p className="mt-2 text-theme-xs text-gray-500" data-calendly-waiting>
                      Aguardando o agendamento no Calendly… Pode salvar antes: quando o lead marcar, o horário vem para esta atividade.
                    </p>
                  )}
                  {calMsg && <p className="mt-2 text-theme-xs text-error-600">{calMsg}</p>}
                </div>
              )}
              <Field label="Início">
                <WhenPicker
                  value={when}
                  duration={duration}
                  hideReminder
                  onChange={(v) => {
                    setWhen(v.when);
                    setDuration(v.duration);
                  }}
                />
              </Field>
              <Field label="Repetir" hint={series ? `Ocorrência ${series.index > 0 ? `nº ${series.index}` : "avulsa"} de uma série.` : undefined}>
                <RecurrenceEditor value={recurrence} start={series && !dateChanged ? new Date(series.startAt) : when} onChange={setRecurrence} />
                {series && (
                  <button
                    type="button"
                    className="mt-1.5 text-theme-xs text-brand-600 hover:underline"
                    data-end-series
                    onClick={async () => {
                      const today = new Date();
                      const def = `${String(today.getDate()).padStart(2, "0")}/${String(today.getMonth() + 1).padStart(2, "0")}/${today.getFullYear()}`;
                      const v = prompt("Encerrar a série em (dd/mm/aaaa): as ocorrências pendentes depois dessa data saem; as concluídas ficam.", def);
                      const m = v?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
                      if (!m) return;
                      const date = `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
                      try {
                        const n = await call("activities.endSeries", { id: request.id!, date });
                        alert(`Série encerrada em ${v}. ${n} ocorrência(s) pendente(s) depois dessa data saíram.`);
                        onSaved();
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    Encerrar série…
                  </button>
                )}
              </Field>
              <Field label="Lembretes">
                <RemindersEditor
                  value={reminders}
                  onChange={setReminders}
                  compact
                  ready={notify ? (Object.fromEntries(ACTIVE_CHANNELS.map((c) => [c, channelReady(notify, c)])) as Record<Channel, boolean>) : undefined}
                />
                {deliveries.length > 0 && <DeliveryLog list={deliveries} />}
                <div className="mt-3 rounded-lg border border-gray-200 p-2.5 dark:border-gray-800" data-contact-toggle>
                  <label className={cn("flex items-start gap-2.5 text-theme-sm text-gray-700 dark:text-gray-300", !withPhone.length && !contactOn && "opacity-60")}>
                    <Switch checked={contactOn} disabled={(!withPhone.length && !contactOn) || contactSent} onChange={setContactOn} />
                    <span>
                      Lembrar o contato pelo WhatsApp
                      <span className="block text-theme-xs text-gray-500">
                        {contactSent
                          ? "Lembrete já enviado."
                          : withPhone.length
                            ? "Envio automático antes do início, com o Chrome aberto (mesmo com o CRM fechado)."
                            : contactCtx?.recipients.length
                              ? `Cadastre o celular de ${contactCtx.recipients[0]!.name} para usar.`
                              : "Vincule um contato (ou um cartão com contato) para usar."}
                      </span>
                    </span>
                  </label>
                  {!contactSent && !withPhone.length && !!contactCtx?.recipients.length && (
                    <button
                      type="button"
                      data-contact-add-phone
                      onClick={() => setEditPersonId(contactCtx.recipients[0]!.id)}
                      className="mt-1.5 ml-12 text-theme-xs font-medium text-brand-600 hover:underline"
                    >
                      Cadastrar o celular de {contactCtx.recipients[0]!.name.split(/\s+/)[0]}
                    </button>
                  )}
                </div>
              </Field>
              <Field label="Finalização" hint="Opcional: sem ela, a atividade nunca fica atrasada.">
                <EndPicker value={endAt} start={when} onChange={setEndAt} />
              </Field>
            </div>
          </div>
          <ErrorText>{error}</ErrorText>
          {/* Rodapé fixo: Salvar e Cancelar sempre à vista, sem rolar a janela até o fim. */}
          <div
            className="sticky -bottom-5 z-10 -mx-5 -mb-5 mt-6 flex flex-wrap items-center gap-2 rounded-b-2xl border-t border-gray-100 bg-white/95 px-5 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95"
            data-task-footer
          >
            <TaButton variant="primary" size="md" disabled={saving || !title.trim()} onClick={() => void save()} data-task-save>
              Salvar
            </TaButton>
            <TaButton size="md" onClick={requestClose}>
              Cancelar
            </TaButton>
            {request.id && (
              <TaButton
                variant="ghost"
                className="ml-auto"
                startIcon={inTodo ? <Check size={15} /> : <ListTodo size={15} />}
                title="Põe esta atividade na sua lista do To Do (concluir num lado conclui no outro)"
                data-task-to-todo
                disabled={!!inTodo}
                onClick={async () => {
                  try {
                    const r = await call("todo.fromActivity", { id: request.id! });
                    setInTodo(r.created ? "Adicionada ao To Do" : "Já está no To Do");
                    window.dispatchEvent(new Event(TODO_CHANGED_EVENT));
                  } catch (e) {
                    setError(errorText(e));
                  }
                }}
              >
                {inTodo ?? "Adicionar ao To Do"}
              </TaButton>
            )}
            {request.id && (
              <TaButton
                variant="ghost"
                startIcon={<Copy size={15} />}
                title="Abre uma atividade nova igual a esta (como está salva), para você ajustar"
                data-task-duplicate
                onClick={() => setDuplicating(true)}
              >
                Duplicar
              </TaButton>
            )}
            {request.id && (
              <TaButton
                variant="ghost"
                startIcon={<Trash2 size={15} />}
                onClick={async () => {
                  if (series) return setAskScope("delete");
                  if (!(await confirmActivityDelete(request.id!))) return;
                  await call("activities.delete", { id: request.id! });
                  onSaved();
                }}
              >
                Excluir
              </TaButton>
            )}
          </div>
        </>
      )}
      </div>
    </TaModal>
    {minimized &&
      createPortal(
        <div
          className="fixed bottom-4 right-4 z-[99999] flex max-w-sm items-center gap-1 rounded-xl border border-warning-300 bg-warning-50 p-1 shadow-theme-lg dark:border-warning-500/40 dark:bg-gray-900"
          data-task-minimized
        >
          <button
            type="button"
            onClick={() => onMinimizedChange?.(false)}
            title="Reabrir a atividade"
            className="flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-theme-sm font-medium text-warning-800 hover:bg-warning-100 dark:text-warning-300 dark:hover:bg-white/5"
          >
            <Pencil size={14} className="shrink-0" />
            <span className="truncate">Atividade em edição: {title.trim() || "sem nome"}</span>
            <span className="shrink-0 text-theme-xs underline">Reabrir</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmClose(true)}
            title="Descartar"
            aria-label="Descartar a atividade em edição"
            className="rounded-lg p-2 text-gray-500 hover:bg-error-50 hover:text-error-600"
          >
            <X size={14} />
          </button>
        </div>,
        document.body,
      )}
    {confirmClose && (
      <UnsavedDialog
        items={[{ key: "this", scope: "this", label: draftLabel }]}
        confirmLabel="Descartar atividade"
        onStay={() => {
          setConfirmClose(false);
          onMinimizedChange?.(false);
        }}
        onDiscard={onClose}
      />
    )}
    </>
  );
}

const KIND_TEXT = { reminder: "Lembrete", overdue: "Atraso", digest: "Resumo", missed: "Resumo" } as const;

/** Histórico de envio dos avisos desta atividade. */
function DeliveryLog({ list }: { list: { channel: Channel; kind: keyof typeof KIND_TEXT; status: string; sent_at: string | null; last_error: string | null; updated_at: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2" data-delivery-log>
      <button type="button" className="text-theme-xs text-gray-500 hover:underline" onClick={() => setOpen((o) => !o)}>
        {open ? "Ocultar" : "Ver"} avisos enviados ({list.length})
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 text-theme-xs">
          {list.map((d, i) => (
            <li key={i} className={d.status === "sent" ? "text-gray-600 dark:text-gray-400" : "text-error-600"}>
              {KIND_TEXT[d.kind]} · {CHANNEL_LABEL[d.channel]} · {d.status === "sent" ? `enviado ${formatDateTime(d.sent_at ?? d.updated_at)}` : `falhou: ${d.last_error ?? "erro"}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Tarefa nova: arquivos escolhidos agora viram documentos logo depois de salvar. */
/**
 * Anexos do lembrete do contato: na atividade já salva, marca os documentos
 * dela; na nova, "enviar junto os arquivos anexados" (todos os da atividade).
 */
function ContactAttachmentsPicker({
  value,
  onChange,
  docs,
  pendingCount,
  disabled,
}: {
  value: ContactAttachments;
  onChange: (v: ContactAttachments) => void;
  /** null = atividade nova (ainda sem documentos salvos). */
  docs: { id: string; name: string }[] | null;
  pendingCount: number;
  disabled?: boolean;
}) {
  const chosen = value === "all" ? (docs ?? []).map((d) => d.id).slice(0, CONTACT_MAX_FILES) : (value ?? []);
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    onChange(next.length ? next : null);
  };
  return (
    <div className="mt-3" data-contact-attachments>
      <p className="mb-1 flex items-center gap-1.5 text-theme-xs font-semibold text-gray-600 dark:text-gray-300">
        <Paperclip size={13} /> Enviar junto
      </p>
      {docs === null ? (
        <label className={cn("flex items-center gap-2 text-theme-xs", pendingCount ? "text-gray-700 dark:text-gray-300" : "text-gray-400")}>
          <input
            type="checkbox"
            className="accent-success-600"
            checked={value === "all"}
            disabled={disabled || (!pendingCount && value !== "all")}
            onChange={(e) => onChange(e.target.checked ? "all" : null)}
            data-contact-attach-all
          />
          {pendingCount
            ? `Os ${pendingCount === 1 ? "arquivo anexado" : `${pendingCount} arquivos anexados`} acima, em Documentos`
            : "Anexe arquivos em Documentos (acima) para enviar junto com a mensagem."}
        </label>
      ) : docs.length === 0 ? (
        <p className="text-theme-xs text-gray-400">Anexe documentos em Documentos (acima) para enviar junto com a mensagem.</p>
      ) : (
        <ul className="space-y-1">
          {docs.map((d) => {
            const on = chosen.includes(d.id);
            return (
              <li key={d.id}>
                <label className="flex items-center gap-2 text-theme-xs text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    className="accent-success-600"
                    checked={on}
                    disabled={disabled || (!on && chosen.length >= CONTACT_MAX_FILES)}
                    onChange={() => toggle(d.id)}
                    data-contact-attach={d.id}
                  />
                  <span className="truncate">{d.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {(value === "all" || (value?.length ?? 0) > 0) && (
        <p className="mt-1 text-theme-xs text-gray-500">O 1º arquivo leva a mensagem como legenda; os outros vão logo em seguida (até {CONTACT_MAX_FILES}).</p>
      )}
    </div>
  );
}

function PendingFiles({ pending, onPending }: { pending: File[]; onPending: (f: File[]) => void }) {
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const add = (files: File[]) => {
    setError(null);
    const big = files.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (big) return setError(`"${big.name}" passa de 25 MB.`);
    onPending([...pending, ...files]);
  };
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-theme-xs font-semibold uppercase tracking-wide text-gray-400">Documentos</span>
        <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-1 text-theme-xs font-medium text-brand-600 hover:underline">
          <Paperclip size={13} /> Anexar documentos
        </button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) add(files);
        }}
      />
      <ul className="space-y-1">
        {pending.map((f, i) => (
          <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-2.5 py-1.5 text-theme-xs dark:border-gray-700">
            <Paperclip size={13} className="text-gray-400" />
            <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-gray-300">{f.name}</span>
            <span className="text-gray-400">{formatBytes(f.size)} · nome e classificação ao salvar</span>
            <button type="button" title="Remover" className="text-gray-400 hover:text-error-600" onClick={() => onPending(pending.filter((_, j) => j !== i))}>
              <X size={14} />
            </button>
          </li>
        ))}
        {pending.length === 0 && <li className="text-theme-xs text-gray-400">Nenhum documento.</li>}
      </ul>
      {error && <p className="mt-1 text-theme-xs text-error-600">{error}</p>}
    </div>
  );
}
