// Service worker: cria o documento offscreen (dono do banco) sob demanda e
// dispara os lembretes de tarefas (notificação do Chrome, mesmo com o CRM fechado).
import { gfIntegrationActive, listAllFromCrm, loadGfSettings, pushPendingContactsVia } from "../lib/finance/gfBridge";
import type { NotifyJob } from "../db/notifications";
import type { ContactSendJob } from "../db/contactMessages";
import type { InterOpenCharge } from "../db/charges";
import { syncGfPending, syncInterCharge } from "../lib/interSync";
import { sendMail } from "../lib/calendar";
import { sendCallMeBot } from "../lib/notify/callmebot";
import { blobToDataUrl, sendFileViaWhatsAppWeb, sendViaWhatsAppWeb, WHATSAPP_FILE_MAX } from "../lib/notify/waweb";
import { readContent } from "../lib/fileStore";
import type { DbEnv } from "../lib/environment";
import { loadSenders, zapiSendFile, zapiSendText } from "../lib/whatsappSenders";
import { CHANNEL_LABEL, activeSettings, channelReady, loadAllNotifySettings, loadMailSender, withDefaults, type Channel } from "../lib/notify/settings";
import { addNotification } from "../lib/notifications";
import { loadSoundSettings, soundFor, type PlaySoundMessage, type SoundCategory } from "../lib/notify/sounds";
import { ALERTS_KEY, ALERT_PAGE, ALERT_WINDOW_KEY, type AlertActionMessage, type AlertItem } from "../lib/notify/alerts";
import { runClip, type ClipStartMessage } from "./clip";
import { nfseAssistant } from "../lib/nfse/assistant";
import { PORTAL_BASE, type PortalPayload } from "../lib/nfse/portalSteps";
import { fetchCalendlyBookings, loadCalendly, markCalendlySeen, refreshCalendlyAccount, saveCalendly } from "../lib/calendly";
import type { CalendlyImportResult } from "../db/calendly";
import { fetchRadar, loadRadar, radarSyncConfig, saveRadar } from "../lib/radar";
import type { RadarSyncResult } from "../db/radar";
import { OFFSCREEN_PATH, type EnsureOffscreenMessage, type RpcRequest, type RpcResponse } from "../rpc/protocol";

let creating: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (contexts.length > 0) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        reasons: [chrome.offscreen.Reason.LOCAL_STORAGE],
        justification: "Mantém o banco SQLite local do CRM aberto para todas as telas da extensão.",
      })
      .finally(() => {
        creating = null;
      });
  }
  await creating;
}

chrome.runtime.onMessage.addListener((msg: EnsureOffscreenMessage, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "ensure-offscreen") return false;
  ensureOffscreen()
    .then(() => sendResponse({ ok: true }))
    .catch((err: unknown) => sendResponse({ ok: false, error: String(err) }));
  return true;
});

// Recorte de tela pedido pelo popup do WhatsApp.
chrome.runtime.onMessage.addListener((msg: ClipStartMessage, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "clip-start") return false;
  void runClip().then(sendResponse);
  return true;
});

// "Sincronizar agora" do Calendly (Configurações → Integrações).
chrome.runtime.onMessage.addListener((msg: { target?: string; kind?: string; userId?: string | null }, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "calendly-sync") return false;
  syncCalendly(msg.userId ?? null, true)
    .then((r) => sendResponse({ ok: true, result: r }))
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});

// "Sincronizar agora" do Radar Caixa Escolar MG (Configurações → Integrações).
chrome.runtime.onMessage.addListener((msg: { target?: string; kind?: string; userId?: string | null }, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "radar-sync") return false;
  syncRadarBg(msg.userId ?? null, true)
    .then((r) => sendResponse({ ok: true, result: r }))
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});

// ---------- Nota fiscal: assistente no Emissor Nacional (spec 19, fase 3) ----------
const NFSE_ASSIST_KEY = "conectcrm-nfse-assist";
type NfseAssist = { tabId: number; payload: PortalPayload };

async function injectNfseAssistant(tabId: number, payload: PortalPayload): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, func: nfseAssistant, args: [payload] });
}

chrome.runtime.onMessage.addListener((msg: { target?: string; kind?: string; payload?: PortalPayload }, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "nfse-open" || !msg.payload) return false;
  const payload = msg.payload;
  void (async () => {
    const base = PORTAL_BASE[payload.environment];
    const origin = new URL(base).origin;
    const [existing] = await chrome.tabs.query({ url: `${origin}/*` });
    const tab = existing ?? (await chrome.tabs.create({ url: base }));
    await chrome.storage.session.set({ [NFSE_ASSIST_KEY]: { tabId: tab.id!, payload } satisfies NfseAssist });
    if (existing) {
      await chrome.tabs.update(existing.id!, { active: true });
      if (existing.windowId) await chrome.windows.update(existing.windowId, { focused: true });
      if (existing.status === "complete") await injectNfseAssistant(existing.id!, payload);
    }
  })()
    .then(() => sendResponse({ ok: true }))
    .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true;
});

