// Central de notificações (portada da gestao-financeira-extensao): avisos de
// processos sem interação direta (backup automático, lembretes, importações).
// Ficam em chrome.storage.local deste computador. "Limpar tudo" no sino só
// esconde (cleared); o histórico continua até sair do limite.
export type NotificationKind = "success" | "error" | "info";

/** Para onde a notificação leva ao clicar (cartão, atividade, tarefa do To Do, anotação ou seção de Configurações). */
export interface NotificationLink {
  /** "card-title": avisos antigos do Radar (antes do link), achados pelo título do cartão. */
  type: "card" | "card-title" | "activity" | "todo" | "annotation" | "settings";
  id: string;
}

export interface AppNotification {
  link?: NotificationLink;
  id: string;
  kind: NotificationKind;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  cleared: boolean;
}

export const NOTIFICATIONS_KEY = "conectcrm-notifications";
const MAX_STORED = 200;

export async function listNotifications(): Promise<AppNotification[]> {
  return ((await chrome.storage.local.get(NOTIFICATIONS_KEY))[NOTIFICATIONS_KEY] as AppNotification[] | undefined) ?? [];
}

export async function addNotification(input: { kind: NotificationKind; title: string; message: string; link?: NotificationLink }): Promise<void> {
  const next: AppNotification = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), read: false, cleared: false, ...input };
  await chrome.storage.local.set({ [NOTIFICATIONS_KEY]: [next, ...(await listNotifications())].slice(0, MAX_STORED) });
}

export async function markAllRead(): Promise<void> {
  await chrome.storage.local.set({ [NOTIFICATIONS_KEY]: (await listNotifications()).map((n) => ({ ...n, read: true })) });
}

export async function clearNotifications(): Promise<void> {
  await chrome.storage.local.set({ [NOTIFICATIONS_KEY]: (await listNotifications()).map((n) => ({ ...n, read: true, cleared: true })) });
}

export async function markRead(id: string, read = true): Promise<void> {
  await chrome.storage.local.set({ [NOTIFICATIONS_KEY]: (await listNotifications()).map((n) => (n.id === id ? { ...n, read } : n)) });
}

/** Ordem do sino: não lidas primeiro, depois as lidas; em cada grupo, da mais nova para a mais antiga. */
export function sortNotifications<T extends Pick<AppNotification, "read" | "createdAt">>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(a.read) - Number(b.read) || b.createdAt.localeCompare(a.createdAt));
}

const RADAR_TITLES = ["Novo orçamento do Radar", "Proposta enviada no portal", "Proposta aprovada no portal", "Proposta recusada no portal", "Orçamento cancelado no portal"];

/** Destino da notificação; as do Radar de antes desta versão levam ao cartão pelo título. */
export function notificationLink(n: Pick<AppNotification, "link" | "title" | "message">): NotificationLink | undefined {
  if (n.link) return n.link;
  if (RADAR_TITLES.includes(n.title) && n.message.trim()) return { type: "card-title", id: n.message.trim() };
  if (n.title === "Radar: confirmar antes de criar") return { type: "settings", id: "integracoes" };
  return undefined;
}
