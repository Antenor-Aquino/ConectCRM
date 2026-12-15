// "Servidor" em memória das Anotações para testes de tela (e prévia visual).
import type { Annotation, AnnotationInput, AnnotationLabel, LabelColor } from "../../src/db/annotations";

const BLANK = { deal_id: null, deal_title: null, pipeline_id: null, person_id: null, person_name: null, organization_id: null, organization_name: null, remind_at: null, reminded_at: null, remind_whatsapp: 0 };

export function annotationsMock(seed: { annotations?: Partial<Annotation>[]; labels?: { id: string; name: string; color?: LabelColor | null }[] } = {}) {
  let n = 0;
  const id = (p: string) => `${p}${++n}`;
  const now = () => new Date(2026, 11, 1, 10, n).toISOString();
  const labels: { id: string; name: string; color: LabelColor | null }[] = (seed.labels ?? []).map((l) => ({ color: null, ...l }));
  const list: Annotation[] = (seed.annotations ?? []).map((a, i) => ({
    ...BLANK,
    id: a.id ?? id("a"),
    title: null,
    body: null,
    kind: "text",
    color: "default",
    pinned: 0,
    archived_at: null,
    position: 100 - i,
    created_at: now(),
    updated_at: now(),
    items: [],
    labels: [],
    images: [],
    ...a,
  }));
  const calls: { method: string; params: unknown }[] = [];
  const apply = (a: Annotation, p: AnnotationInput) => {
    if (p.title !== undefined) a.title = p.title?.trim() || null;
    if (p.body !== undefined) a.body = p.body?.trim() ? p.body : null;
    if (p.kind) a.kind = p.kind;
    if (p.color) a.color = p.color;
    if (p.pinned !== undefined) a.pinned = p.pinned ? 1 : 0;
    if (p.archived !== undefined) {
      a.archived_at = p.archived ? now() : null;
      if (p.archived) a.pinned = 0;
    }
    if (p.items) a.items = p.items.filter((i) => i.text.trim()).map((i, k) => ({ id: i.id ?? id("i"), text: i.text, done: i.done ? 1 : 0, position: k }));
    if (p.labelIds) a.labels = labels.filter((l) => p.labelIds!.includes(l.id));
    if (p.dealId !== undefined) [a.deal_id, a.deal_title] = [p.dealId, p.dealId ? `Cartão ${p.dealId}` : null];
    if (p.personId !== undefined) [a.person_id, a.person_name] = [p.personId, p.personId ? `Contato ${p.personId}` : null];
    if (p.organizationId !== undefined) [a.organization_id, a.organization_name] = [p.organizationId, p.organizationId ? `Organização ${p.organizationId}` : null];
    if (p.remindAt !== undefined) [a.remind_at, a.reminded_at] = [p.remindAt, null];
    if (p.remindWhatsapp !== undefined) a.remind_whatsapp = p.remindWhatsapp ? 1 : 0;
    a.updated_at = now();
  };
  const labelList = (): AnnotationLabel[] => labels.map((l) => ({ ...l, count: list.filter((a) => a.labels.some((x) => x.id === l.id)).length }));
  const call = async (method: string, params: any = {}): Promise<unknown> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    calls.push({ method, params });
    switch (method) {
      case "annotations.list": {
        let r = list.filter((a) => (params.view === "archive" ? a.archived_at : params.labelId || params.search ? true : !a.archived_at));
        if (params.labelId) r = r.filter((a) => a.labels.some((l) => l.id === params.labelId));
        if (params.dealId) r = list.filter((a) => a.deal_id === params.dealId);
        if (params.search) r = r.filter((a) => JSON.stringify(a).toLowerCase().includes(String(params.search).toLowerCase()));
        return [...r].sort((x, y) => y.pinned - x.pinned || y.position - x.position).map((a) => structuredClone(a));
      }
      case "annotations.get":
        return structuredClone(list.find((a) => a.id === params.id) ?? null);
      case "annotations.create": {
        const a: Annotation = { ...BLANK, id: id("a"), title: null, body: null, kind: "text", color: "default", pinned: 0, archived_at: null, position: Math.max(0, ...list.map((x) => x.position)) + 1, created_at: now(), updated_at: now(), items: [], labels: [], images: [] };
        apply(a, params);
        list.push(a);
        return a.id;
      }
      case "annotations.update":
        apply(list.find((a) => a.id === params.id)!, params.patch);
        return undefined;
      case "annotations.reorder":
        (params.ids as string[]).forEach((x, i) => (list.find((a) => a.id === x)!.position = params.ids.length - i));
        return undefined;
      case "annotations.delete":
        list.splice(list.findIndex((a) => a.id === params.id), 1);
        return undefined;
      case "annotations.duplicate": {
        const src = list.find((a) => a.id === params.id)!;
        const c = { ...structuredClone(src), id: id("a"), position: Math.max(...list.map((x) => x.position)) + 1 };
        list.push(c);
        return c.id;
      }
      case "annotations.labels":
        return labelList();
      case "annotations.labelCreate": {
        const l = { id: id("lbl"), name: params.name, color: null };
        labels.push(l);
        return l.id;
      }
      case "annotations.labelColor": {
        const l = labels.find((x) => x.id === params.id)!;
        l.color = params.color;
        for (const a of list) a.labels = a.labels.map((x) => (x.id === l.id ? { ...x, color: l.color } : x));
        return undefined;
      }
      default:
        return [];
    }
  };
  return { call, calls, list, labels };
}