// Cada página do portal que carrega (login, etapas, nota gerada) recebe o painel de novo.
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete") return;
  void chrome.storage.session.get(NFSE_ASSIST_KEY).then((r) => {
    const a = r[NFSE_ASSIST_KEY] as NfseAssist | undefined;
    if (!a || a.tabId !== tabId || !tab.url?.startsWith(new URL(PORTAL_BASE[a.payload.environment]).origin)) return;
    injectNfseAssistant(tabId, a.payload).catch((e) => console.warn("Assistente NFS-e:", e));
  });
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.get(NFSE_ASSIST_KEY).then((r) => {
    if ((r[NFSE_ASSIST_KEY] as NfseAssist | undefined)?.tabId === tabId) void chrome.storage.session.remove(NFSE_ASSIST_KEY);
  });
});

// "Trazer nota para o CRM" no painel: grava número e chave no cartão.
chrome.runtime.onMessage.addListener(
  (msg: { target?: string; kind?: string; cardId?: string; accessKey?: string; number?: string; environment?: "producao" | "producao_restrita" }, _sender, sendResponse) => {
    if (msg?.target !== "background" || msg.kind !== "nfse-issued") return false;
    void (async () => {
      const userId = ((await chrome.storage.local.get("conectcrm-current-user"))["conectcrm-current-user"] as string | undefined) ?? null;
      await rpc("nfse.markIssued", { id: msg.cardId, accessKey: msg.accessKey, number: msg.number || null, environment: msg.environment }, userId);
      const title = `NFS-e${msg.number ? ` nº ${msg.number}` : ""} registrada no cartão`;
      chromeNotify(`notify:nfse-${Date.now()}`, title, msg.environment === "producao_restrita" ? "Ambiente de testes (sem valor fiscal)." : "Emitida no Emissor Nacional.", false);
      await addNotification({ kind: "info", title, message: `Chave ${msg.accessKey}` });
    })()
      .then(() => sendResponse({ ok: true }))
      .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true;
  },
);

// ---------- Lembretes ----------

const ALARM = "conectcrm-reminders";
const DASHBOARD = "src/dashboard/dashboard.html";

function scheduleAlarm(): void {
  void chrome.alarms.get(ALARM).then((a) => {
    if (!a) void chrome.alarms.create(ALARM, { periodInMinutes: 1 });
  });
}

