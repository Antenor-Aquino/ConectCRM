// Menus que o administrador pode desligar (Configurações → Menus). Vale para
// todos os usuários desta instalação. Configurações e o usuário ficam sempre.
export const MENU_ITEMS = [
  { id: "funis", label: "Funis", group: "Menu principal" },
  { id: "tarefas", label: "Atividades", group: "Menu principal" },
  { id: "todo", label: "To Do", group: "Menu principal" },
  { id: "anotacoes", label: "Anotações", group: "Menu principal" },
  { id: "contatos", label: "Contatos", group: "Menu principal" },
  { id: "organizacoes", label: "Organizações", group: "Menu principal" },
  { id: "ged", label: "GED", group: "Menu principal" },
  { id: "relatorios", label: "Relatórios", group: "Menu principal" },
  { id: "criar", label: "Botão + (criar)", group: "Barra do topo" },
  { id: "ambiente", label: "Produção / Teste", group: "Barra do topo" },
  { id: "copiloto", label: "Copiloto", group: "Barra do topo" },
  { id: "notificacoes", label: "Notificações (sino)", group: "Barra do topo" },
  { id: "agenda", label: "Agenda", group: "Barra do topo" },
  { id: "lixeira", label: "Lixeira", group: "Barra do topo" },
] as const;

export type MenuId = (typeof MENU_ITEMS)[number]["id"];
export const MENU_IDS = MENU_ITEMS.map((m) => m.id) as MenuId[];
/** Evento da tela: menus mudaram (o topo recarrega). */
export const MENUS_CHANGED_EVENT = "conectcrm:menus-changed";

/** Lista salva → só ids conhecidos; Funis e Atividades não saem juntos com tudo (sempre sobra uma tela). */
export function cleanHidden(list: unknown): MenuId[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((x): x is MenuId => typeof x === "string" && (MENU_IDS as string[]).includes(x)))];
}

/** Primeira tela visível (para quando a tela aberta foi desligada). */
export function firstVisibleTab(hidden: MenuId[]): string {
  return MENU_ITEMS.find((m) => m.group === "Menu principal" && !hidden.includes(m.id))?.id ?? "configuracoes";
}
