// Hora da emissão da DPS (dhEmi). A Receita recusa a DPS com dhEmi depois do
// momento em que ela processa (E0008) — o que acontece quando o relógio do
// computador está adiantado, mesmo poucos segundos. Por isso a hora vem de um
// relógio da internet (cabeçalho Date de um servidor) quando dá, a menor entre
// as duas, e com uma folga para trás.

/** Folga para trás (o processamento da Receita é sempre depois do envio). */
export const DH_EMI_MARGIN_MS = 2 * 60_000;

/** Hora de um servidor confiável (cabeçalho Date), ou null se não deu para ler. */
export async function internetNow(fetchFn: typeof fetch = fetch, timeoutMs = 4000): Promise<Date | null> {
  for (const url of ["https://brasilapi.com.br/api/feriados/v1/2026", "https://minhareceita.org/"]) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const sent = Date.now();
      const r = await fetchFn(url, { method: "HEAD", cache: "no-store", signal: ctrl.signal });
      clearTimeout(t);
      const h = r.headers.get("date");
      const d = h ? new Date(h) : null;
      // Metade da ida e volta: o cabeçalho foi escrito no meio do caminho.
      if (d && !Number.isNaN(d.getTime())) return new Date(d.getTime() + (Date.now() - sent) / 2);
    } catch {
      /* tenta o próximo */
    }
  }
  return null;
}

/** dhEmi seguro: o menor entre o relógio do computador e o da internet, menos a folga. */
export async function dpsIssueTime(fetchFn: typeof fetch = fetch, now = new Date()): Promise<{ at: Date; skewMs: number | null }> {
  const net = await internetNow(fetchFn);
  const base = net && net.getTime() < now.getTime() ? net : now;
  return { at: new Date(base.getTime() - DH_EMI_MARGIN_MS), skewMs: net ? now.getTime() - net.getTime() : null };
}
