import { describe, expect, it } from "vitest";
import { hiddenPipelines, setPipelineHidden } from "../src/db/menus";
import { createPipeline } from "../src/db/pipelines";
import { createUser } from "../src/db/users";
import { freshDb } from "./helpers";

describe("funis ocultos", () => {
  it("cada usuário tem a sua lista; marcar e desmarcar", async () => {
    const { db, ctx: sys } = await freshDb();
    const a = { ...sys, userId: createUser(db, sys, { name: "Antenor", role: "admin" }) };
    const b = { ...sys, userId: createUser(db, sys, { name: "Bia", role: "vendedor" }) };
    const easy = createPipeline(db, a, { name: "EasySchool", type: "comercial", stages: [{ name: "A" }] });
    const cert = createPipeline(db, a, { name: "Certificados", type: "comercial", stages: [{ name: "A" }] });
    expect(setPipelineHidden(db, a, easy, true)).toEqual([easy]);
    expect(setPipelineHidden(db, a, cert, true)).toEqual([easy, cert]);
    expect(setPipelineHidden(db, a, easy, false)).toEqual([cert]);
    expect(hiddenPipelines(db, a)).toEqual([cert]);
    expect(hiddenPipelines(db, b)).toEqual([]);
    expect(() => setPipelineHidden(db, a, "x", true)).toThrow(/Funil não encontrado/);
  });
});
