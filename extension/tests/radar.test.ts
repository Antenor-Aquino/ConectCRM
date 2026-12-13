// Radar Caixa Escolar MG (spec 25): orçamentos viram cartões, sem duplicar, e só avançam até o resultado.
import { describe, expect, it } from "vitest";
import { listActivities } from "../src/db/activities";
import { createCustomField, getCustomValues, setCustomValues } from "../src/db/customFields";
import { updateRow } from "../src/db/repo";
import { createTag, getEntityTags } from "../src/db/tags";
import { getOrganization } from "../src/db/contacts";
import { createCard, deleteCard, getCardRow, setCardStatus } from "../src/db/deals";
import { listNotes } from "../src/db/notes";
import { createPipeline, listStages } from "../src/db/pipelines";
import { radarDuplicados, radarResolverDuplicado, radarResumo, syncRadar, type RadarOportunidade, type RadarSyncConfig } from "../src/db/radar";
import { many, one } from "../src/db/sql";
import { createUser } from "../src/db/users";
import { freshDb } from "./helpers";

const ATIVADO = "2026-11-01T00:00:00.000Z";
const FUTURO = new Date(Date.now() + 5 * 86_400_000).toISOString();

const op = (over: Partial<RadarOportunidade> = {}): RadarOportunidade => ({
  id: 401,
  pedido: "2026230001",
  escola: "EE DR ANTONIO BATISTA DO NASCIMENTO",
  municipio: "Juiz de Fora",
  grupo: "Serviços Operacionais Contínuos",
  link: "https://caixaescolar.educacao.mg.gov.br/compras/orcamentos?budgetOrder=2026230001&page=1&limit=10&sortBy=:",
  emailEscola: "escola.248479@educacao.mg.gov.br",
  cnpjEscola: "",
  censo: { inep: "31248479", nome: "EE DR ANTONIO", turmas: 22, endereco: "R DAS FLORES, 10, CENTRO - Juiz de Fora/MG, CEP 36010-000", telefone: "(32) 33351195" },
  termos: ["grade horária"],
  iniciativa: "",
  itens: [{ descricao: "Software de grade horária escolar", tipo: "Software", quantidade: "1.00", unidade: "Unidade", garantia: "Suporte técnico por 12 meses" }],
  valorEstimado: 1,
  prazoEnvio: FUTURO,
  entrega: FUTURO,
  encontradoEm: "2026-11-20T10:00:00",
  situacao: "nova",
  arquivado: false,
  foraDaListagem: false,
  statusPortal: null,
  meuValor: null,
  apuracao: null,
  ...over,
});

async function setup(over: Partial<RadarSyncConfig> = {}) {
  const { db, ctx: sys } = await freshDb();
  const me = createUser(db, sys, { name: "Antenor", role: "admin" });
  const ctx = { ...sys, userId: me };
  const pid = createPipeline(db, ctx, {
    name: "PowerCubus",
    type: "comercial",
    stages: [{ name: "Prospect" }, { name: "Licitação" }, { name: "Proposta" }, { name: "Ganhos MG" }],
  });
  const st = Object.fromEntries(listStages(db, pid).map((s) => [s.name, s.id]));
  const cfg: RadarSyncConfig = {
    pipelineId: pid,
    stageEntrada: st["Licitação"],
    stageEnviada: st["Proposta"],
    stageGanha: st["Ganhos MG"],
    termos: [],
    inicio: "abertas",
    ativadoEm: ATIVADO,
    ...over,
  };
  const dealOf = (id: number) =>
    one<{ local_id: string }>(db, "SELECT local_id FROM external_ref WHERE provider = 'radar' AND entity_type = 'deal' AND external_id = ? AND deleted_at IS NULL", String(id))?.local_id;
  const fSgd = createCustomField(db, ctx, { entity: "deal", name: "Processo SGD", fieldType: "text" });
  const fTur = createCustomField(db, ctx, { entity: "deal", name: "Qtd Turmas", fieldType: "number" });
  const tagMG = createTag(db, ctx, { entity: "deal", name: "MG" });
  return { db, ctx, pid, st, cfg, dealOf, fSgd, fTur, tagMG };
}

