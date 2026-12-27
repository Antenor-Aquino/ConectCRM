// Criação de funil (spec 01, seção 10): nome, tipo (fixo depois de criado)
// e etapas com cor.
import { useEffect, useState } from "react";
import { Trash2, Plus } from "lucide-react";
import { TaButton, TaInput, TaSelect, badgePalette, cn, type BadgeColor } from "@tailadmin";
import { DragHandle, moveItem, useDragSort } from "../ui/dragSort";
import { GuardedModal } from "../ui/GuardedModal";
import { call } from "../../rpc/client";
import type { PipelineType } from "../../db/pipelines";
import type { FunnelType } from "../../db/funnelTypes";
import { PIPELINE_TYPE_LABEL, PIPELINE_TYPE_ORDER } from "../../lib/cardTypes";
import { colorLabel } from "../../lib/colors";
import { errorText } from "../../lib/errors";
import { StagesPreview } from "../ui/StageSelect";

const STAGE_COLORS = Object.keys(badgePalette) as BadgeColor[];

const DEFAULT_STAGES: Record<PipelineType, string[]> = {
  comercial: ["Prospecção", "Contato", "Reunião", "Proposta", "Fechamento"],
  // Sem etapa "Resolvido"/"Concluído": o desfecho é marcado pelos botões do cartão.
  operacional: ["Novo ticket", "Em atendimento", "Aguardando cliente", "Em validação"],
  projeto: ["A fazer", "Em andamento", "Em revisão", "Entrega"],
};

const BASE_OPTION: Record<PipelineType, string> = {
  comercial: "Comercial — negócios",
  operacional: "Operacional — tickets",
  projeto: "Projeto — etapas de projeto",
};

interface DraftStage {
  /** Chave estável na tela (arrastar e soltar). */
  uid: string;
  name: string;
  color: BadgeColor;
}

function defaultsFor(type: PipelineType): DraftStage[] {
  return DEFAULT_STAGES[type].map((name, i) => ({ uid: crypto.randomUUID(), name, color: STAGE_COLORS[i % STAGE_COLORS.length]! }));
}

export function NewPipelineModal({
  isOpen,
  onClose,
  onCreated,
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<PipelineType>("comercial");
  // Tipo cadastrado (spec 01, seção 2.2) com base em `type`; null = o tipo padrão.
  const [cardTypeId, setCardTypeId] = useState<string | null>(null);
  const [funnelTypes, setFunnelTypes] = useState<FunnelType[]>([]);
  const [stages, setStages] = useState<DraftStage[]>(defaultsFor("comercial"));
  const drag = useDragSort({ onMove: (from, to) => setStages((l) => moveItem(l, l.findIndex((x) => x.uid === from), l.findIndex((x) => x.uid === to))) });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName("");
      setType("comercial");
      setCardTypeId(null);
      void call("funnelTypes.list").then(setFunnelTypes).catch(() => setFunnelTypes([]));
      setStages(defaultsFor("comercial"));
      setError(null);
    }
  }, [isOpen]);

  const updateStage = (i: number, patch: Partial<DraftStage>) =>
    setStages((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  async function save() {
    setSaving(true);
    try {
      const id = await call("pipelines.create", { name, type, cardTypeId, stages: stages.map(({ name: n, color }) => ({ name: n, color })) });
      onCreated(id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GuardedModal isOpen={isOpen} onClose={onClose} title="Novo funil">
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-theme-sm font-medium text-gray-700 dark:text-gray-300">Nome do funil *</span>
          <TaInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Vendas" autoFocus />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-theme-sm font-medium text-gray-700 dark:text-gray-300">Tipo *</span>
          <TaSelect
            data-new-pipeline-type
            value={cardTypeId ? `tipo:${cardTypeId}` : type}
            onChange={(e) => {
              const v = e.target.value;
              const custom = v.startsWith("tipo:") ? funnelTypes.find((t) => t.id === v.slice(5)) : undefined;
              const t = custom ? custom.base_type : (v as PipelineType);
              setCardTypeId(custom?.id ?? null);
              if (t !== type) setStages(defaultsFor(t));
              setType(t);
            }}
          >
            {PIPELINE_TYPE_ORDER.map((t) => {
              const customs = funnelTypes.filter((f) => f.base_type === t);
              return (
                <optgroup key={t} label={PIPELINE_TYPE_LABEL[t]}>
                  <option value={t}>{BASE_OPTION[t]}</option>
                  {customs.map((c) => (
                    <option key={c.id} value={`tipo:${c.id}`}>
                      {c.name} — com base em {PIPELINE_TYPE_LABEL[t]}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </TaSelect>
          <span className="mt-1 block text-theme-xs text-gray-500">
            O tipo padrão não pode ser alterado depois. Outros tipos (ex.: Licitação, Chamado, Obra) são cadastrados em Configurações → Tipos de funil.
          </span>
        </label>
        <div>
          <span className="mb-1.5 block text-theme-sm font-medium text-gray-700 dark:text-gray-300">Etapas</span>
          <div className="space-y-2">
            {stages.map((s, i) => {
              const rp = drag.rowProps(s.uid);
              return (
              <div key={s.uid} {...rp} className={cn("flex items-center gap-2 rounded-lg", rp.className)}>
                <DragHandle {...drag.handleProps(s.uid, stages[i - 1]?.uid, stages[i + 1]?.uid)} />
                <TaSelect
                  value={s.color}
                  onChange={(e) => updateStage(i, { color: e.target.value as BadgeColor })}
                  className="w-32 shrink-0"
                  style={{ color: badgePalette[s.color].fg }}
                >
                  {STAGE_COLORS.map((c) => (
                    <option key={c} value={c} style={{ color: badgePalette[c].fg }}>
                      ● {colorLabel(c)}
                    </option>
                  ))}
                </TaSelect>
                <TaInput value={s.name} onChange={(e) => updateStage(i, { name: e.target.value })} />
                <button
                  type="button"
                  title="Remover etapa"
                  disabled={stages.length === 1}
                  onClick={() => setStages((list) => list.filter((_, j) => j !== i))}
                  className="text-gray-400 hover:text-error-600 disabled:opacity-30"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              );
            })}
          </div>
          <TaButton
            variant="ghost"
            className="mt-2"
            startIcon={<Plus size={14} />}
            onClick={() => setStages((list) => [...list, { uid: crypto.randomUUID(), name: "", color: STAGE_COLORS[list.length % STAGE_COLORS.length]! }])}
          >
            Adicionar etapa
          </TaButton>
          <StagesPreview stages={stages} />
        </div>
        {error && <p className="text-theme-sm text-error-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <TaButton onClick={onClose}>Cancelar</TaButton>
          <TaButton variant="primary" disabled={saving} onClick={save}>
            Criar funil
          </TaButton>
        </div>
      </div>
    </GuardedModal>
  );
}
