// Configurações → Tipos de funil (spec 01, seção 2.2). Além dos três tipos
// padrão (Comercial, Operacional, Projeto), o administrador cadastra outros
// ("Licitação", "Chamado", "Obra"), sempre com um dos padrão como base: o
// cartão se comporta igual ao da base; só o nome muda.
import { useCallback, useEffect, useState } from "react";
import { FolderKanban, Handshake, LifeBuoy, Plus, Trash2 } from "lucide-react";
import { TaButton, TaInput, TaPanel, TaSelect } from "@tailadmin";
import { call, DATA_CHANGED_EVENT } from "../../rpc/client";
import type { FunnelType } from "../../db/funnelTypes";
import type { PipelineType } from "../../db/pipelines";
import { CARD_TEXT, OUTCOME_TEXT, PIPELINE_TYPE_LABEL, PIPELINE_TYPE_ORDER, cardText } from "../../lib/cardTypes";
import { errorText } from "../../lib/errors";
import { useSession } from "../session";

const ICON: Record<PipelineType, React.ReactNode> = {
  comercial: <Handshake size={15} />,
  operacional: <LifeBuoy size={15} />,
  projeto: <FolderKanban size={15} />,
};

/** O que o tipo herda da base, em uma linha. */
const BASE_HINT: Record<PipelineType, string> = {
  comercial: "valor, produtos e previsão de fechamento",
  operacional: "descrição, SLA e número de ticket",
  projeto: "descrição, início e prazo",
};

function preview(name: string, gender: "m" | "f", base: PipelineType): string {
  if (!name.trim()) return "";
  const t = cardText({ type: base, card_type_id: "x", card_type_name: name.trim(), card_type_gender: gender });
  return `${t.newTitle} · desfecho: ${OUTCOME_TEXT[base].won} / ${OUTCOME_TEXT[base].lost}`;
}