describe("Radar Caixa Escolar MG", () => {
  it("cria o cartão na etapa de entrada com a escola como organização; repetir não duplica", async () => {
    const { db, ctx, st, cfg, dealOf } = await setup();
    const r = syncRadar(db, ctx, cfg, [op()]);
    expect(r).toMatchObject({ created: 1, updated: 0, errors: [] });
    const card = getCardRow(db, dealOf(401)!)!;
    expect(card).toMatchObject({ title: "EE DR ANTONIO BATISTA DO NASCIMENTO — Pedido 2026230001", stage_id: st["Licitação"], value_cents: 0, status: "open", origin: "Radar Caixa Escolar MG" });
    expect(card.expected_close_at).toBe(FUTURO);
    const [tarefa] = listActivities(db, { dealId: card.id });
    expect(tarefa).toMatchObject({ title: "Enviar proposta no portal — pedido 2026230001", due_at: FUTURO, done: 0 });
    expect(card.description).toContain("Turmas (Censo): 22 · INEP: 31248479");
    expect(card.description).toContain("Abrir no portal: https://caixaescolar");
    const org = getOrganization(db, card.organization_id!)!;
    expect(org).toMatchObject({ name: "EE DR ANTONIO BATISTA DO NASCIMENTO", city: "Juiz de Fora", email: "escola.248479@educacao.mg.gov.br" });
    expect(syncRadar(db, ctx, cfg, [op()])).toMatchObject({ created: 0, updated: 0 });
    expect(radarResumo(db)).toEqual({ cartoes: 1, abertos: 1 });
  });

  it("a mesma escola em dois orçamentos fica numa organização só", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002" })]);
    expect(getCardRow(db, dealOf(401)!)!.organization_id).toBe(getCardRow(db, dealOf(402)!)!.organization_id);
  });

  it("proposta enviada move para Proposta com o valor e fica Pendente; aprovada vai para Ganhos MG como Pendente; nunca volta", async () => {
    const { db, ctx, st, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op()]);
    const enviada = syncRadar(db, ctx, cfg, [op({ statusPortal: "ENVI", foraDaListagem: true, meuValor: 887 })]);
    expect(enviada.items.map((i) => i.kind)).toEqual(["sent"]);
    let card = getCardRow(db, dealOf(401)!)!;
    expect(card).toMatchObject({ stage_id: st["Proposta"], value_cents: 88700, status: "pending", closed_at: null });
    expect(listActivities(db, { dealId: card.id })[0]).toMatchObject({ done: 1 }); // tarefa do prazo concluída
    const mapa = {
      total: 2, posicao: 1, meuValor: 887, vencedor: "MINHA EMPRESA", valorVencedor: 887, venci: true,
      participantes: [
        { nome: "MINHA EMPRESA", valor: 887, posicao: 1, vencedor: true, eu: true },
        { nome: "CONCORRENTE X", valor: 950, posicao: 2, vencedor: false, eu: false },
      ],
    };
    syncRadar(db, ctx, cfg, [op({ statusPortal: "APRO", foraDaListagem: true, meuValor: 887, apuracao: mapa })]);
    card = getCardRow(db, dealOf(401)!)!;
    expect(card).toMatchObject({ stage_id: st["Ganhos MG"], status: "pending", closed_at: null });
    const notas = listNotes(db, "deal", card.id).filter((n) => n.body.startsWith("Resultado no portal"));
    expect(notas).toHaveLength(1);
    expect(notas[0]!.body).toContain("você venceu");
    // De novo (ou um status "anterior" vindo atrasado): nada muda, nota não repete.
    expect(syncRadar(db, ctx, cfg, [op({ statusPortal: "ENVI", foraDaListagem: true, meuValor: 887, apuracao: mapa })])).toMatchObject({ updated: 0 });
    expect(getCardRow(db, card.id)).toMatchObject({ stage_id: st["Ganhos MG"], status: "pending" });
    // 3 do orçamento + status (Nova, Nova → Enviada, Enviada → Aprovada) + mapa, sem repetir.
    expect(listNotes(db, "deal", card.id)).toHaveLength(7);
    expect(listNotes(db, "deal", card.id).filter((n) => n.body.startsWith("Status no portal")).map((n) => n.body.split(": ").slice(1).join(": ").replace(/ em .*/, ""))).toEqual(
      expect.arrayContaining(["Nova → Enviada", "Enviada → Aprovada"]),
    );
  });

  it("recusada e cancelada ficam Pendente, com o motivo na nota do resultado", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002" })]);
    syncRadar(db, ctx, cfg, [
      op({ statusPortal: "RECU", foraDaListagem: true, apuracao: { total: 2, posicao: 2, meuValor: 900, vencedor: "CONCORRENTE X", valorVencedor: 850, venci: false, participantes: [] } }),
      op({ id: 402, pedido: "2026230002", statusPortal: "CANC", foraDaListagem: true, motivoCancelamento: "Escola desistiu da compra" }),
    ]);
    expect(getCardRow(db, dealOf(401)!)).toMatchObject({ status: "pending", loss_note: null });
    expect(getCardRow(db, dealOf(402)!)).toMatchObject({ status: "pending" });
    expect(listNotes(db, "deal", dealOf(401)!).some((n) => n.body.includes("RECUSADA"))).toBe(true);
    expect(listNotes(db, "deal", dealOf(402)!).some((n) => n.body.includes("Motivo: Escola desistiu da compra"))).toBe(true);
  });

  it("cartão fechado à mão não é alterado; cartão excluído não volta", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002" })]);
    setCardStatus(db, ctx, dealOf(401)!, { status: "lost", lossNote: "Sem interesse" });
    deleteCard(db, ctx, dealOf(402)!);
    const r = syncRadar(db, ctx, cfg, [op({ statusPortal: "APRO", foraDaListagem: true }), op({ id: 402, pedido: "2026230002" })]);
    expect(r.created).toBe(0);
    expect(getCardRow(db, dealOf(401)!)).toMatchObject({ status: "lost", loss_note: "Sem interesse" });
  });

  it("filtros: palavras-chave, descartados, arquivados sem status e o ponto de partida", async () => {
    const antigo = { encontradoEm: "2026-10-01T10:00:00" };
    const lista = [
      op({ id: 1, termos: ["certificado"] }), // fora das palavras-chave escolhidas
      op({ id: 2, situacao: "descartada" }),
      op({ id: 3, arquivado: true }),
      op({ id: 4, ...antigo }), // antigo, ainda no prazo
      op({ id: 5, ...antigo, foraDaListagem: true, statusPortal: "RECU", situacao: "tratada" }), // antigo, encerrado
      op({ id: 6, ...antigo, foraDaListagem: true, statusPortal: "ENVI", situacao: "tratada" }), // antigo, aguardando resultado
      op({ id: 7 }), // novo
    ];
    const ids = async (inicio: RadarSyncConfig["inicio"]) => {
      const { db, ctx, cfg, dealOf } = await setup({ inicio, termos: ["Grade Horaria"] });
      syncRadar(db, ctx, cfg, lista);
      return lista.map((o) => o.id).filter((id) => dealOf(id));
    };
    expect(await ids("novas")).toEqual([7]);
    expect(await ids("abertas")).toEqual([4, 6, 7]);
    expect(await ids("historico")).toEqual([4, 5, 6, 7]);
    const { db, ctx, cfg } = await setup({ inicio: "novas", termos: ["Grade Horaria"] });
    const r = syncRadar(db, ctx, cfg, lista);
    expect(r).toMatchObject({ recebidos: 7, created: 1, fora: { termos: 1, descartada: 1, arquivada: 1, inicio: 3 } });
  });

  it("histórico: encerrado entra já Pendente; funil inexistente dá erro claro", async () => {
    const { db, ctx, cfg, dealOf } = await setup({ inicio: "historico" });
    syncRadar(db, ctx, cfg, [op({ statusPortal: "APRO", foraDaListagem: true, meuValor: 500 })]);
    expect(getCardRow(db, dealOf(401)!)).toMatchObject({ status: "pending", value_cents: 50000 });
    expect(() => syncRadar(db, ctx, { ...cfg, pipelineId: "nao-existe" }, [op()])).toThrow(/funil/);
  });

  it("notas do processo, garantia e contato; Processo SGD, Qtd Turmas e etiquetas MG e Pública", async () => {
    const { db, ctx, cfg, dealOf, fSgd, fTur, tagMG } = await setup();
    syncRadar(db, ctx, cfg, [op()]);
    const id = dealOf(401)!;
    const notas = listNotes(db, "deal", id).map((n) => n.body).filter((b) => !b.startsWith("Status no portal"));
    expect(notas).toHaveLength(3);
    expect(notas.find((b) => b.startsWith("Descrição do processo"))).toContain("Software de grade horária escolar");
    expect(notas.find((b) => b.startsWith("Garantia exigida"))).toContain("Suporte técnico por 12 meses");
    const contato = notas.find((b) => b.startsWith("Contato e prazos"))!;
    expect(contato).toContain("E-mail da escola: escola.248479@educacao.mg.gov.br");
    expect(contato).toMatch(/Envio da proposta: \d{2}\/\d{2}\/\d{4}/);
    expect(contato).toMatch(/Entrega: \d{2}\/\d{2}\/\d{4}/);
    expect(contato).toContain(`Link da oportunidade: ${op().link}`);
    expect(getCustomValues(db, id)).toMatchObject({ [fSgd]: "2026230001", [fTur]: 22 });
    const tags = getEntityTags(db, id);
    expect(tags.map((t) => t.name).sort()).toEqual(["MG", "Pública"]);
    expect(tags.find((t) => t.name === "MG")!.id).toBe(tagMG); // usa a etiqueta que já existe
    syncRadar(db, ctx, cfg, [op()]);
    expect(listNotes(db, "deal", id)).toHaveLength(4); // 3 + status "Nova"; não repete
  });

  it("cartões importados antes recebem notas, campos e etiquetas uma vez, sem apagar o que o usuário preencheu", async () => {
    const { db, ctx, cfg, dealOf, fSgd, fTur } = await setup();
    syncRadar(db, ctx, cfg, [op()]);
    const id = dealOf(401)!;
    // Simula um cartão da versão anterior: sem o marcador x, sem notas, campos e etiquetas.
    const r = one<{ id: string; source_updated_at: string }>(db, "SELECT id, source_updated_at FROM external_ref WHERE provider = 'radar' AND entity_type = 'deal'")!;
    const { x: _x, ...antes } = JSON.parse(r.source_updated_at) as Record<string, unknown>;
    updateRow(db, ctx, "external_ref", r.id, { source_updated_at: JSON.stringify(antes) });
    db.exec("UPDATE note SET deleted_at = '2026-01-01' ; UPDATE entity_tag SET deleted_at = '2026-01-01'; UPDATE custom_field_value SET deleted_at = '2026-01-01'");
    setCustomValues(db, ctx, "deal", id, { [fTur]: 30 });
    expect(syncRadar(db, ctx, cfg, [op()])).toMatchObject({ updated: 1 });
    expect(listNotes(db, "deal", id)).toHaveLength(3);
    expect(getCustomValues(db, id)).toMatchObject({ [fSgd]: "2026230001", [fTur]: 30 });
    expect(getEntityTags(db, id)).toHaveLength(2);
    expect(syncRadar(db, ctx, cfg, [op()])).toMatchObject({ updated: 0 });
  });

  it("cartões de antes da 0.2.164: link na nota de contato e enviada aberta vira Pendente, uma vez", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002", statusPortal: "ENVI", foraDaListagem: true })]);
    // Simula cartões da 0.2.163: sem os marcadores l e q, nota sem link, enviada ainda aberta.
    for (const x of many<{ id: string; source_updated_at: string }>(db, "SELECT id, source_updated_at FROM external_ref WHERE provider = 'radar' AND entity_type = 'deal'")) {
      const { l: _l, q: _q, ...m } = JSON.parse(x.source_updated_at) as Record<string, unknown>;
      updateRow(db, ctx, "external_ref", x.id, { source_updated_at: JSON.stringify(m) });
    }
    for (const n of many<{ id: string; body: string }>(db, "SELECT id, body FROM note WHERE body LIKE 'Contato e prazos%'"))
      updateRow(db, ctx, "note", n.id, { body: n.body.replace(/\nLink da oportunidade: .*$/, "") });
    setCardStatus(db, ctx, dealOf(402)!, { status: "open" });
    const a = dealOf(401)!;
    expect(listNotes(db, "deal", a).find((n) => n.body.startsWith("Contato e prazos"))!.body).not.toContain("Link da oportunidade");
    expect(syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002", statusPortal: "ENVI", foraDaListagem: true })])).toMatchObject({ updated: 2 });
    const contato = listNotes(db, "deal", a).filter((n) => n.body.startsWith("Contato e prazos"));
    expect(contato).toHaveLength(1); // atualiza a mesma nota, não cria outra
    expect(contato[0]!.body.endsWith(`Link da oportunidade: ${op().link}`)).toBe(true);
    expect(getCardRow(db, a)!.status).toBe("open"); // ainda não enviada
    expect(getCardRow(db, dealOf(402)!)!.status).toBe("pending");
    // O usuário reabre: o Radar não insiste.
    setCardStatus(db, ctx, dealOf(402)!, { status: "open" });
    expect(syncRadar(db, ctx, cfg, [op(), op({ id: 402, pedido: "2026230002", statusPortal: "ENVI", foraDaListagem: true })])).toMatchObject({ updated: 0 });
    expect(getCardRow(db, dealOf(402)!)!.status).toBe("open");
  });

  it("enviada → recusada gera nota do resultado; o mapa lido depois vem numa nota nova, uma vez", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op({ statusPortal: "ENVI", foraDaListagem: true, meuValor: 945 })]);
    const id = dealOf(401)!;
    const resultados = () => listNotes(db, "deal", id).map((n) => n.body.replace(/ /g, " ")).filter((b) => b.startsWith("Resultado no portal"));
    expect(resultados()).toHaveLength(0);
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", foraDaListagem: true, meuValor: 945 })]);
    expect(resultados()).toHaveLength(1);
    expect(resultados()[0]).toContain("RECUSADA");
    expect(resultados()[0]).toContain("ainda não foi lido");
    const mapa = {
      total: 3, posicao: 2, meuValor: 945, vencedor: "TEKIE", valorVencedor: 900, venci: false,
      participantes: [
        { nome: "TEKIE", valor: 900, posicao: 1, vencedor: true, eu: false },
        { nome: "CLAUDIA TECNOLOGIA", valor: 945, posicao: 2, vencedor: false, eu: true },
        { nome: "VIP TECNOLOGIA", valor: 1523.2, posicao: 3, vencedor: false, eu: false },
      ],
    };
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", foraDaListagem: true, meuValor: 945, apuracao: mapa })]);
    expect(resultados()).toHaveLength(2);
    const ultima = resultados().find((b) => b.includes("Mapa de apuração"))!;
    expect(ultima).toContain("Sua posição: 2º de 3");
    expect(ultima).toContain("1º TEKIE · vencedor — R$ 900,00 (-4,8% do seu)");
    expect(ultima).toContain("2º CLAUDIA TECNOLOGIA (você)");
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", foraDaListagem: true, meuValor: 945, apuracao: mapa })]);
    expect(resultados()).toHaveLength(2);
  });

  it("aprovada com o mapa já lido: uma nota só, com o resumo", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op({ statusPortal: "ENVI", foraDaListagem: true, meuValor: 945 })]);
    const mapa = { total: 2, posicao: 1, meuValor: 945, vencedor: "CLAUDIA TECNOLOGIA", valorVencedor: 945, venci: true, participantes: [
      { nome: "CLAUDIA TECNOLOGIA", valor: 945, posicao: 1, vencedor: true, eu: true },
      { nome: "TEKIE", valor: 1129.04, posicao: 2, vencedor: false, eu: false },
    ] };
    syncRadar(db, ctx, cfg, [op({ statusPortal: "APRO", foraDaListagem: true, meuValor: 945, apuracao: mapa })]);
    const res = listNotes(db, "deal", dealOf(401)!).map((n) => n.body.replace(/ /g, " ")).filter((b) => b.startsWith("Resultado no portal"));
    expect(res).toHaveLength(1);
    expect(res[0]).toContain("APROVADA — você venceu");
    expect(res[0]).toContain("2º TEKIE — R$ 1.129,04 (+19,5% do seu)");
  });

  it("cartões que o Radar fechou antes da 0.2.160 voltam para Pendente; fechado à mão fica", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    const ops = (n: number) => op({ id: n, pedido: `202623000${n}` });
    syncRadar(db, ctx, cfg, [ops(1), ops(2), ops(3)]);
    // Simula a versão anterior: marcador sem "p", estado de resultado e o cartão fechado.
    const antigo = (id: number, e: string) => {
      const r = one<{ id: string; source_updated_at: string }>(db, "SELECT id, source_updated_at FROM external_ref WHERE provider = 'radar' AND entity_type = 'deal' AND external_id = ?", String(id))!;
      const { p: _p, ...m } = JSON.parse(r.source_updated_at) as Record<string, unknown>;
      updateRow(db, ctx, "external_ref", r.id, { source_updated_at: JSON.stringify({ ...m, e }) });
    };
    setCardStatus(db, ctx, dealOf(1)!, { status: "won" }); // pelo Radar: mesmo instante que o vínculo
    antigo(1, "ganha");
    setCardStatus(db, ctx, dealOf(2)!, { status: "lost", lossNote: "Recusada no portal; vencedor X (R$ 900,00)." });
    antigo(2, "perdida");
    setCardStatus(db, ctx, dealOf(3)!, { status: "won" }); // à mão, bem antes do resultado chegar
    db.exec(`UPDATE change_log SET at = '2026-01-01T00:00:00.000Z' WHERE table_name = 'deal' AND row_id = '${dealOf(3)!}' AND changes LIKE '%"status"%'`);
    antigo(3, "ganha");
    const r = syncRadar(db, ctx, cfg, [ops(1), ops(2), ops(3)]);
    expect(r.convertidos).toBe(2);
    expect(getCardRow(db, dealOf(1)!)).toMatchObject({ status: "pending", closed_at: null });
    expect(getCardRow(db, dealOf(2)!)).toMatchObject({ status: "pending", loss_note: null });
    expect(getCardRow(db, dealOf(3)!)!.status).toBe("won");
    // Uma vez só: se o usuário decidir ganho, a leitura seguinte não volta para Pendente.
    setCardStatus(db, ctx, dealOf(1)!, { status: "won" });
    expect(syncRadar(db, ctx, cfg, [ops(1)]).convertidos).toBe(0);
    expect(getCardRow(db, dealOf(1)!)!.status).toBe("won");
  });

  it("todo o histórico: cartão de nome parecido pergunta antes; prosseguir, não criar ou usar o existente", async () => {
    const { db, ctx, pid, cfg, dealOf } = await setup({ inicio: "historico" });
    const meu = createCard(db, ctx, { pipelineId: pid, title: "EE Dr Antonio Batista do Nascimento - PowerCubus" });
    const lista = [op({ id: 1 }), op({ id: 2, pedido: "2026230002" }), op({ id: 3, pedido: "2026230003" }), op({ id: 4, escola: "EE SAO GABRIEL", pedido: "2026230004" })];
    const r = syncRadar(db, ctx, cfg, lista);
    expect(r.parecidos.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(r.parecidos[0]!.cartoes[0]).toMatchObject({ id: meu, titulo: "EE Dr Antonio Batista do Nascimento - PowerCubus" });
    expect(dealOf(4)).toBeTruthy(); // sem parecido: cria direto
    expect(dealOf(1)).toBeUndefined();
    const r2 = syncRadar(db, ctx, { ...cfg, decisoes: { "1": "criar", "2": "ignorar", "3": `usar:${meu}` } }, lista);
    expect(r2.parecidos).toEqual([]);
    expect(dealOf(1)).toBeTruthy();
    expect(dealOf(1)).not.toBe(meu);
    expect(dealOf(2)).toBeUndefined();
    expect(dealOf(3)).toBe(meu);
    expect(listNotes(db, "deal", meu).some((n) => n.body.startsWith("Contato e prazos (pedido 2026230003)"))).toBe(true);
    // Vale também fora de "Todo o histórico".
    const s2 = await setup({ inicio: "abertas" });
    createCard(s2.db, s2.ctx, { pipelineId: s2.pid, title: "EE Dr Antonio Batista do Nascimento" });
    expect(syncRadar(s2.db, s2.ctx, s2.cfg, [op()]).parecidos.map((x) => x.id)).toEqual([401]);
    expect(s2.dealOf(401)).toBeUndefined();
  });

  it("duplicados já criados: juntar no cartão feito à mão (o Radar segue acompanhando) ou manter os dois", async () => {
    const { db, ctx, pid, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op({ id: 1 }), op({ id: 2, escola: "EE VISCONDE DE ARANTES", pedido: "2026230002" })]);
    // Simula cartões criados antes da pergunta existir (sem o marcador d).
    for (const x of many<{ id: string; source_updated_at: string }>(db, "SELECT id, source_updated_at FROM external_ref WHERE provider = 'radar' AND entity_type = 'deal'")) {
      const { d: _d, ...m } = JSON.parse(x.source_updated_at) as Record<string, unknown>;
      updateRow(db, ctx, "external_ref", x.id, { source_updated_at: JSON.stringify(m) });
    }
    const meu1 = createCard(db, ctx, { pipelineId: pid, title: "EE Dr Antonio Batista do Nascimento" });
    const meu2 = createCard(db, ctx, { pipelineId: pid, title: "EE VISCONDE DE ARANTES" });
    const dups = radarDuplicados(db);
    expect(dups.map((d) => [d.dealId, d.cartoes[0]!.id])).toEqual([
      [dealOf(1), meu1],
      [dealOf(2), meu2],
    ]);
    const radar2 = dealOf(2)!;
    radarResolverDuplicado(db, ctx, radar2, { juntarEm: meu2 });
    radarResolverDuplicado(db, ctx, dealOf(1)!, "diferentes");
    expect(radarDuplicados(db)).toEqual([]);
    expect(dealOf(2)).toBe(meu2); // o vínculo passou para o cartão feito à mão
    expect(getCardRow(db, radar2)).toBeUndefined();
    expect(getEntityTags(db, meu2).map((t) => t.name).sort()).toEqual(["MG", "Pública"]);
    expect(listNotes(db, "deal", meu2).length).toBeGreaterThanOrEqual(3);
    // O Radar continua acompanhando o cartão juntado.
    syncRadar(db, ctx, cfg, [op({ id: 2, escola: "EE VISCONDE DE ARANTES", pedido: "2026230002", statusPortal: "RECU", foraDaListagem: true })]);
    expect(getCardRow(db, meu2)!.status).toBe("pending");
  });

  it("outro orçamento do mesmo pedido segue no mesmo cartão; duplicados já criados aparecem para juntar", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op({ id: 412760, pedido: "2027075729" })]);
    const r = syncRadar(db, ctx, cfg, [op({ id: 412760, pedido: "2027075729" }), op({ id: 412999, pedido: "2027075729", valorEstimado: 12 })]);
    expect(r.created).toBe(0);
    expect(dealOf(412999)).toBe(dealOf(412760));
    expect(listNotes(db, "deal", dealOf(412760)!).some((n) => n.body.startsWith("Outro orçamento do mesmo pedido (2027075729) no portal: nº 412999"))).toBe(true);

    // Duplicado criado antes da correção: dois cartões do Radar com o mesmo pedido.
    const b = await setup();
    syncRadar(b.db, b.ctx, b.cfg, [op({ id: 1, pedido: "2027075729" })]);
    const velho = b.dealOf(1)!;
    const novo = createCard(b.db, b.ctx, { pipelineId: b.pid, title: "EE DR ANTONIO BATISTA DO NASCIMENTO — Pedido 2027075729" });
    b.db.exec(`INSERT INTO external_ref (id, workspace_id, provider, entity_type, external_id, local_id, source_updated_at, imported_at, created_at, updated_at)
      SELECT 'x2', workspace_id, 'radar', 'deal', '2', '${novo}', '{"e":"entrada","p":1,"d":1,"x":1,"l":1,"q":1,"h":1}', imported_at, created_at, updated_at FROM external_ref WHERE external_id = '1'`);
    const dups = radarDuplicados(b.db);
    expect(dups).toMatchObject([{ dealId: novo, mesmoPedido: true, cartoes: [{ id: velho }] }]);
    radarResolverDuplicado(b.db, b.ctx, novo, { juntarEm: velho });
    expect(b.dealOf(2)).toBe(velho);
    expect(radarDuplicados(b.db)).toEqual([]);
  });

  it("cada mudança de status do portal vira uma nota com a data; cartões anteriores recebem o histórico uma vez", async () => {
    const { db, ctx, cfg, dealOf } = await setup();
    syncRadar(db, ctx, cfg, [op()]);
    const id = dealOf(401)!;
    const status = () => listNotes(db, "deal", id).map((n) => n.body).filter((b) => b.startsWith("Status no portal")).reverse();
    expect(status()).toEqual(["Status no portal (pedido 2026230001):\nNova — encontrado pelo Radar em 20/11/2026 às 10:00"]);
    syncRadar(db, ctx, cfg, [op({ statusPortal: "ENVI", statusPortalEm: "2026-11-30T09:56:00", foraDaListagem: true, meuValor: 887 })]);
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", statusPortalEm: "2026-12-01T10:00:00", foraDaListagem: true, meuValor: 887 })]);
    expect(status().slice(1)).toEqual([
      "Status no portal (pedido 2026230001): Nova → Enviada em 30/11/2026 às 09:56",
      "Status no portal (pedido 2026230001): Enviada → Recusada em 01/12/2026 às 10:00",
    ]);
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", statusPortalEm: "2026-12-01T10:00:00", foraDaListagem: true, meuValor: 887 })]);
    expect(status()).toHaveLength(3); // não repete

    // Cartão de antes da 0.2.168 (sem o marcador "h"), já recusado: histórico com o que o Radar tem.
    const r = one<{ id: string; source_updated_at: string }>(db, "SELECT id, source_updated_at FROM external_ref WHERE provider = 'radar' AND external_id = '401'")!;
    const { h: _h, ...m } = JSON.parse(r.source_updated_at) as Record<string, unknown>;
    updateRow(db, ctx, "external_ref", r.id, { source_updated_at: JSON.stringify(m) });
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", statusPortalEm: "2026-12-01T10:00:00", foraDaListagem: true, meuValor: 887 })]);
    expect(status().at(-1)).toBe(
      "Status no portal (pedido 2026230001) — histórico até agora; daqui em diante cada mudança entra numa nota:\n" +
        "Nova — encontrado pelo Radar em 20/11/2026 às 10:00\nNova → Enviada (data não registrada)\nEnviada → Recusada em 01/12/2026 às 10:00",
    );
    syncRadar(db, ctx, cfg, [op({ statusPortal: "RECU", statusPortalEm: "2026-12-01T10:00:00", foraDaListagem: true, meuValor: 887 })]);
    expect(status()).toHaveLength(4); // uma vez só
  });
  it("funil por palavra-chave: “certificado” vira cartão no funil Certificados, com as etapas dele", async () => {
    const { db, ctx, pid, st, cfg, dealOf } = await setup({ termos: ["grade horária"] });
    const cert = createPipeline(db, ctx, { name: "Certificados", type: "comercial", stages: [{ name: "Novo" }, { name: "Triagem" }, { name: "Proposta enviada" }, { name: "Aprovado" }] });
    const cs = Object.fromEntries(listStages(db, cert).map((s) => [s.name, s.id]));
    const rotas = [{ termo: "Certificado", pipelineId: cert, stageEntrada: cs["Triagem"], stageEnviada: cs["Proposta enviada"], stageGanha: cs["Aprovado"] }];
    const c1 = op({ id: 501, pedido: "2026239001", escola: "EE MONTE ALEGRE", termos: ["certificados"], itens: [{ descricao: "Certificado digital e-CNPJ A1" }] });
    // Palavra só na descrição do item (o Radar achou por outra palavra-chave, que nem está marcada).
    const c2 = op({ id: 502, pedido: "2026239002", escola: "EE VILA NOVA", termos: ["token"], itens: [{ descricao: "Emissão de CERTIFICADO digital A3 com token" }] });
    const normal = op();
    const outra = op({ id: 503, pedido: "2026239003", escola: "EE BOA VISTA", termos: ["impressora"], itens: [{ descricao: "Impressora laser" }] });
    const r = syncRadar(db, ctx, { ...cfg, rotas }, [c1, c2, normal, outra]);
    expect(r).toMatchObject({ created: 3, errors: [], fora: { termos: 1 } });
    expect(getCardRow(db, dealOf(501)!)).toMatchObject({ pipeline_id: cert, stage_id: cs["Triagem"] });
    expect(getCardRow(db, dealOf(502)!)).toMatchObject({ pipeline_id: cert, stage_id: cs["Triagem"] });
    expect(getCardRow(db, dealOf(401)!)).toMatchObject({ pipeline_id: pid, stage_id: st["Licitação"] });
    expect(dealOf(503)).toBeUndefined();
    // Proposta enviada e aprovada: movem nas etapas do funil Certificados.
    syncRadar(db, ctx, { ...cfg, rotas }, [{ ...c1, statusPortal: "ENVI", meuValor: 300 }]);
    expect(getCardRow(db, dealOf(501)!)).toMatchObject({ pipeline_id: cert, stage_id: cs["Proposta enviada"], status: "pending" });
    syncRadar(db, ctx, { ...cfg, rotas }, [{ ...c1, statusPortal: "APRO", meuValor: 300 }]);
    expect(getCardRow(db, dealOf(501)!)).toMatchObject({ pipeline_id: cert, stage_id: cs["Aprovado"] });
    // Regra com funil apagado/arquivado: o cartão vai para o funil padrão.
    updateRow(db, ctx, "pipeline", cert, { archived_at: new Date().toISOString() });
    syncRadar(db, ctx, { ...cfg, rotas }, [op({ id: 504, pedido: "2026239004", escola: "EE SAO JOSE", termos: ["certificado"] })]);
    expect(getCardRow(db, dealOf(504)!)).toMatchObject({ pipeline_id: pid });
  });
});