async function rpc<T>(method: string, params: unknown, userId: string | null): Promise<T> {
  await ensureOffscreen();
  const req: RpcRequest = { target: "offscreen", kind: "rpc", method, params, userId };
  for (let attempt = 0; ; attempt++) {
    try {
      const res = (await chrome.runtime.sendMessage(req)) as RpcResponse | undefined;
      if (!res) throw new Error("sem resposta");
      if (!res.ok) throw new Error(res.error);
      return res.result as T;
    } catch (err) {
      if (attempt >= 10) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

// Lembretes e avisos (spec 10): a cada minuto pergunta ao banco o que avisar,
// envia por Chrome, e-mail (Gmail/Outlook) e WhatsApp (CallMeBot) e registra
// o resultado (falhas tentam de novo; a última vira aviso no sino).
let running = false;
const SNOOZE_KEY = "conectcrm-snoozes";
type Snooze = { activityId: string; at: string; title: string; text: string };

function chromeNotify(id: string, title: string, message: string, withButtons: boolean, category: SoundCategory = "reminder"): void {
  chrome.notifications.create(id, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon128.png"),
    title,
    message,
    priority: 2,
    requireInteraction: true,
    // O som é o escolhido em Configurações → Notificações → Som (tocado abaixo), não o do sistema.
    silent: true,
    ...(withButtons ? { buttons: [{ title: "Concluir" }, { title: "Adiar 10 min" }] } : {}),
  });
  void notifySound(id, category).catch((e) => console.warn("Som da notificação:", e));
  void showAlert({ id, title, message, task: withButtons, at: new Date().toISOString() }).catch((e) => console.warn("Janela de aviso:", e));
}

// ---------- Janela de aviso ----------
// O balão do Chrome depende do sistema: com as notificações do Chrome desligadas
// no Windows/macOS ou com "Não perturbe", ele não aparece (e o som toca do mesmo
// jeito). Por isso o aviso também abre numa janelinha do CRM, que fica até a
// pessoa agir (Concluir, Adiar, Abrir ou OK).

async function showAlert(alert: AlertItem): Promise<void> {
  if (!(await loadSoundSettings()).window) return;
  const list = ((await chrome.storage.session.get(ALERTS_KEY))[ALERTS_KEY] as AlertItem[] | undefined) ?? [];
  await chrome.storage.session.set({ [ALERTS_KEY]: [...list.filter((a) => a.id !== alert.id), alert] });
  const winId = (await chrome.storage.session.get(ALERT_WINDOW_KEY))[ALERT_WINDOW_KEY] as number | undefined;
  if (winId != null) {
    const ok = await chrome.windows.update(winId, { focused: true, drawAttention: true }).then(
      () => true,
      () => false,
    );
    if (ok) return;
  }
  const width = 400;
  const height = 460;
  const base = await chrome.windows.getLastFocused().catch(() => null);
  const left = base?.left != null && base.width ? Math.max(0, base.left + base.width - width - 24) : undefined;
  const top = base?.top != null && base.height ? Math.max(0, base.top + base.height - height - 24) : undefined;
  const url = chrome.runtime.getURL(ALERT_PAGE);
  // No canto da janela do Chrome; se o Chrome recusar a posição (outro monitor, tela pequena), deixa ele escolher.
  const win = await chrome.windows
    .create({ url, type: "popup", width, height, left, top, focused: true })
    .catch(() => chrome.windows.create({ url, type: "popup", width, height, focused: true }));
  if (win?.id != null) await chrome.storage.session.set({ [ALERT_WINDOW_KEY]: win.id });
}

async function dropAlert(id: string): Promise<void> {
  const list = ((await chrome.storage.session.get(ALERTS_KEY))[ALERTS_KEY] as AlertItem[] | undefined) ?? [];
  const next = list.filter((a) => a.id !== id);
  await chrome.storage.session.set({ [ALERTS_KEY]: next });
  if (!next.length) {
    const winId = (await chrome.storage.session.get(ALERT_WINDOW_KEY))[ALERT_WINDOW_KEY] as number | undefined;
    if (winId != null) await chrome.windows.remove(winId).catch(() => {});
  }
}

chrome.windows.onRemoved.addListener((winId) => {
  void chrome.storage.session.get(ALERT_WINDOW_KEY).then(async (r) => {
    if (r[ALERT_WINDOW_KEY] !== winId) return;
    // Fechou a janela no X: os avisos dela ficam vistos (o som para de repetir).
    const list = ((await chrome.storage.session.get(ALERTS_KEY))[ALERTS_KEY] as AlertItem[] | undefined) ?? [];
    for (const a of list) chrome.notifications.clear(a.id);
    await chrome.storage.session.set({ [ALERTS_KEY]: [], [ALERT_WINDOW_KEY]: null });
  });
});

// ---------- Som ----------

const REPEAT_KEY = "conectcrm-sound-repeat";
type Repeat = { id: string; category: SoundCategory; left: number };

async function playCategory(category: SoundCategory): Promise<boolean> {
  const s = await loadSoundSettings();
  const sound = soundFor(s, category);
  if (!sound) return false;
  await ensureOffscreen();
  const r = (await chrome.runtime.sendMessage({ target: "offscreen", kind: "play-sound", sound, volume: s.volume } satisfies PlaySoundMessage)) as
    | { ok: boolean; error?: string }
    | undefined;
  // Último som tocado (diagnóstico).
  await chrome.storage.session.set({ "conectcrm-sound-last": { at: new Date().toISOString(), sound, ok: !!r?.ok, error: r?.error ?? null } });
  return s.repeat;
}

async function notifySound(id: string, category: SoundCategory): Promise<void> {
  const repeat = await playCategory(category);
  if (!repeat) return;
  const list = ((await chrome.storage.session.get(REPEAT_KEY))[REPEAT_KEY] as Repeat[] | undefined) ?? [];
  await chrome.storage.session.set({ [REPEAT_KEY]: [...list.filter((r) => r.id !== id), { id, category, left: 3 }] });
}

/** A cada minuto: toca de novo os avisos ainda na tela (até 3 vezes). */
async function repeatSounds(): Promise<void> {
  const list = ((await chrome.storage.session.get(REPEAT_KEY))[REPEAT_KEY] as Repeat[] | undefined) ?? [];
  if (!list.length) return;
  const open = await new Promise<Record<string, boolean>>((resolve) => chrome.notifications.getAll((n) => resolve(n as Record<string, boolean>)));
  const next: Repeat[] = [];
  let played = false;
  for (const r of list) {
    if (!open[r.id] || r.left <= 0) continue;
    if (!played) {
      await playCategory(r.category);
      played = true;
    }
    if (r.left > 1) next.push({ ...r, left: r.left - 1 });
  }
  await chrome.storage.session.set({ [REPEAT_KEY]: next });
}

// Cópia dos lançamentos da Gestão Financeira (spec 13): lida a cada 3 h, para
// os alertas financeiros do resumo diário. Sem ela por perto, fica a última.
const FINANCE_SYNC_KEY = "conectcrm-finance-bg-sync";
async function refreshFinanceCopy(userId: string | null): Promise<void> {
  // Paridade de cadastros: contatos/organizações alterados vão a cada passada (modo direto).
  try {
    const gf = await loadGfSettings();
    if (gf.gfId && gf.direct)
      await pushPendingContactsVia(gf.gfId, {
        pending: () => rpc("finance.pendingContacts", {}, userId),
        sent: (crmRefs) => rpc("finance.contactsSent", { crmRefs }, userId),
      });
  } catch {
    // Fica pendente para a próxima.
  }
  try {
    const last = (await chrome.storage.local.get(FINANCE_SYNC_KEY))[FINANCE_SYNC_KEY] as number | undefined;
    if (last && Date.now() - last < 3 * 3600_000) return;
    const gf = await loadGfSettings();
    if (!gf.gfId || !gf.direct) return;
    await chrome.storage.local.set({ [FINANCE_SYNC_KEY]: Date.now() });
    const r = await listAllFromCrm(gf.gfId, () => rpc<string[]>("finance.cardIds", {}, userId));
    await rpc("finance.replaceAll", { items: r.items, env: r.env, at: r.at }, userId);
  } catch {
    // Gestão Financeira fechada/desatualizada: o resumo usa a última cópia.
  }
}

/** Arquivos do GED de um lembrete do contato (IndexedDB ou pasta de documentos). */
async function loadContactFiles(
  files: ContactSendJob["files"],
  userId: string | null,
): Promise<{ documentId: string; blob: Blob; filename: string; mime: string }[]> {
  if (!files.length) return [];
  const env = await rpc<DbEnv>("system.env", {}, userId);
  const out: { documentId: string; blob: Blob; filename: string; mime: string }[] = [];
  for (const f of files) {
    const info = await rpc<{ sha256: string; location: "browser" | "folder" | "legacy"; path: string | null; filename: string; mime: string; legacyDataUrl: string | null }>(
      "documents.file",
      { versionId: f.versionId, action: "index" },
      userId,
    );
    let blob: Blob;
    try {
      blob = info.legacyDataUrl ? await (await fetch(info.legacyDataUrl)).blob() : await readContent(env, info);
    } catch (e) {
      throw new Error(`Não foi possível ler o anexo "${f.name}": ${e instanceof Error ? e.message : String(e)}`);
    }
    if (blob.size > WHATSAPP_FILE_MAX) throw new Error(`O anexo "${f.name}" passa de 64 MB.`);
    const mime = info.mime || blob.type || "application/octet-stream";
    out.push({ documentId: f.documentId, blob: blob.type ? blob : new Blob([blob], { type: mime }), filename: info.filename, mime });
  }
  return out;
}

// Banco Inter (spec 22): sem webhook (precisaria de servidor), consulta a
// situação dos boletos em aberto a cada 30 min. Pago → baixa no CRM e na
// Gestão Financeira; cancelado/expirado → receita excluída. Avisa no sino.
const INTER_SYNC_KEY = "conectcrm-inter-sync";
const GF_RETRY_KEY = "conectcrm-gf-retry";
async function runInterSync(userId: string | null): Promise<void> {
  // Baixas/exclusões que ainda não chegaram à Gestão Financeira: a cada 5 min.
  const retry = (await chrome.storage.local.get(GF_RETRY_KEY))[GF_RETRY_KEY] as number | undefined;
  if (!retry || Date.now() - retry >= 5 * 60_000) {
    await chrome.storage.local.set({ [GF_RETRY_KEY]: Date.now() });
    const done = await syncGfPending(<T,>(m: string, p: Record<string, unknown>) => rpc<T>(m, p, userId)).catch(() => []);
    for (const d of done) if (d.done && d.message) await addNotification({ kind: "info", title: "Gestão Financeira atualizada", message: d.message });
  }
  const last = (await chrome.storage.local.get(INTER_SYNC_KEY))[INTER_SYNC_KEY] as number | undefined;
  if (last && Date.now() - last < 30 * 60_000) return;
  await chrome.storage.local.set({ [INTER_SYNC_KEY]: Date.now() });
  const open = await rpc<InterOpenCharge[]>("charges.interOpen", {}, userId);
  if (!open.length) return;
  const call = <T,>(method: string, params: Record<string, unknown>) => rpc<T>(method, params, userId);
  for (const c of open.slice(0, 50)) {
    try {
      const r = await syncInterCharge(call, c);
      if (!r.change.changed) continue;
      const valor = (r.change.amountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      if (r.change.to === "paid") {
        chromeNotify(`notify:inter-${c.id}`, "Boleto pago no Inter", `${valor} — pedido ${c.order_nsu}${r.gf ? `. ${r.gf}` : ""}`, false, "reminder");
        await addNotification({ kind: "info", title: `Boleto pago: ${valor}`, message: `Pedido ${c.order_nsu}${r.gf ? ` — ${r.gf}` : ""}` });
      } else if (r.change.to === "canceled")
        await addNotification({ kind: "info", title: `Boleto ${r.cobranca.situacao === "EXPIRADO" ? "expirado" : "cancelado"} no Inter: ${valor}`, message: `Pedido ${c.order_nsu}${r.gf ? ` — ${r.gf}` : ""}` });
    } catch (e) {
      // Fiscal fechado, sem internet ou Inter fora: tenta na próxima passada.
      console.warn("Banco Inter: consulta", c.order_nsu, e);
      if (/não está instalado|ainda não foi configurado/i.test(e instanceof Error ? e.message : String(e))) return;
    }
  }
}

// Lembrete para o contato por WhatsApp (0.2.69): Z-API ou WhatsApp Web, com o
// Chrome aberto (mesmo com o CRM fechado). Falha ou hora perdida: avisa o usuário.
let sendingContacts = false;
async function runContactMessages(userId: string | null): Promise<void> {
  if (sendingContacts) return;
  sendingContacts = true;
  try {
    const { jobs, missed } = await rpc<{ jobs: ContactSendJob[]; missed: { title: string; personName: string }[] }>("contactMessages.due", {}, userId);
    for (const m of missed) {
      chromeNotify(`notify:contato-${Date.now()}-${Math.random()}`, "Lembrete para o contato não enviado", `${m.personName} — ${m.title}: o Chrome estava fechado na hora do envio.`, false, "overdue");
      await addNotification({ kind: "error", title: "Lembrete para o contato não enviado", message: `${m.personName} — ${m.title}` });
    }
    for (const job of jobs) {
      let error: string | undefined;
      const sentFiles: { documentId: string; filename: string }[] = [];
      try {
        const sender = (await loadSenders(job.userId ?? "")).senders.find((x) => x.id === job.senderId);
        if (!sender) throw new Error("O número de origem do lembrete não existe mais em Configurações → WhatsApp.");
        if (sender.via !== "zapi" && sender.via !== "web") throw new Error("O número de origem é manual; escolha um com Z-API ou WhatsApp Web.");
        if (sender.via === "zapi" && !sender.zapi) throw new Error("A Z-API do número de origem não está configurada.");
        // Anexos: lidos todos antes de enviar (arquivo faltando não manda nada pela metade).
        const files = await loadContactFiles(job.files ?? [], userId);
        const sendFile = async (f: (typeof files)[number], caption: string) => {
          if (sender.via === "zapi") await zapiSendFile(sender.zapi!, job.phone, { dataUrl: await blobToDataUrl(f.blob), filename: f.filename, mime: f.mime }, caption);
          else await sendFileViaWhatsAppWeb(job.phone, f, caption, 30_000, sender.phone);
          sentFiles.push({ documentId: f.documentId, filename: f.filename });
        };
        if (!files.length) {
          if (sender.via === "zapi") await zapiSendText(sender.zapi!, job.phone, job.text);
          else await sendViaWhatsAppWeb(job.phone, job.text, 30_000, sender.phone);
        } else {
          // O 1º arquivo leva a mensagem como legenda; os outros vão em seguida.
          for (const [i, f] of files.entries()) await sendFile(f, i === 0 ? job.text : "");
        }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        if (sentFiles.length) error = `Enviado em parte (${sentFiles.map((f) => f.filename).join(", ")}); depois falhou: ${error}`;
      }
      await rpc("contactMessages.record", { id: job.id, ok: !error, text: job.text, error, files: sentFiles }, userId);
      if (error) {
        chromeNotify(`task:${job.activityId}`, `Lembrete para ${job.personName} não foi enviado`, `${job.title}: ${error}`, false, "overdue");
        await addNotification({ kind: "error", title: `Lembrete para ${job.personName} não foi enviado`, message: `${job.title}: ${error}`, link: { type: "activity", id: job.activityId } });
      } else await addNotification({ kind: "info", title: `Lembrete enviado para ${job.personName}`, message: job.title, link: { type: "activity", id: job.activityId } });
    }
  } finally {
    sendingContacts = false;
  }
}

// Lembretes do To Do (spec 15, fase 3): balão + janela de aviso com Concluir / Adiar 10 min.
async function runTodoReminders(userId: string | null): Promise<void> {
  if (!userId) return;
  const due = await rpc<{ id: string; title: string; list_name: string | null; remind_at: string }[]>("todo.dueReminders", {}, userId);
  for (const r of due) {
    const late = Date.now() - new Date(r.remind_at).getTime() > 5 * 60_000;
    const when = new Date(r.remind_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    chromeNotify(`todo:${r.id}`, `To Do: ${r.title}`, `${r.list_name ?? "Tarefas"}${late ? ` · lembrete de ${when}` : ""}`, true);
    await addNotification({ kind: "info", title: `To Do: ${r.title}`, message: r.list_name ?? "Tarefas", link: { type: "todo", id: r.id } });
  }
}

/** Mensagem para o WhatsApp do próprio usuário (canal configurado em Configurações → Notificações). */
async function sendUserWhatsApp(s: ReturnType<typeof withDefaults>, userId: string, text: string): Promise<void> {
  if (s.whatsapp.via === "web") await sendViaWhatsAppWeb(s.whatsapp.phone, text);
  else if (s.whatsapp.via === "zapi") {
    const zs = (await loadSenders(userId)).senders.find((x) => x.id === s.whatsapp.senderId);
    if (!zs?.zapi) throw new Error("O número da Z-API dos lembretes não existe mais em Configurações → WhatsApp.");
    await zapiSendText(zs.zapi, s.whatsapp.phone, text);
  } else await sendCallMeBot(s.whatsapp.phone, s.whatsapp.apikey, text);
}

// Lembretes das Anotações (spec 27, fase 2): balão + sino; com "WhatsApp", também no WhatsApp do usuário.
async function runAnnotationReminders(userId: string | null): Promise<void> {
  if (!userId) return;
  const due = await rpc<{ id: string; title: string; remind_at: string; remind_whatsapp: number; preview: string; link: string | null }[]>("annotations.dueReminders", {}, userId);
  if (!due.length) return;
  const s = withDefaults((await loadAllNotifySettings())[userId]);
  for (const r of due) {
    const sub = [r.link, r.preview.split("\n").slice(0, 3).join(" · ")].filter(Boolean).join(" — ");
    chromeNotify(`anot:${r.id}`, `Anotação: ${r.title}`, sub || "Lembrete da anotação", true);
    await addNotification({ kind: "info", title: `Anotação: ${r.title}`, message: sub, link: { type: "annotation", id: r.id } });
    if (r.remind_whatsapp) {
      try {
        if (!channelReady(s, "whatsapp")) throw new Error("Configure o seu WhatsApp em Configurações → Notificações.");
        await sendUserWhatsApp(s, userId, [`🔔 Lembrete da anotação: ${r.title}`, r.link ? `Vinculada a: ${r.link}` : "", r.preview].filter(Boolean).join("\n"));
      } catch (e) {
        await addNotification({ kind: "error", title: "Lembrete da anotação não foi para o WhatsApp", message: `${r.title}: ${e instanceof Error ? e.message : String(e)}`, link: { type: "annotation", id: r.id } });
      }
    }
  }
}

// Calendly (spec 18): sem webhook (plano gratuito), lê os agendamentos a cada
// 5 min e os transforma em reuniões no CRM. Erro fica guardado para a tela.
const CALENDLY_SYNC_KEY = "conectcrm-calendly-bg-sync";
async function syncCalendly(userId: string | null, force = false): Promise<CalendlyImportResult | null> {
  if (!userId) return null;
  const s = await loadCalendly();
  if (!s.accounts.length) return null;
  if (!force) {
    const last = (await chrome.storage.local.get(CALENDLY_SYNC_KEY))[CALENDLY_SYNC_KEY] as number | undefined;
    if (last && Date.now() - last < 5 * 60_000) return null;
  }
  await chrome.storage.local.set({ [CALENDLY_SYNC_KEY]: Date.now() });
  try {
    // Contas conectadas antes da 0.2.100: descobre a pergunta de telefone de cada link.
    if (s.accounts.some((a) => a.token && a.eventTypes.some((t) => t.phoneParam === undefined))) {
      const accounts = await Promise.all(s.accounts.map((a) => (a.token && a.eventTypes.some((t) => t.phoneParam === undefined) ? refreshCalendlyAccount(a).catch(() => a) : a)));
      await saveCalendly({ ...(await loadCalendly()), accounts });
    }
    const { bookings, seen } = await fetchCalendlyBookings(s);
    const r = bookings.length ? await rpc<CalendlyImportResult>("calendly.import", { bookings }, userId) : { created: 0, updated: 0, canceled: 0, items: [] };
    await markCalendlySeen(seen);
    await saveCalendly({ ...(await loadCalendly()), lastSyncAt: new Date().toISOString(), lastError: null });
    for (const it of r.items) {
      const when = new Date(it.when).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const title = it.kind === "created" ? "Nova reunião pelo Calendly" : it.kind === "updated" ? "Reunião remarcada no Calendly" : "Reunião cancelada no Calendly";
      chromeNotify(it.activityId ? `task:${it.activityId}` : `notify:calendly-${Date.now()}-${Math.random()}`, title, `${it.title} · ${when}`, false);
      await addNotification({ kind: "info", title, message: `${it.title} · ${when}`, ...(it.activityId ? { link: { type: "activity" as const, id: it.activityId } } : {}) });
    }
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await saveCalendly({ ...(await loadCalendly()), lastError: msg });
    if (force) throw e;
    return null;
  }
}

// Radar Caixa Escolar MG (spec 25): lê o robô local a cada 10 min (ele consulta
// o portal a cada 30) e cria/avança os cartões. Erro fica guardado para a tela.
const RADAR_SYNC_KEY = "conectcrm-radar-bg-sync";
const RADAR_TITLES: Record<string, string> = {
  created: "Novo orçamento do Radar",
  sent: "Proposta enviada no portal",
  won: "Proposta aprovada no portal",
  lost: "Proposta recusada no portal",
  canceled: "Orçamento cancelado no portal",
};
async function syncRadarBg(userId: string | null, force = false): Promise<RadarSyncResult | null> {
  if (!userId) return null;
  const s = await loadRadar();
  const config = radarSyncConfig(s);
  if (!config) {
    if (force) throw new Error("Ligue a integração e escolha o funil antes de sincronizar.");
    return null;
  }
  if (!force) {
    const last = (await chrome.storage.local.get(RADAR_SYNC_KEY))[RADAR_SYNC_KEY] as number | undefined;
    if (last && Date.now() - last < 10 * 60_000) return null;
  }
  await chrome.storage.local.set({ [RADAR_SYNC_KEY]: Date.now() });
  try {
    const dados = await fetchRadar(s.url);
    const r = await rpc<RadarSyncResult>("radar.sync", { config, oportunidades: dados.oportunidades }, userId);
    await saveRadar({
      ...(await loadRadar()),
      lastSyncAt: new Date().toISOString(),
      lastError: r.errors.length ? `${r.errors.length} orçamento(s) não entraram: ${r.errors[0]!.error}` : null,
      lastResult: { created: r.created, updated: r.updated, skipped: r.skipped, errors: r.errors.length, fora: r.fora, recebidos: r.recebidos, comCartao: r.comCartao },
      radarVersao: dados.radar.versao,
      termosRadar: dados.radar.termos,
      parecidos: r.parecidos,
    });
    // Parecidos com cartões que já existem: avisa uma vez por orçamento novo na lista.
    const novosParecidos = r.parecidos.filter((p) => !s.parecidos.some((x) => x.id === p.id));
    if (novosParecidos.length) {
      const msg = `${novosParecidos.length} orçamento(s) parecido(s) com cartões que já existem. Confirme em Configurações → Integrações → Radar.`;
      chromeNotify("cfg:integracoes", "Radar: confirmar antes de criar", msg, false);
      await addNotification({ kind: "info", title: "Radar: confirmar antes de criar", message: msg, link: { type: "settings", id: "integracoes" } });
    }
    if (r.convertidos) {
      const msg = `${r.convertidos} cartão(ões) que o Radar tinha fechado voltaram para Pendente, para a sua avaliação.`;
      chromeNotify(`notify:radar-pendentes-${Date.now()}`, "Radar Caixa Escolar MG", msg, false);
      await addNotification({ kind: "info", title: "Radar Caixa Escolar MG", message: msg });
    }
    // Muitos de uma vez (primeira carga): um aviso só.
    if (r.items.length > 5) {
      const msg = `${r.created} cartão(ões) novo(s) e ${r.updated} atualizado(s).`;
      chromeNotify(`notify:radar-${Date.now()}`, "Radar Caixa Escolar MG", msg, false);
      await addNotification({ kind: "info", title: "Radar Caixa Escolar MG", message: msg });
    } else {
      for (const it of r.items) {
        const title = RADAR_TITLES[it.kind] ?? "Radar Caixa Escolar MG";
        // Clicar (no balão, na janela de aviso ou no sino) abre o cartão.
        chromeNotify(`card:${it.dealId}`, title, it.title, false);
        await addNotification({ kind: "info", title, message: it.title, link: { type: "card", id: it.dealId } });
      }
    }
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await saveRadar({ ...(await loadRadar()), lastError: msg });
    if (force) throw e;
    return null;
  }
}

async function runNotifications(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const userId = ((await chrome.storage.local.get("conectcrm-current-user"))["conectcrm-current-user"] as string | undefined) ?? null;
    // Adiados ("Adiar 10 min") que venceram.
    const snoozes = ((await chrome.storage.local.get(SNOOZE_KEY))[SNOOZE_KEY] as Snooze[] | undefined) ?? [];
    const due = snoozes.filter((x) => x.at <= new Date().toISOString());
    if (due.length) {
      await chrome.storage.local.set({ [SNOOZE_KEY]: snoozes.filter((x) => !due.includes(x)) });
      for (const x of due) chromeNotify(`task:${x.activityId}`, x.title, x.text, true);
    }
    await runTodoReminders(userId).catch((e) => console.warn("Lembrete do To Do:", e));
    await runAnnotationReminders(userId).catch((e) => console.warn("Lembrete da anotação:", e));
    await runContactMessages(userId).catch((e) => console.warn("Lembrete do contato:", e));
    await refreshFinanceCopy(userId);
    await runInterSync(userId).catch((e) => console.warn("Banco Inter:", e));
    await syncCalendly(userId).catch((e) => console.warn("Calendly:", e));
    await syncRadarBg(userId).catch((e) => console.warn("Radar:", e));
    const settings = Object.fromEntries(Object.entries(await loadAllNotifySettings()).map(([id, x]) => [id, activeSettings(x)]));
    // Alertas financeiros do resumo diário só com a integração com a Gestão Financeira ativada.
    const finance = gfIntegrationActive(await loadGfSettings());
    const jobs = await rpc<NotifyJob[]>("notifications.plan", { settings, finance }, userId);
    if (!jobs.length) return;
    const sender = await loadMailSender();
    const results = [];
    for (const job of jobs) {
      const s = withDefaults(settings[job.userId ?? ""]);
      let error: string | undefined;
      try {
        if (job.channel === "chrome") {
          const [title, ...rest] = job.text.split("\n");
          chromeNotify(
            job.activityId && job.kind !== "missed" ? `task:${job.activityId}` : `notify:${job.key}`,
            job.title,
            rest.join("\n") || title || "",
            job.kind === "reminder",
            job.kind === "overdue" ? "overdue" : job.kind === "digest" ? "digest" : "reminder",
          );
          await addNotification({
            kind: job.kind === "overdue" ? "error" : "info",
            title: job.title,
            message: rest.join(" · "),
            ...(job.activityId ? { link: { type: "activity" as const, id: job.activityId } } : {}),
          });
        } else if (job.channel === "email") {
          if (!sender) throw new Error("Conecte a conta que envia os e-mails em Configurações → Notificações.");
          await sendMail(sender.provider, { to: s.email.to, subject: job.subject, html: job.html });
        } else await sendUserWhatsApp(s, job.userId ?? "", job.text);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      results.push({ key: job.key, channel: job.channel, kind: job.kind, userId: job.userId, activityId: job.activityId, title: job.title, ok: !error, error });
    }
    const { finalFailures } = await rpc<{ finalFailures: { title: string; channel: string; error: string }[] }>("notifications.record", { results }, userId);
    for (const f of finalFailures)
      await addNotification({ kind: "error", title: `Não foi possível avisar por ${CHANNEL_LABEL[f.channel as Channel]}`, message: `${f.title}: ${f.error}` });
  } finally {
    running = false;
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) {
    void runNotifications().catch((e) => console.warn("Notificações:", e));
    void repeatSounds().catch((e) => console.warn("Som da notificação:", e));
  }
});

/** Concluir / Adiar 10 min (botões do balão e da janela de aviso). */
async function taskAction(notificationId: string, action: "done" | "snooze"): Promise<void> {
  const activityId = notificationId.slice(5);
  chrome.notifications.clear(notificationId);
  await dropAlert(notificationId);
  if (notificationId.startsWith("anot:")) {
    const userId = ((await chrome.storage.local.get("conectcrm-current-user"))["conectcrm-current-user"] as string | undefined) ?? null;
    // "Concluir" tira o lembrete; "Adiar" avisa de novo em 10 min.
    if (action === "done") await rpc("annotations.update", { id: activityId, patch: { remindAt: null } }, userId);
    else await rpc("annotations.snooze", { id: activityId, minutes: 10 }, userId);
    return;
  }
  if (notificationId.startsWith("todo:")) {
    const userId = ((await chrome.storage.local.get("conectcrm-current-user"))["conectcrm-current-user"] as string | undefined) ?? null;
    if (action === "done") await rpc("todo.taskUpdate", { id: activityId, patch: { done: true } }, userId);
    else await rpc("todo.snooze", { id: activityId, minutes: 10 }, userId);
    return;
  }
  {
    const userId = ((await chrome.storage.local.get("conectcrm-current-user"))["conectcrm-current-user"] as string | undefined) ?? null;
    if (action === "done") {
      await rpc("activities.setDone", { id: activityId, done: true }, userId);
      return;
    }
    const a = await rpc<{ title: string; due_at: string } | null>("activities.get", { id: activityId }, userId);
    if (!a) return;
    const snoozes = ((await chrome.storage.local.get(SNOOZE_KEY))[SNOOZE_KEY] as Snooze[] | undefined) ?? [];
    const when = new Date(a.due_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    snoozes.push({ activityId, at: new Date(Date.now() + 10 * 60_000).toISOString(), title: `Lembrete: ${a.title}`, text: `Atividade às ${when} (adiado)` });
    await chrome.storage.local.set({ [SNOOZE_KEY]: snoozes });
  }
}

chrome.notifications.onButtonClicked.addListener((notificationId, button) => {
  if (!notificationId.startsWith("task:") && !notificationId.startsWith("todo:") && !notificationId.startsWith("anot:")) return;
  void taskAction(notificationId, button === 0 ? "done" : "snooze").catch((e) => console.warn("Notificação:", e));
});

/** Abre (ou foca) o CRM; na tarefa, quando o aviso é de uma. */
async function openFromAlert(notificationId: string): Promise<void> {
  const query = notificationId.startsWith("task:")
    ? `?tarefa=${notificationId.slice(5)}`
    : notificationId.startsWith("todo:")
      ? `?todo=${notificationId.slice(5)}`
      : notificationId.startsWith("anot:")
        ? `?anotacao=${notificationId.slice(5)}`
        : notificationId.startsWith("card:")
          ? `?negocio=${notificationId.slice(5)}`
          : notificationId.startsWith("cfg:")
            ? `?config=${notificationId.slice(4)}`
            : "";
  const url = chrome.runtime.getURL(`${DASHBOARD}${query}`);
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL(`${DASHBOARD}*`) });
  const tab = tabs[0];
  if (tab?.id) {
    await chrome.tabs.update(tab.id, { url, active: true });
    if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true });
  } else await chrome.tabs.create({ url });
  chrome.notifications.clear(notificationId);
  await dropAlert(notificationId);
}