export function FunnelTypesSettings() {
  const { user } = useSession();
  const canEdit = user.role === "admin";
  const [types, setTypes] = useState<FunnelType[]>([]);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<"m" | "f">("f");
  const [base, setBase] = useState<PipelineType>("comercial");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => call("funnelTypes.list").then(setTypes), []);
  useEffect(() => {
    void load();
  }, [load]);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await load();
      // A lista de funis e o botão "+" mostram o nome dos tipos.
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <TaPanel
      title="Tipos de funil"
      subtitle="Além dos tipos padrão, cadastre outros (ex.: Licitação, Chamado, Obra). Cada tipo tem por base um dos padrão e funciona igual a ele — campos, desfechos, tags, campos personalizados e financeiro —; muda só o nome dos cartões."
    >
      <div className="mb-5 grid gap-2 sm:grid-cols-3">
        {PIPELINE_TYPE_ORDER.map((t) => (
          <div key={t} className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-gray-800 dark:bg-white/[0.03]">
            <div className="flex items-center gap-2 text-theme-sm font-semibold text-gray-800 dark:text-white/90">
              {ICON[t]} {PIPELINE_TYPE_LABEL[t]} <span className="ml-auto text-[10px] font-normal uppercase text-gray-400">padrão</span>
            </div>
            <p className="mt-0.5 text-theme-xs text-gray-500">
              Cartão: {CARD_TEXT[t].noun} · {BASE_HINT[t]}
            </p>
          </div>
        ))}
      </div>

      {canEdit ? (
        <div className="mb-4 rounded-xl border border-dashed border-gray-300 p-3 dark:border-gray-700" data-funnel-type-form>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[200px] flex-1">
              <span className="mb-1 block text-theme-xs font-medium text-gray-600 dark:text-gray-400">Nome do cartão (singular)</span>
              <TaInput placeholder="Ex.: Licitação" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-funnel-type-name />
            </label>
            <label>
              <span className="mb-1 block text-theme-xs font-medium text-gray-600 dark:text-gray-400">Artigo</span>
              <TaSelect value={gender} onChange={(e) => setGender(e.target.value as "m" | "f")} className="w-28" data-funnel-type-gender>
                <option value="f">a (Nova)</option>
                <option value="m">o (Novo)</option>
              </TaSelect>
            </label>
            <label>
              <span className="mb-1 block text-theme-xs font-medium text-gray-600 dark:text-gray-400">Com base em</span>
              <TaSelect value={base} onChange={(e) => setBase(e.target.value as PipelineType)} className="w-44" data-funnel-type-base>
                {PIPELINE_TYPE_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {PIPELINE_TYPE_LABEL[t]}
                  </option>
                ))}
              </TaSelect>
            </label>
            <TaButton
              variant="primary"
              startIcon={<Plus size={15} />}
              disabled={!name.trim()}
              data-funnel-type-add
              onClick={() =>
                void run(async () => {
                  await call("funnelTypes.create", { name, gender, baseType: base });
                  setName("");
                })
              }
            >
              Adicionar
            </TaButton>
          </div>
          {name.trim() && <p className="mt-2 text-theme-xs text-gray-500">Prévia: {preview(name, gender, base)} · {BASE_HINT[base]}</p>}
        </div>
      ) : (
        <p className="mb-4 text-theme-sm text-gray-500">Só administradores cadastram e alteram tipos de funil.</p>
      )}

      {error && <p className="mb-3 rounded-lg bg-error-50 px-3 py-2 text-theme-sm text-error-700">{error}</p>}

      <ul className="divide-y divide-gray-100 dark:divide-gray-800" data-funnel-type-list>
        {types.map((t) => (
          <li key={`${t.id}:${t.version}`} className="flex flex-wrap items-center gap-2 py-2.5" data-funnel-type={t.name}>
            <span className="text-gray-400">{ICON[t.base_type]}</span>
            <TaInput
              className="max-w-[220px]"
              defaultValue={t.name}
              disabled={!canEdit}
              maxLength={40}
              onBlur={(e) => e.target.value.trim() !== t.name && void run(() => call("funnelTypes.update", { id: t.id, patch: { name: e.target.value } }))}
            />
            <TaSelect
              className="w-28"
              value={t.gender}
              disabled={!canEdit}
              onChange={(e) => void run(() => call("funnelTypes.update", { id: t.id, patch: { gender: e.target.value as "m" | "f" } }))}
            >
              <option value="f">a (Nova)</option>
              <option value="m">o (Novo)</option>
            </TaSelect>
            <TaSelect
              className="w-52"
              value={t.base_type}
              disabled={!canEdit || t.pipelines > 0}
              title={t.pipelines > 0 ? "O tipo de base não muda depois que algum funil usa este tipo." : undefined}
              onChange={(e) => void run(() => call("funnelTypes.update", { id: t.id, patch: { baseType: e.target.value as PipelineType } }))}
            >
              {PIPELINE_TYPE_ORDER.map((b) => (
                <option key={b} value={b}>
                  Base: {PIPELINE_TYPE_LABEL[b]}
                </option>
              ))}
            </TaSelect>
            <span className="text-theme-xs text-gray-500">{t.pipelines === 0 ? "nenhum funil" : t.pipelines === 1 ? "1 funil" : `${t.pipelines} funis`}</span>
            {canEdit && (
              <button
                type="button"
                title={t.pipelines > 0 ? "Usado por funis: troque o tipo deles antes de excluir" : "Excluir (vai para a lixeira)"}
                aria-label={`Excluir ${t.name}`}
                onClick={() =>
                  void run(() => call("funnelTypes.delete", { id: t.id }))
                }
                className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-error-50 hover:text-error-600"
              >
                <Trash2 size={15} />
              </button>
            )}
          </li>
        ))}
        {types.length === 0 && <p className="py-4 text-theme-sm text-gray-400">Nenhum tipo cadastrado além dos padrão.</p>}
      </ul>
    </TaPanel>
  );
}
