import { describe, expect, it } from "vitest";
import { DH_EMI_MARGIN_MS, dpsIssueTime, internetNow } from "../src/lib/nfse/clock";

const head = (date: string | null, fail = false) =>
  (async () => {
    if (fail) throw new Error("sem rede");
    return { headers: { get: (k: string) => (k === "date" ? date : null) } } as unknown as Response;
  }) as unknown as typeof fetch;

describe("NFS-e: hora da emissão (dhEmi) contra relógio adiantado (E0008)", () => {
  it("relógio do computador adiantado: usa o da internet, com folga", async () => {
    const pc = new Date("2026-12-04T13:10:00Z"); // 10 min adiantado
    const r = await dpsIssueTime(head("Fri, 04 Dec 2026 13:00:00 GMT"), pc);
    expect(r.at.getTime()).toBeLessThanOrEqual(new Date("2026-12-04T13:00:00Z").getTime() - DH_EMI_MARGIN_MS + 5_000);
    expect(r.skewMs! / 60_000).toBeGreaterThan(9);
  });
  it("relógio certo ou sem internet: o do computador, com folga", async () => {
    const pc = new Date("2026-12-04T13:00:00Z");
    expect((await dpsIssueTime(head("Fri, 04 Dec 2026 13:05:00 GMT"), pc)).at.toISOString()).toBe("2026-12-04T12:58:00.000Z");
    expect(await dpsIssueTime(head(null, true), pc)).toEqual({ at: new Date("2026-12-04T12:58:00.000Z"), skewMs: null });
    expect(await internetNow(head("lixo"))).toBeNull();
  });
});
