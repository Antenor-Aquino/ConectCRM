import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Sparkles, CalendarDays, Trash2, CircleCheck, Filter, ListTodo, FolderArchive, LineChart, Settings, StickyNote, User, Workflow } from "lucide-react";
import { AppLayout, TopNavBar, cn, type TopNavItem } from "@tailadmin";
import { call, DATA_CHANGED_EVENT, exportDatabase, systemCall, TRASH_EVENT } from "../rpc/client";
import { checkAutoBackup, type AutoBackupCheck } from "../lib/autoBackup";
import { checkBackupCleanup, type CleanupCheck } from "../lib/backupCleanup";
import { BackupCleanupModal } from "./components/BackupCleanupModal";
import { BackupOverlay } from "./components/BackupOverlay";
import { checkDocumentExpiry, deleteOrphans } from "../lib/documentFiles";
import { checkDocBackup, type DocBackupCheck } from "../lib/docBackup";
import type { OpenCardMessage } from "../rpc/protocol";
import type { DbEnv } from "../lib/environment";
import type { Pipeline, PipelineType } from "../db/pipelines";
import type { QuickCreateOption } from "../lib/quickCreate";
import { funnelCategories } from "../lib/cardTypes";
import { CardFormModal, type CardFormRequest } from "./cards/CardFormModal";
import { AutoBackupPermissionModal, DocBackupPermissionModal } from "./components/AutoBackupPermissionModal";
import { ComingSoonModal } from "./components/ComingSoonModal";
import { COPILOT_EVENT, CopilotPanel, type CopilotRequest } from "./copilot/CopilotPanel";
import { EnvironmentSwitch } from "./components/EnvironmentSwitch";
import { NotificationBell } from "./components/NotificationBell";
import { FirstRunSetup } from "./components/FirstRunSetup";
import { FunnelsView } from "./components/FunnelsView";
import { QuickCreateMenu } from "./components/QuickCreateMenu";
import { UserSwitcher } from "./components/UserSwitcher";
import { LicenseGate } from "./license/LicenseGate";
import { LockScreen } from "./components/LockScreen";
import { DocumentNavProvider, type DocumentNav } from "./documents/docUi";
import { GedView } from "./documents/GedView";
import { ReportsView } from "./reports/ReportsView";
import { SettingsView, type Section as SettingsSection } from "./settings/SettingsView";
import { TrashView } from "./trash/TrashView";
import { TrashToaster } from "./components/TrashToaster";
import { OrganizationDetail } from "./contacts/OrganizationDetail";
import { OrganizationFormModal } from "./contacts/OrganizationFormModal";
import { OrganizationsView } from "./contacts/OrganizationsView";
import { PersonDetail } from "./contacts/PersonDetail";
import { PersonFormModal } from "./contacts/PersonFormModal";
import { PersonsView } from "./contacts/PersonsView";
import { TaskModal } from "./tasks/TaskModal";
import { TasksView } from "./tasks/TasksView";
import { TodoView } from "./todo/TodoView";
import { firstVisibleTab, MENUS_CHANGED_EVENT, type MenuId } from "../lib/menus";
import type { NotificationLink } from "../lib/notifications";
import { AnnotationsView } from "./annotations/AnnotationsView";
import { SessionProvider, useSession } from "./session";
import { useLeaveGuard } from "./ui/unsaved";
import { listDrafts } from "../lib/drafts";
import { errorText } from "../lib/errors";
import { GlobalSearch } from "./components/GlobalSearch";
import { MOVE_ASSISTANT_EVENT, MoveAssistant } from "./components/MoveAssistant";
import { DocumentViewer } from "./documents/DocumentViewer";
import { useTodoBadge } from "./todo/useTodoBadge";

