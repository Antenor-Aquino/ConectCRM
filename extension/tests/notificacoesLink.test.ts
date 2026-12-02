import { describe, expect, it } from "vitest";
import { notificationLink } from "../src/lib/notifications";

describe("notificações que levam ao registro", () => {
  it("usa o link gravado; as antigas do Radar vão pelo título do cartão", () => {
    expect(notificationLink({ link: { type: "card", id: "c1" }, title: "Novo orçamento do Radar", message: "X" })).toEqual({ type: "card", id: "c1" });
    expect(notificationLink({ title: "Proposta recusada no portal", message: "EE ANGELO DE MIRANDA — Pedido 2026243984" })).toEqual({
      type: "card-title",
      id: "EE ANGELO DE MIRANDA — Pedido 2026243984",
    });
    expect(notificationLink({ title: "Radar: confirmar antes de criar", message: "1 orçamento" })).toEqual({ type: "settings", id: "integracoes" });
    expect(notificationLink({ title: "Backup feito", message: "ok" })).toBeUndefined();
  });
});
