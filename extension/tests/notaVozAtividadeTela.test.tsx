// @vitest-environment jsdom
// A tela da atividade abre preenchida com o pedido feito por voz na nota.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/rpc/client", () => ({
  call: vi.fn(async (method: string) => {
    if (method === "activityTypes.list")
      return [
        { id: "t1", name: "Tarefa", is_meeting: 0, icon: "check" },
        { id: "t2", name: "Ligação", is_meeting: 0, icon: "phone" },
      ];
    if (method === "customFields.list") return [];
    if (method === "cards.get") return { id: "c1", title: "EE Professora Celina Machado", person_id: "p1" };
    if (method === "contactMessages.context")
      return {
        current: null,
        recipients: [
          { id: "p1", name: "Rozi", phone: "+5531985620179" },
          { id: "p2", name: "Rosineire Freitas", phone: "+5531988157365" },
        ],
      };
    if (/\.list$|\.search$|forActivity$/.test(method)) return [];
    return undefined;
  }),
  DATA_CHANGED_EVENT: "data-changed",
  TRASH_EVENT: "trash",
}));
vi.mock("../src/dashboard/session", () => ({
  useSession: () => ({ user: { id: "u1", name: "Antenor", role: "admin" }, users: [], label: (u: { name: string }) => u.name }),
}));
vi.mock("../src/lib/notify/settings", async (orig) => ({
  ...((await orig()) as object),
  loadNotifySettings: async () => ({ defaults: [], chrome: true, contact: { template: "Olá {{primeiro_nome}}", minutes: 60, senderId: null }, email: { enabled: false, to: "" }, whatsapp: {}, calendarEmailBackup: false }),
  activeSettings: (s: unknown) => s,
}));
vi.mock("../src/lib/whatsappSenders", () => ({ loadSenders: async () => ({ senders: [] }) }));
vi.mock("../src/lib/calendar", () => ({
  busyRanges: vi.fn(),
  calendarConnected: async () => false,
  computeFreeSlots: vi.fn(),
  connectCalendar: vi.fn(),
  createCalendarEvent: vi.fn(),
  googleClientConfigured: () => false,
  googleCalendarConfigured: () => false,
  googleMultiConfigured: () => false,
  listGoogleAccounts: async () => [],
  removeGoogleAccount: async () => undefined,
  listCalendars: async () => [],
  PROVIDER_LABEL: { google: "Google Agenda", outlook: "Outlook" },
}));

import { TaskModal } from "../src/dashboard/tasks/TaskModal";

afterEach(cleanup);
(globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {}, removeListener() {} } }, runtime: { getURL: (p: string) => p } };
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 750))));

describe("atividade pedida por voz", () => {
  it("abre com tipo, título, data/hora e lembrete pelo WhatsApp para o contato dito", async () => {
    render(
      <TaskModal
        request={{
          dealId: "c1",
          voice: {
            typeId: "t2",
            title: "Solicitar à Rose a emissão do contrato",
            description: "Para emitir boleto e nota fiscal.",
            when: new Date(2026, 11, 3, 10, 30),
            timeGiven: true,
            durationMin: null,
            whatsapp: true,
            minutesBefore: 120,
            contactName: "Rosineire",
          },
        }}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    );
    await settle();
    expect((screen.getByPlaceholderText("Nome da atividade") as HTMLInputElement).value).toBe("Solicitar à Rose a emissão do contrato");
    expect(document.querySelector("[data-voice-activity]")?.textContent).toContain("Preenchida pelo áudio da nota");
    const contactSwitch = document.querySelector("[data-contact-toggle] [role=switch]")!;
    expect(contactSwitch.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[data-contact-card]")).toBeTruthy();
    const selects = [...document.querySelectorAll("select")] as HTMLSelectElement[];
    // Tipo "Ligação" escolhido; lembrete para a Rosineire, 2 horas antes.
    expect(screen.getAllByText("Ligação").length).toBeGreaterThan(0);
    expect(selects[0]!.value).toBe("p2");
    expect(selects[1]!.value).toBe("h");
    expect([...document.querySelectorAll("[data-contact-card] input")].some((i) => (i as HTMLInputElement).value === "2")).toBe(true);
  });
});