// Menu principal (spec 01, seção 1).
const NAV: TopNavItem[] = [
  { id: "funis", label: "Funis", icon: <Filter /> },
  { id: "tarefas", label: "Atividades", icon: <CircleCheck /> },
  { id: "todo", label: "To Do", icon: <ListTodo /> },
  { id: "anotacoes", label: "Anotações", icon: <StickyNote /> },
  { id: "contatos", label: "Contatos", icon: <User /> },
  { id: "organizacoes", label: "Organizações", icon: <Building2 /> },
  { id: "ged", label: "GED", icon: <FolderArchive /> },
  { id: "relatorios", label: "Relatórios", icon: <LineChart /> },
];
// Configurações fica no ícone de engrenagem, à direita (abre espaço para o GED).
const SETTINGS_ITEM: TopNavItem = { id: "configuracoes", label: "Configurações", icon: <Settings /> };

const TYPE_BY_OPTION: Partial<Record<QuickCreateOption["id"], PipelineType>> = { negocio: "comercial", ticket: "operacional", projeto: "projeto" };

const SELECTED_KEY = "conectcrm-selected-pipeline";

export function App() {
  return (
    <LicenseGate>
      <SessionProvider
        setup={(done) => <FirstRunSetup onDone={done} />}
        locked={(user, s) => (
          <LockScreen user={user} users={s.users} onUnlock={(id) => void s.unlock(id)} onSwitch={(id) => void s.switchUser(id)} />
        )}
      >
        <Main />
      </SessionProvider>
    </LicenseGate>
  );
}

