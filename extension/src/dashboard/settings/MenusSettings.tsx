// Configurações → Menus: ligar e desligar menus do topo para todos os usuários.
import { useEffect, useState } from "react";
import { TaPanel } from "@tailadmin";
import { call } from "../../rpc/client";
import { MENU_ITEMS, MENUS_CHANGED_EVENT, type MenuId } from "../../lib/menus";
import { errorText } from "../../lib/errors";
import { useSession } from "../session";
import { Switch } from "../ui/Switch";

export function MenusSettings() {
  const { user } = useSession();
  const admin = user.role === "admin";
  const [hidden, setHidden] = useState<MenuId[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void call("menus.hidden").then(setHidden);
  }, []);
  const toggle = async (id: MenuId, on: boolean) => {
    const next = on ? hidden.filter((x) => x !== id) : [...hidden, id];
    const mainLeft = MENU_ITEMS.filter((m) => m.group === "Menu principal" && !next.includes(m.id));
    if (!mainLeft.length) return setError("Deixe ao menos um item do menu principal ligado.");
    try {
      setHidden(await call("menus.setHidden", { hidden: next }));
      setError(null);
      window.dispatchEvent(new Event(MENUS_CHANGED_EVENT));
    } catch (e) {
      setError(errorText(e));
    }
  };
  const groups = [...new Set(MENU_ITEMS.map((m) => m.group))];
  return (
    <TaPanel title="Menus" subtitle="Escolha o que aparece no topo do CRM. Vale para todos os usuários desta instalação; Configurações e o usuário ficam sempre.">
      {!admin && <p className="mb-3 rounded-lg bg-warning-50 px-3 py-2 text-theme-sm text-warning-800">Só o administrador muda os menus.</p>}
      {error && <p className="mb-3 rounded-lg bg-error-50 px-3 py-2 text-theme-sm text-error-700">{error}</p>}
      <div className="grid gap-6 md:grid-cols-2">
        {groups.map((g) => (
          <div key={g}>
            <p className="mb-2 text-theme-xs font-semibold uppercase tracking-wide text-gray-500">{g}</p>
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {MENU_ITEMS.filter((m) => m.group === g).map((m) => (
                <li key={m.id} className="flex items-center justify-between py-2.5 text-theme-sm text-gray-700 dark:text-gray-300" data-menu-toggle={m.id}>
                  {m.label}
                  <Switch checked={!hidden.includes(m.id)} disabled={!admin} onChange={(v) => void toggle(m.id, v)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-4 text-theme-xs text-gray-500">Desligar só esconde o botão: nada é apagado, e os dados continuam disponíveis por outros caminhos (cartões, pesquisa, Copiloto).</p>
    </TaPanel>
  );
}
