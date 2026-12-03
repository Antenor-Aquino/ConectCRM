// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let hidden: string[] = [];
vi.mock("../src/rpc/client", () => ({
  call: vi.fn(async (m: string, p: { id: string; hidden: boolean }) => {
    if (m === "pipelines.hiddenForMe") return hidden;
    if (m === "pipelines.setHiddenForMe") hidden = p.hidden ? [...hidden, p.id] : hidden.filter((x) => x !== p.id);
    return hidden;
  }),
}));
vi.mock("../src/dashboard/board/Board", () => ({ Board: () => null }));
vi.mock("../src/dashboard/cards/CardDetail", () => ({ CardDetail: () => null }));
vi.mock("../src/dashboard/board/PipelineSettingsModal", () => ({ PipelineSettingsModal: () => null }));
vi.mock("../src/dashboard/board/FunnelStatsModal", () => ({ FunnelStatsModal: () => null }));
vi.mock("../src/dashboard/components/NewPipelineModal", () => ({ NewPipelineModal: () => null }));

import { FunnelsView } from "../src/dashboard/components/FunnelsView";
import type { Pipeline } from "../src/db/pipelines";

afterEach(cleanup);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const P = (id: string, name: string, type = "comercial") => ({ id, name, type }) as Pipeline;

describe("funis ocultos (tela)", () => {
  it("ocultar some da lista; o botão do grupo mostra os ocultos marcados", async () => {
    hidden = [];
    localStorage.clear();
    const pipes = [P("p1", "Certificados"), P("p2", "EasySchool"), P("p3", "PowerCubus"), P("p4", "Casa", "projeto")];
    render(<FunnelsView pipelines={pipes} selected={pipes[2]!} onSelect={() => {}} refreshKey={0} onChanged={() => {}} onCreateCard={() => {}} openCardId={null} onOpenCard={() => {}} />);
    await settle();
    const names = () => [...document.querySelectorAll("[data-funnel-item]")].map((e) => (e as HTMLElement).dataset.funnelItem);
    expect(names()).toEqual(["Certificados", "EasySchool", "PowerCubus", "Casa"]);
    expect(document.querySelector('[data-funnel-show-hidden="comercial"]')).toBeNull();
    fireEvent.click(document.querySelector('[data-funnel-hide="EasySchool"]')!);
    await settle();
    expect(names()).toEqual(["Certificados", "PowerCubus", "Casa"]);
    const btn = document.querySelector('[data-funnel-show-hidden="comercial"]') as HTMLElement;
    expect(btn.textContent).toContain("1");
    fireEvent.click(btn);
    expect(names()).toEqual(["Certificados", "EasySchool", "PowerCubus", "Casa"]);
    expect(document.querySelector('[data-funnel-item="EasySchool"]')!.textContent).toContain("oculto");
    // Deixar de ocultar
    fireEvent.click(document.querySelector('[data-funnel-hide="EasySchool"]')!);
    await settle();
    expect(document.querySelector('[data-funnel-show-hidden="comercial"]')).toBeNull();
    expect(names()).toContain("EasySchool");
  });
});