// Ações da janela de aviso (src/alert).
chrome.runtime.onMessage.addListener((msg: AlertActionMessage, _sender, sendResponse) => {
  if (msg?.target !== "background" || msg.kind !== "alert-action") return false;
  const run =
    msg.action === "open"
      ? openFromAlert(msg.id)
      : msg.action === "ok"
        ? (chrome.notifications.clear(msg.id), dropAlert(msg.id))
        : msg.action === "test"
          ? Promise.resolve(chromeNotify(`notify:teste-${Date.now()}`, "Teste de aviso do ConectCRM", "Se você está vendo isto, os avisos estão funcionando.", false))
          : taskAction(msg.id, msg.action);
  void Promise.resolve(run)
    .then(() => sendResponse({ ok: true }))
    .catch((e: unknown) => sendResponse({ ok: false, error: String(e) }));
  return true;
});

// Clique na notificação: abre (ou foca) o CRM já na tarefa.
chrome.notifications.onClicked.addListener((notificationId) => {
  if (!["task:", "todo:", "notify:", "anot:", "card:", "cfg:"].some((p) => notificationId.startsWith(p))) return;
  void openFromAlert(notificationId);
});
// Fechou o balão: sai da janela de aviso também.
chrome.notifications.onClosed.addListener((notificationId, byUser) => {
  if (byUser) void dropAlert(notificationId);
});

chrome.runtime.onInstalled.addListener(() => {
  void ensureOffscreen();
  scheduleAlarm();
});
chrome.runtime.onStartup.addListener(scheduleAlarm);
scheduleAlarm();
