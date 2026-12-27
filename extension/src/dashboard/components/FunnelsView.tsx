// Tela de Funis (tela inicial do mockup): lista de funis à esquerda e o
// quadro Kanban do funil selecionado.
import { useEffect, useState } from "react";
import { ChevronsLeft, ChevronsRight, CircleDollarSign, Eye, EyeOff, FolderKanban, LifeBuoy, Plus } from "lucide-react";
import { TaButton, cn } from "@tailadmin";
import type { Pipeline, PipelineType } from "../../db/pipelines";
import { PIPELINE_TYPE_LABEL, categoryKey, funnelCategories } from "../../lib/cardTypes";
import { Board } from "../board/Board";
import { FunnelStatsModal } from "../board/FunnelStatsModal";
import { PipelineSettingsModal } from "../board/PipelineSettingsModal";
import { CardDetail, type CardDetailMode } from "../cards/CardDetail";
import { NewPipelineModal } from "./NewPipelineModal";
import { call } from "../../rpc/client";

const TYPE_ICON: Record<PipelineType, React.ReactNode> = {
  comercial: <CircleDollarSign size={18} />,
  operacional: <LifeBuoy size={18} />,
  projeto: <FolderKanban size={18} />,
};

const SIDEBAR_KEY = "conectcrm-funnels-panel";
/** Grupos (tipos de funil) em que o usuário pediu para ver os ocultos. */
const SHOW_HIDDEN_KEY = "conectcrm-funnels-show-hidden";

/** Sigla do funil na faixa recolhida: "Vendas AEB" → "VA"; "Suporte" → "SU". */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2);
  return words[0]![0]! + words[1]![0]!;
}

