// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { sortNotifications } from "../src/lib/notifications";

const KEY = "conectcrm-notifications";
const store: Record<string, unknown> = {};
const listeners: ((c: Record<string, unknown>, area: string) => void)[] = [];
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      get: async (k: string) => ({ [k]: store[k] }),
      set: async (o: Record<string, unknown>) => {
        Object.assign(store, o);
        for (const l of listeners) l(Object.fromEntries(Object.keys(o).map((k) => [k, { newValue: o[k] }])), "local");
      },
    },
    onChanged: { addListener: (l: (typeof listeners)[number]) => listeners.push(l), removeListener() {} },
  },
};

import { NotificationBell } from "../src/dashboard/components/NotificationBell";

afterEach(cleanup);
const n = (id: string, at: string, read: boolean) => ({ id, kind: "info", title: id, message: "", createdAt: at, read, cleared: false });
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));

describe("sino: não lidas primeiro", () => {
  it("ordena não lidas (mais novas primeiro) e depois as lidas", () => {
    const l = [n("a", "2026-12-07T10:51:00Z", true), n("b", "2026-12-07T10:28:00Z", false), n("c", "2026-12-07T09:55:00Z", false), n("d", "2026-12-07T11:00:00Z", true)];
    expect(sortNotifications(l).map((x) => x.id)).toEqual(["b", "c", "d", "a"]);
  });

  it("marcar como lida (ou não lida) reordena na hora", async () => {
    store[KEY] = [n("Calendly", "2026-12-07T10:51:00Z", false), n("Recusada", "2026-12-07T10:28:00Z", false), n("Lembrete", "2026-12-07T09:55:00Z", true)];
    render(<NotificationBell />);
    await settle();
    fireEvent.click(document.querySelector('[title="Notificações"]')!);
    const order = () => [...document.querySelectorAll("[data-notification]")].map((e) => (e as HTMLElement).dataset.notification);
    expect(order()).toEqual(["Calendly", "Recusada", "Lembrete"]);
    fireEvent.click(document.querySelector('[data-notification="Calendly"] [data-notification-toggle-read]')!);
    await settle();
    expect(order()).toEqual(["Recusada", "Calendly", "Lembrete"]);
    fireEvent.click(document.querySelector('[data-notification="Lembrete"] [data-notification-toggle-read]')!);
    await settle();
    expect(order()).toEqual(["Recusada", "Lembrete", "Calendly"]);
  });

  it("clicar na notificação sem tela marca como lida; clicar de novo, como não lida", async () => {
    store[KEY] = [n("Backup concluído", "2026-12-07T08:51:00Z", false), n("Agenda de hoje", "2026-12-07T08:00:00Z", false)];
    render(<NotificationBell />);
    await settle();
    fireEvent.click(document.querySelector('[title="Notificações"]')!);
    const item = (t: string) => document.querySelector(`[data-notification="${t}"]`) as HTMLElement;
    fireEvent.click(item("Backup concluído").querySelector("[data-notification-toggle]")!);
    await settle();
    expect(item("Backup concluído").dataset.read).toBe("1");
    expect([...document.querySelectorAll("[data-notification]")].map((e) => (e as HTMLElement).dataset.notification)).toEqual(["Agenda de hoje", "Backup concluído"]);
    fireEvent.click(item("Backup concluído").querySelector("[data-notification-toggle]")!);
    await settle();
    expect(item("Backup concluído").dataset.read).toBe("0");
  });
});
