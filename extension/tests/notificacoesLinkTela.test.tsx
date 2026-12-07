// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const store: Record<string, unknown> = {
  "conectcrm-notifications": [
    { id: "n1", kind: "info", title: "Novo orçamento do Radar", message: "EE ANGELO DE MIRANDA — Pedido 2026243984", createdAt: "2026-12-02T16:38:00Z", read: false, cleared: false, link: { type: "card", id: "c1" } },
    { id: "n2", kind: "success", title: "Backup feito", message: "ok", createdAt: "2026-12-02T10:00:00Z", read: false, cleared: false },
  ],
};
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => Object.assign(store, o) },
    onChanged: { addListener() {}, removeListener() {} },
  },
};

import { NotificationBell } from "../src/dashboard/components/NotificationBell";

afterEach(cleanup);

describe("sino: clicar leva ao registro", () => {
  it("notificação com destino abre o cartão e fica lida; a sem destino não é clicável", async () => {
    const onOpen = vi.fn();
    render(<NotificationBell onOpen={onOpen} />);
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    fireEvent.click(document.querySelector('[title="Notificações"]')!);
    const links = document.querySelectorAll("[data-notification-link]");
    expect(links).toHaveLength(1);
    fireEvent.click(links[0]!);
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    expect(onOpen).toHaveBeenCalledWith({ type: "card", id: "c1" });
    expect((store["conectcrm-notifications"] as { id: string; read: boolean }[]).find((n) => n.id === "n1")!.read).toBe(true);
  });
});