function Main() {
  const { user } = useSession();
  // #ged?... (filtros do GED na URL) abre direto no GED.
  const [tab, setTabState] = useState(() => (location.hash.startsWith("#ged") ? "ged" : "funis"));
  // Trocar de tela (ou de cartão/funil) com algo digitado e não salvo pergunta antes; fechar o navegador também.
  const nav = useLeaveGuard();
  const goTab = (t: string) => {
    setTabState(t);
    if (t !== "ged" && location.hash) history.replaceState(null, "", `${location.pathname}${location.search}`);
  };
  const setTab = (t: string) => (t === tab ? goTab(t) : nav.guard(() => goTab(t)));
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!listDrafts().length) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
  /** Tarefa aberta a partir de um vínculo de documento. */
  const [taskOpen, setTaskOpen] = useState<string | null>(null);
  // Documento aberto pela pesquisa geral.
  const [docOpen, setDocOpen] = useState<string | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [activeTypes, setActiveTypes] = useState<PipelineType[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(SELECTED_KEY);
    } catch {
      return null;
    }
  });
  const [refreshKey, setRefreshKey] = useState(0);
  const [cardForm, setCardForm] = useState<CardFormRequest | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comingSoon, setComingSoon] = useState<string | null>(null);
  // Copiloto: painel lateral; pedidos de outras telas chegam por evento.
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotRequest, setCopilotRequest] = useState<CopilotRequest | null>(null);
  useEffect(() => {
    const onAsk = (e: Event) => {
      setCopilotRequest((e as CustomEvent<CopilotRequest>).detail);
      setCopilotOpen(true);
    };
    window.addEventListener(COPILOT_EVENT, onAsk);
    return () => window.removeEventListener(COPILOT_EVENT, onAsk);
  }, []);
  const [personOpen, setPersonOpen] = useState<string | null>(null);
  const [orgOpen, setOrgOpen] = useState<string | null>(null);
  const [newPerson, setNewPerson] = useState(false);
  const [newOrg, setNewOrg] = useState(false);
  const [contactsKey, setContactsKey] = useState(0);
  const [newTask, setNewTask] = useState(false);
  const [tasksKey, setTasksKey] = useState(0);
  const [tasksMode, setTasksMode] = useState<"lista" | "calendario">("lista");
  // Clique na notificação de lembrete: ?tarefa=<id> abre a tarefa.
  const [taskFromUrl, setTaskFromUrl] = useState<string | null>(() => new URLSearchParams(location.search).get("tarefa"));
  useEffect(() => {
    if (taskFromUrl) setTab("tarefas");
  }, [taskFromUrl]);
  // Clique no lembrete do To Do: ?todo=<id> abre a tarefa no To Do.
  const [todoFromUrl, setTodoFromUrl] = useState<string | null>(() => new URLSearchParams(location.search).get("todo"));
  // Aviso do lembrete de uma anotação (?anotacao=<id>).
  const [annotationFromUrl, setAnnotationFromUrl] = useState<string | null>(() => new URLSearchParams(location.search).get("anotacao"));
  useEffect(() => {
    if (todoFromUrl) setTab("todo");
    if (annotationFromUrl) setTab("anotacoes");
  }, [todoFromUrl]);
  const todoBadge = useTodoBadge();
  // Configurações → Menus: o que o administrador desligou (para todos).
  const [hiddenMenus, setHiddenMenus] = useState<MenuId[]>([]);
  useEffect(() => {
    const load = () => void call("menus.hidden").then(setHiddenMenus).catch(() => undefined);
    load();
    window.addEventListener(MENUS_CHANGED_EVENT, load);
    return () => window.removeEventListener(MENUS_CHANGED_EVENT, load);
  }, []);
  const shown = (id: MenuId) => !hiddenMenus.includes(id);
  // A tela aberta foi desligada: vai para a primeira que sobrou.
  useEffect(() => {
    if ((hiddenMenus as string[]).includes(tab)) goTab(firstVisibleTab(hiddenMenus));
  }, [hiddenMenus, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const navItems = useMemo(
    () => NAV.filter((i) => !(hiddenMenus as string[]).includes(i.id)).map((i) => (i.id === "todo" ? { ...i, badge: todoBadge } : i)),
    [todoBadge, hiddenMenus],
  );
  const contactsChanged = () => setContactsKey((k) => k + 1);
  // Popup do WhatsApp → "Abrir no CRM": ?negocio=<id> abre o cartão no funil dele.
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("negocio");
    if (!id) return;
    void call("cards.get", { id }).then((c) => c && openCardFrom(c.pipeline_id, c.id));
  }, []);
  // Aviso do Radar etc. que leva a uma seção de Configurações: ?config=<seção>.
  useEffect(() => {
    const sec = new URLSearchParams(location.search).get("config");
    if (!sec) return;
    setSettingsSection(sec as SettingsSection);
    goTab("configuracoes");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Popup → "Abrir no CRM" com esta aba já aberta: abre o cartão aqui (sem nova aba).
  const openCardRef = useRef<(pipelineId: string, cardId: string) => void>(() => {});
  useEffect(() => {
    let myTab: number | undefined;
    void chrome.tabs.getCurrent().then((t) => (myTab = t?.id));
    const onMsg = (msg: OpenCardMessage, _s: chrome.runtime.MessageSender, sendResponse: (ok: boolean) => void) => {
      if (msg?.target !== "dashboard" || msg.kind !== "open-card" || msg.tabId !== myTab) return false;
      void call("cards.get", { id: msg.cardId }).then((c) => {
        if (c) openCardRef.current(c.pipeline_id, c.id);
        sendResponse(!!c);
      });
      return true;
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, []);

  // Ambiente (Produção/Teste) e backup automático ao abrir o CRM (só em Produção).
  const [env, setEnv] = useState<DbEnv | null>(null);
  const [trashCount, setTrashCount] = useState(0);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | undefined>(undefined);
  const refreshTrashCount = useCallback(() => {
    void call("trash.count").then(setTrashCount).catch(() => {});
  }, []);
  const [backupPending, setBackupPending] = useState<Extract<AutoBackupCheck, { status: "needs-permission" }> | null>(null);
  const [docBackupPending, setDocBackupPending] = useState<Extract<DocBackupCheck, { status: "needs-permission" }> | null>(null);
  // Backup dos documentos: depois do backup do banco (que pode ter acabado de receber a autorização da mesma pasta).
  const runDocBackupCheck = () => {
    void checkDocBackup()
      .then((r) => r.status === "needs-permission" && setDocBackupPending(r))
      .catch(() => {});
    runCleanupCheck();
  };
  // Limpeza semanal dos backups antigos (pergunta antes; só o administrador).
  const [cleanup, setCleanup] = useState<Extract<CleanupCheck, { status: "ask" }> | null>(null);
  const runCleanupCheck = () => {
    if (user.role !== "admin") return;
    void checkBackupCleanup()
      .then((r) => r.status === "ask" && setCleanup(r))
      .catch(() => {});
  };
  // Assistente de mudança: banco vindo de outra instalação (ou aberto em Configurações → Backup).
  const [move, setMove] = useState<{ previousId: string | null; open: boolean } | null>(null);
  useEffect(() => {
    const open = () => setMove((m) => ({ previousId: m?.previousId ?? null, open: true }));
    window.addEventListener(MOVE_ASSISTANT_EVENT, open);
    return () => window.removeEventListener(MOVE_ASSISTANT_EVENT, open);
  }, []);
  useEffect(() => {
    void systemCall<DbEnv>("system.env").then((e) => {
      setEnv(e);
      if (e === "production" && user.role === "admin") {
        void call("installation.check", { extensionId: chrome.runtime.id })
          .then((r) => r.moved && setMove({ previousId: r.previousId, open: true }))
          .catch(() => {});
      }
      void checkDocumentExpiry().catch(() => {});
      // Lixeira: o que passou do prazo é excluído definitivamente.
      void call("trash.purgeExpired")
        .then((r) => deleteOrphans(r.orphans))
        .then(refreshTrashCount)
        .catch(() => {});
      if (e !== "production") return;
      void checkAutoBackup(exportDatabase).then((r) => {
        if (r.status === "needs-permission") setBackupPending(r);
        else runDocBackupCheck();
      });
    });
  }, []);

  /** Abre um negócio/ticket/etapa a partir de uma ficha de contato ou organização. */
  const openCardFrom = (pipelineId: string, cardId: string) =>
    nav.guard(() => {
      setPersonOpen(null);
      setOrgOpen(null);
      goTab("funis");
      select(pipelineId);
      setOpenCardId(cardId);
      // Funil criado depois que a lista foi carregada (ex.: pelo popup): recarrega.
      if (!pipelines.some((p) => p.id === pipelineId)) void reload();
    });
  openCardRef.current = openCardFrom;
  /** Clique numa notificação do sino: vai direto ao cartão, atividade, tarefa, anotação ou configuração. */
  const openNotification = (link: NotificationLink) => {
    if (link.type === "card") void call("cards.get", { id: link.id }).then((c) => c && openCardFrom(c.pipeline_id, c.id));
    else if (link.type === "card-title")
      void call("cards.search", { search: link.id, limit: 20 }).then((l) => {
        const c = l.find((x) => x.title === link.id) ?? l[0];
        if (c) openNotification({ type: "card", id: c.id });
      });
    else if (link.type === "activity") setTaskOpen(link.id);
    else if (link.type === "todo") {
      setTodoFromUrl(link.id);
      setTab("todo");
    } else if (link.type === "annotation") {
      setAnnotationFromUrl(link.id);
      setTab("anotacoes");
    } else {
      setSettingsSection(link.id as SettingsSection);
      setTab("configuracoes");
    }
  };

  const reload = useCallback(async () => {
    try {
      const [list, types] = await Promise.all([call("pipelines.list", {}), call("pipelines.activeTypes")]);
      setPipelines(list);
      setActiveTypes(types);
      setRefreshKey((k) => k + 1);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  // Exclusões e restaurações: atualiza o contador e as telas abertas.
  useEffect(() => {
    refreshTrashCount();
    const onTrash = () => refreshTrashCount();
    const onChanged = () => {
      refreshTrashCount();
      setRefreshKey((k) => k + 1);
      setTasksKey((k) => k + 1);
      setContactsKey((k) => k + 1);
      void reload();
    };
    window.addEventListener(TRASH_EVENT, onTrash);
    window.addEventListener(DATA_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(TRASH_EVENT, onTrash);
      window.removeEventListener(DATA_CHANGED_EVENT, onChanged);
    };
  }, [refreshTrashCount, reload, user.id]);

  useEffect(() => {
    void reload();
  }, [reload, user.id]);

  const selected = pipelines.find((p) => p.id === selectedId) ?? pipelines[0] ?? null;
  // Tipos de funil cadastrados com funil ativo: entram no botão "+".
  const activeFunnelTypes = useMemo(
    () => funnelCategories(pipelines).flatMap((c) => (c.cardTypeId ? [{ id: c.cardTypeId, name: c.label, type: c.type }] : [])),
    [pipelines],
  );
  const select = (id: string) => {
    setSelectedId(id);
    setOpenCardId(null);
    try {
      localStorage.setItem(SELECTED_KEY, id);
    } catch {
      /* só conveniência */
    }
  };

  // Botão "+": cartão do tipo escolhido, já no funil aberto se o tipo combinar (spec 01, seção 3).
  const onQuickCreate = (option: QuickCreateOption) => {
    if (option.id === "tarefa") return setNewTask(true);
    if (option.id === "contato") return setNewPerson(true);
    if (option.id === "organizacao") return setNewOrg(true);
    const type = option.cardTypeId ? option.requires : TYPE_BY_OPTION[option.id];
    if (!type) {
      setComingSoon(`Cadastro de ${option.label.toLowerCase()}`);
      return;
    }
    // Tipo cadastrado ("Licitação") ou o padrão sem tipo cadastrado.
    const cardTypeId = option.cardTypeId ?? null;
    setCardForm({ type, cardTypeId, pipelineId: selected?.type === type && (selected.card_type_id ?? null) === cardTypeId ? selected.id : undefined });
  };

  // Vínculos de documentos abrem o cadastro (cartão no funil, tarefa, contato, organização).
  const documentNav: DocumentNav = {
    openCard: openCardFrom,
    openPerson: (id) => {
      setOrgOpen(null);
      setPersonOpen(id);
    },
    openOrganization: (id) => {
      setPersonOpen(null);
      setOrgOpen(id);
    },
    openTask: setTaskOpen,
    openTodo: (id: string) => setTodoFromUrl(id),
  };

  const iconButton = "flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5";

  return (
    <DocumentNavProvider value={documentNav}>
      <AppLayout
        demoMode={env === "demo"}
        header={
          <TopNavBar
            brandName="ConectCRM"
            brandIcon={<Workflow size={16} />}
            items={navItems}
            actionItems={[SETTINGS_ITEM]}
            activeId={tab}
            onSelect={setTab}
            beforeNavEnd={shown("criar") ? <QuickCreateMenu activeTypes={activeTypes} funnelTypes={activeFunnelTypes} onSelect={onQuickCreate} /> : undefined}
            search={
              <GlobalSearch
                nav={{
                  openCard: openCardFrom,
                  openPerson: documentNav.openPerson,
                  openOrganization: documentNav.openOrganization,
                  openTask: setTaskOpen,
                  openDocument: setDocOpen,
                }}
              />
            }
            actions={
              <>
                {env && shown("ambiente") && <EnvironmentSwitch env={env} />}
                {shown("copiloto") && (
                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  title="Copiloto"
                  aria-label="Copiloto"
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-brand-200 px-3 text-theme-sm font-medium text-brand-600 hover:bg-brand-50 dark:border-brand-500/30 dark:hover:bg-brand-500/10"
                >
                  <Sparkles size={16} /> <span className="hidden 2xl:inline">Copiloto</span>
                </button>
                )}
                {shown("notificacoes") && <NotificationBell onOpen={openNotification} />}
                {shown("agenda") && shown("tarefas") && (
                <button
                  type="button"
                  className={iconButton}
                  title="Agenda"
                  onClick={() => {
                    setTasksMode("calendario");
                    setTab("tarefas");
                  }}
                >
                  <CalendarDays size={18} />
                </button>
                )}
                {shown("lixeira") && (
                <button
                  type="button"
                  className={cn(iconButton, "relative", tab === "lixeira" && "bg-brand-50 text-brand-600 dark:bg-brand-500/15")}
                  title={trashCount ? `Lixeira (${trashCount})` : "Lixeira"}
                  aria-label="Lixeira"
                  onClick={() => setTab("lixeira")}
                >
                  <Trash2 size={18} />
                  {trashCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gray-500 px-1 text-[10px] font-semibold text-white" data-trash-count>
                      {trashCount > 99 ? "99+" : trashCount}
                    </span>
                  )}
                </button>
                )}
                <button
                  type="button"
                  className={cn(iconButton, tab === "configuracoes" && "bg-brand-50 text-brand-600 dark:bg-brand-500/15")}
                  title="Configurações"
                  aria-label="Configurações"
                  onClick={() => {
                    setSettingsSection(undefined);
                    setTab("configuracoes");
                  }}
                >
                  <Settings size={18} />
                </button>
                <UserSwitcher />
              </>
            }
          />
        }
      >
        {move && !move.open && move.previousId && (
          <div data-move-banner className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning-200 bg-warning-50 px-4 py-2.5 text-theme-sm text-warning-800">
            <span className="flex-1">Este banco veio de outra instalação do ConectCRM. Termine o assistente de mudança para refazer pastas, configurações e integrações.</span>
            <button type="button" className="font-medium underline" onClick={() => setMove({ ...move, open: true })}>
              Continuar o assistente
            </button>
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-theme-sm text-error-700">Não foi possível abrir o banco local: {error}</div>
        )}
        {tab === "configuracoes" ? (
          env && <SettingsView key={settingsSection ?? "-"} env={env} initialSection={settingsSection} />
        ) : tab === "lixeira" ? (
          <TrashView
            onOpenSettings={() => {
              setSettingsSection("lixeira");
              setTab("configuracoes");
            }}
          />
        ) : tab === "tarefas" ? (
          <TasksView
            refreshKey={tasksKey}
            initialMode={tasksMode}
            openTaskId={taskFromUrl}
            onOpenTaskConsumed={() => {
              setTaskFromUrl(null);
              history.replaceState(null, "", location.pathname);
            }}
            links={{
              onOpenCard: openCardFrom,
              onOpenPerson: setPersonOpen,
              onOpenOrganization: setOrgOpen,
            }}
          />
        ) : tab === "todo" ? (
          <TodoView openId={todoFromUrl} onOpened={() => setTodoFromUrl(null)} />
        ) : tab === "anotacoes" ? (
          <AnnotationsView
            openId={annotationFromUrl}
            onOpened={() => {
              setAnnotationFromUrl(null);
              history.replaceState(null, "", location.pathname);
            }}
          />
        ) : tab === "contatos" ? (
          <PersonsView refreshKey={contactsKey} onOpen={setPersonOpen} onNew={() => setNewPerson(true)} />
        ) : tab === "organizacoes" ? (
          <OrganizationsView refreshKey={contactsKey} onOpen={setOrgOpen} onNew={() => setNewOrg(true)} />
        ) : tab === "ged" ? (
          <GedView
            onLocate={() => {
              setSettingsSection("documentos");
              setTab("configuracoes");
            }}
          />
        ) : tab === "funis" ? (
          <FunnelsView
            pipelines={pipelines}
            selected={selected}
            onSelect={(id) => nav.guard(() => select(id))}
            refreshKey={refreshKey}
            onChanged={reload}
            onCreateCard={(p, stageId) => setCardForm({ type: p.type, cardTypeId: p.card_type_id ?? null, pipelineId: p.id, stageId })}
            openCardId={openCardId}
            onOpenCard={(id) => (id === null ? setOpenCardId(null) : nav.guard(() => setOpenCardId(id)))}
          />
        ) : (
          <ReportsView />
        )}
        <CardFormModal
          request={cardForm}
          pipelines={pipelines}
          onClose={() => setCardForm(null)}
          onOpenExisting={(id, pipelineId) => {
            setCardForm(null);
            openCardFrom(pipelineId, id);
          }}
          onCreated={(id, pipelineId, open) => {
            setCardForm(null);
            setTab("funis");
            select(pipelineId);
            void reload();
            if (open) setOpenCardId(id);
          }}
        />
        {nav.dialog}
        <TrashToaster onOpenTrash={() => setTab("lixeira")} />
        <ComingSoonModal feature={comingSoon} onClose={() => setComingSoon(null)} />
        <CopilotPanel
          open={copilotOpen}
          onClose={() => setCopilotOpen(false)}
          request={copilotRequest}
          // Cartão aberto na tela: o Copiloto (pelo botão do topo) conversa sobre ele.
          contextCardId={tab === "funis" ? openCardId : null}
          onOpenCard={(id) => {
            void call("cards.get", { id }).then((c) => {
              if (!c) return;
              setCopilotOpen(false);
              openCardFrom(c.pipeline_id, c.id);
            });
          }}
        />
        <BackupOverlay />
        {backupPending && (
          <AutoBackupPermissionModal
            handle={backupPending.handle}
            settings={backupPending.settings}
            onClose={() => {
              setBackupPending(null);
              runDocBackupCheck();
            }}
          />
        )}
        {move?.open && (
          <MoveAssistant
            previousId={move.previousId}
            onClose={() => setMove({ ...move, open: false })}
            onDone={() => setMove(null)}
            onGo={(section) => {
              setMove({ ...move, open: false });
              setSettingsSection(section);
              setTab("configuracoes");
            }}
          />
        )}
        {cleanup && !backupPending && !docBackupPending && !move?.open && (
          <BackupCleanupModal handle={cleanup.handle} files={cleanup.files} onClose={() => setCleanup(null)} />
        )}
        {docBackupPending && !backupPending && !move?.open && (
          <DocBackupPermissionModal handle={docBackupPending.handle} settings={docBackupPending.settings} onClose={() => setDocBackupPending(null)} />
        )}
        {docOpen && <DocumentViewer documentId={docOpen} onClose={() => setDocOpen(null)} />}
        {taskOpen && (
          <TaskModal
            request={{ id: taskOpen }}
            onClose={() => setTaskOpen(null)}
            onSaved={() => {
              setTaskOpen(null);
              setTasksKey((k) => k + 1);
              setRefreshKey((k) => k + 1);
            }}
          />
        )}
        {newTask && (
          <TaskModal
            request={{}}
            onClose={() => setNewTask(false)}
            onSaved={() => {
              setNewTask(false);
              setTasksKey((k) => k + 1);
              setRefreshKey((k) => k + 1);
            }}
          />
        )}
        {newPerson && (
          <PersonFormModal
            personId={null}
            onClose={() => setNewPerson(false)}
            onOpenExisting={(id) => {
              setNewPerson(false);
              setPersonOpen(id);
            }}
            onSaved={(id) => {
              setNewPerson(false);
              contactsChanged();
              setPersonOpen(id);
            }}
          />
        )}
        {newOrg && (
          <OrganizationFormModal
            organizationId={null}
            onClose={() => setNewOrg(false)}
            onOpenExisting={(id) => {
              setNewOrg(false);
              setOrgOpen(id);
            }}
            onSaved={(id) => {
              setNewOrg(false);
              contactsChanged();
              setOrgOpen(id);
            }}
          />
        )}
        {personOpen && (
          <PersonDetail
            key={personOpen}
            personId={personOpen}
            onClose={() => setPersonOpen(null)}
            onChanged={contactsChanged}
            onOpenOrganization={(id) => {
              setPersonOpen(null);
              setOrgOpen(id);
            }}
            onOpenCard={openCardFrom}
          />
        )}
        {orgOpen && (
          <OrganizationDetail
            key={orgOpen}
            organizationId={orgOpen}
            onClose={() => setOrgOpen(null)}
            onChanged={contactsChanged}
            onOpenPerson={(id) => {
              setOrgOpen(null);
              setPersonOpen(id);
            }}
            onOpenCard={openCardFrom}
          />
        )}
      </AppLayout>
    </DocumentNavProvider>
  );
}
