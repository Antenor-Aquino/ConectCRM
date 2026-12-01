import { describe, expect, it } from "vitest";
import { hiddenMenus, setHiddenMenus } from "../src/db/menus";
import { cleanHidden, firstVisibleTab } from "../src/lib/menus";
import { createUser } from "../src/db/users";
import { methods } from "../src/rpc/methods";
import { freshDb } from "./helpers";

describe("Configurações → Menus", () => {
  it("guarda só ids conhecidos, sem repetir; a primeira tela visível muda", async () => {
    const { db, ctx } = await freshDb();
    expect(hiddenMenus(db)).toEqual([]);
    expect(setHiddenMenus(db, ctx, ["ged", "anotacoes", "ged", "xyz"])).toEqual(["ged", "anotacoes"]);
    expect(hiddenMenus(db)).toEqual(["ged", "anotacoes"]);
    expect(cleanHidden("lixo")).toEqual([]);
    expect(firstVisibleTab(["funis"])).toBe("tarefas");
    expect(firstVisibleTab([])).toBe("funis");
  });

  it("só o administrador muda", async () => {
    const { db, ctx: sys } = await freshDb();
    const admin = createUser(db, sys, { name: "Antenor", role: "admin" });
    const vend = createUser(db, sys, { name: "Bia", role: "vendedor" });
    expect(() => methods["menus.setHidden"](db, { ...sys, userId: vend }, { hidden: ["ged"] })).toThrow();
    expect(methods["menus.setHidden"](db, { ...sys, userId: admin }, { hidden: ["ged"] })).toEqual(["ged"]);
    expect(methods["menus.hidden"](db)).toEqual(["ged"]);
  });
});