export function FunnelsView({
  pipelines,
  selected,
  onSelect,
  refreshKey,
  onChanged,
  onCreateCard,
  openCardId,
  onOpenCard,
}: {
  pipelines: Pipeline[];
  selected: Pipeline | null;
  onSelect: (id: string) => void;
  refreshKey: number;
  /** Algo mudou (funis ou cartões): recarrega. */
  onChanged: () => Promise<void> | void;
  onCreateCard: (pipeline: Pipeline, stageId?: string) => void;
  openCardId: string | null;
  onOpenCard: (id: string | null) => void;
}) {
  const [creating, setCreating] = useState(false);
  // Funis ocultos (por usuário, no banco) e, por grupo, se os ocultos estão à mostra (preferência desta tela).
  const [hidden, setHidden] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SHOW_HIDDEN_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    void call("pipelines.hiddenForMe").then(setHidden).catch(() => undefined);
  }, []);
  const toggleHidden = (id: string) => void call("pipelines.setHiddenForMe", { id, hidden: !hidden.includes(id) }).then(setHidden);
  const toggleShowHidden = (t: string) => {
    const next = showHidden.includes(t) ? showHidden.filter((x) => x !== t) : [...showHidden, t];
    setShowHidden(next);
    try {
      localStorage.setItem(SHOW_HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* preferência só desta tela */
    }
  };
  /** Funis do grupo que aparecem: os ocultos só com "ver ocultos" (o funil aberto aparece sempre). */
  const visibleOf = (t: string) => pipelines.filter((p) => categoryKey(p) === t && (!hidden.includes(p.id) || showHidden.includes(t) || p.id === selected?.id));
  const [editing, setEditing] = useState(false);
  const [stats, setStats] = useState(false);
  // Painel de funis retrátil: aberto ou recolhido numa faixa estreita (só as siglas); lembra a escolha.
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== "collapsed";
    } catch {
      return true;
    }
  });
  const toggleSidebar = () => {
    const next = !sidebarOpen;
    setSidebarOpen(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "open" : "collapsed");
    } catch {
      /* preferência só desta tela */
    }
  };
  // Detalhe do cartão: painel lateral ou tela cheia (no lugar do quadro); lembra a escolha.
  const [cardMode, setCardMode] = useState<CardDetailMode>(() => {
    try {
      return localStorage.getItem("conectcrm-card-mode") === "full" ? "full" : "drawer";
    } catch {
      return "drawer";
    }
  });
  const toggleCardMode = () => {
    const next = cardMode === "full" ? "drawer" : "full";
    setCardMode(next);
    try {
      localStorage.setItem("conectcrm-card-mode", next);
    } catch {
      /* preferência só desta tela */
    }
  };
  const cardFull = !!openCardId && !!selected && cardMode === "full";
  // Ordem dos cartões na tela (informada pelo quadro/lista): Anterior/Próximo no cartão aberto.
  // Fica guardada enquanto o cartão está em tela cheia (o quadro sai da tela).
  const [order, setOrder] = useState<string[]>([]);
  const idx = openCardId ? order.indexOf(openCardId) : -1;
  const nav =
    idx < 0
      ? undefined
      : {
          pos: idx + 1,
          total: order.length,
          onPrev: idx > 0 ? () => onOpenCard(order[idx - 1]!) : undefined,
          onNext: idx < order.length - 1 ? () => onOpenCard(order[idx + 1]!) : undefined,
        };

  return (
    <div className="flex gap-5">
      {sidebarOpen ? (
        <aside data-funnels-panel="open" className="w-60 shrink-0 self-start rounded-2xl border border-gray-200 bg-white p-4 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">Funis</h2>
            <div className="flex items-center gap-0.5">
              <button type="button" title="Novo funil" onClick={() => setCreating(true)} className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">
                <Plus size={16} />
              </button>
              <button type="button" title="Recolher funis" aria-label="Recolher funis" data-funnels-toggle onClick={toggleSidebar} className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">
                <ChevronsLeft size={16} />
              </button>
            </div>
          </div>
          {pipelines.length === 0 ? (
            <p className="text-theme-xs text-gray-500">Nenhum funil ainda.</p>
          ) : (
            <div className="space-y-4">
              {funnelCategories(pipelines).map(({ key: t, label, type: baseType }) => (
                <section key={t} data-funnel-group={t}>
                  {(() => {
                    const nHidden = pipelines.filter((p) => categoryKey(p) === t && hidden.includes(p.id)).length;
                    const showing = showHidden.includes(t);
                    return (
                      <h3 className="mb-1.5 flex items-center justify-between border-b border-gray-200 pb-1.5 text-theme-sm font-bold text-gray-800 dark:border-gray-700 dark:text-white/90">
                        <span className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate">{label}</span>
                          {label !== PIPELINE_TYPE_LABEL[baseType] && <span className="shrink-0 text-[11px] font-normal text-gray-400">{PIPELINE_TYPE_LABEL[baseType]}</span>}
                        </span>
                        {nHidden > 0 && (
                          <button
                            type="button"
                            data-funnel-show-hidden={t}
                            onClick={() => toggleShowHidden(t)}
                            title={showing ? "Esconder os funis ocultos" : `Mostrar os funis ocultos (${nHidden})`}
                            className={cn(
                              "flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                              showing ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15" : "text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5",
                            )}
                          >
                            {showing ? <Eye size={13} /> : <EyeOff size={13} />} {nHidden}
                          </button>
                        )}
                      </h3>
                    );
                  })()}
                  <ul className="space-y-1">
                    {visibleOf(t).map((p) => {
                      const isHidden = hidden.includes(p.id);
                      return (
                        <li key={p.id} className="group relative" data-funnel-item={p.name}>
                          <button
                            type="button"
                            onClick={() => onSelect(p.id)}
                            className={cn(
                              "flex w-full items-center gap-2.5 rounded-lg py-2 pl-3 pr-8 text-left text-theme-sm transition-colors",
                              p.id === selected?.id ? "bg-brand-50 font-medium text-brand-600 dark:bg-brand-500/15 dark:text-brand-400" : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
                              isHidden && "opacity-60",
                            )}
                          >
                            <span className="shrink-0">{TYPE_ICON[p.type]}</span>
                            <span className="truncate">{p.name}</span>
                            {isHidden && <span className="ml-auto shrink-0 rounded bg-gray-100 px-1 text-[10px] font-normal text-gray-500 dark:bg-white/10">oculto</span>}
                          </button>
                          <button
                            type="button"
                            data-funnel-hide={p.name}
                            title={isHidden ? "Deixar de ocultar este funil" : "Ocultar este funil da lista"}
                            aria-label={isHidden ? `Mostrar ${p.name}` : `Ocultar ${p.name}`}
                            onClick={() => toggleHidden(p.id)}
                            className={cn(
                              "absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-white/10",
                              isHidden ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                            )}
                          >
                            {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </aside>
      ) : (
        <aside data-funnels-panel="collapsed" className="flex w-14 shrink-0 flex-col items-center self-start rounded-2xl border border-gray-200 bg-white py-3 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
          <button type="button" title="Mostrar funis" aria-label="Mostrar funis" data-funnels-toggle onClick={toggleSidebar} className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">
            <ChevronsRight size={16} />
          </button>
          <button type="button" title="Novo funil" onClick={() => setCreating(true)} className="mb-1 flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">
            <Plus size={16} />
          </button>
          {funnelCategories(pipelines).map(({ key: t, label, type: baseType }) => (
            <section key={t} className="flex w-full flex-col items-center gap-1 border-t border-gray-200 pt-2 mt-1 dark:border-gray-700" title={label}>
              {visibleOf(t).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={`${p.name} · ${label}`}
                    aria-label={p.name}
                    onClick={() => onSelect(p.id)}
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-lg text-[11px] font-semibold uppercase transition-colors",
                      p.id === selected?.id ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400" : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
                    )}
                  >
                    {initials(p.name)}
                  </button>
                ))}
            </section>
          ))}
        </aside>
      )}

      {!selected ? (
        <section className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-gray-200 bg-white py-16 text-center shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
          <p className="mb-1 text-base font-semibold text-gray-800 dark:text-white/90">Crie seu primeiro funil</p>
          <p className="mb-5 text-theme-sm text-gray-500">Comercial (negócios), Operacional (tickets) ou Projeto.</p>
          <TaButton variant="primary" startIcon={<Plus size={16} />} onClick={() => setCreating(true)}>
            Novo funil
          </TaButton>
        </section>
      ) : cardFull ? null : (
        <Board
          pipeline={selected}
          refreshKey={refreshKey}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          onCreateCard={(stageId) => onCreateCard(selected, stageId)}
          onOpenCard={onOpenCard}
          onEditPipeline={() => setEditing(true)}
          onShowStats={() => setStats(true)}
          onOrder={setOrder}
        />
      )}

      <NewPipelineModal
        isOpen={creating}
        onClose={() => setCreating(false)}
        onCreated={async (id) => {
          setCreating(false);
          await onChanged();
          onSelect(id);
        }}
      />
      {editing && selected && (
        <PipelineSettingsModal
          pipeline={selected}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void onChanged();
          }}
        />
      )}
      {stats && <FunnelStatsModal pipeline={selected} onClose={() => setStats(false)} />}
      {/* Sempre neste lugar da árvore, nos dois modos: alternar painel/tela cheia não remonta o cartão. */}
      {openCardId && selected && (
        <CardDetail
          key={openCardId}
          cardId={openCardId}
          pipeline={selected}
          mode={cardFull ? "full" : "drawer"}
          onToggleMode={toggleCardMode}
          nav={nav}
          onClose={() => onOpenCard(null)}
          onChanged={() => void onChanged()}
          pipelines={pipelines}
          onGoToCard={(pipelineId, cardId) => {
            // Abre o funil de destino com o cartão (o mesmo, ou a cópia).
            onSelect(pipelineId);
            onOpenCard(cardId);
          }}
        />
      )}
    </div>
  );
}
