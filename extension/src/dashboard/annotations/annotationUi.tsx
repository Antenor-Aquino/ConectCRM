// Peças da tela de Anotações: cores (as do Google Keep), imagem do GED,
// paleta de cores e escolha de marcadores.
import { useEffect, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { cn } from "@tailadmin";
import { LABEL_COLOR_KEYS, type AnnotationColor, type AnnotationImage, type AnnotationLabel, type LabelColor } from "../../db/annotations";
import { fetchVersion } from "../../lib/documentFiles";
import { normalizeText } from "../../lib/search";

/** Cores do Keep: fundo no tema claro e no escuro. */
export const COLORS: Record<AnnotationColor, { label: string; light: string; dark: string }> = {
  default: { label: "Padrão", light: "#ffffff", dark: "#1d2939" },
  coral: { label: "Coral", light: "#faafa8", dark: "#77172e" },
  peach: { label: "Pêssego", light: "#f39f76", dark: "#692b17" },
  sand: { label: "Areia", light: "#fff8b8", dark: "#7c4a03" },
  mint: { label: "Menta", light: "#e2f6d3", dark: "#264d3b" },
  sage: { label: "Sálvia", light: "#b4ddd3", dark: "#0c625d" },
  fog: { label: "Névoa", light: "#d4e4ed", dark: "#256377" },
  storm: { label: "Tempestade", light: "#aeccdc", dark: "#284255" },
  dusk: { label: "Crepúsculo", light: "#d3bfdb", dark: "#472e5b" },
  blossom: { label: "Flor", light: "#f6e2dd", dark: "#6c394f" },
  clay: { label: "Argila", light: "#e9e3d4", dark: "#4b443a" },
  chalk: { label: "Giz", light: "#efeff1", dark: "#232427" },
};
export const COLOR_KEYS = Object.keys(COLORS) as AnnotationColor[];

/** Estilo do cartão na cor escolhida (o tema escuro usa a variante escura). */
export function colorStyle(c: AnnotationColor): React.CSSProperties {
  return { ["--note-bg" as string]: COLORS[c].light, ["--note-bg-dark" as string]: COLORS[c].dark };
}
export const NOTE_BG = "bg-[var(--note-bg)] dark:bg-[var(--note-bg-dark)]";

export function ColorPalette({ value, onChange }: { value: AnnotationColor; onChange: (c: AnnotationColor) => void }) {
  return (
    <div className="grid w-max grid-cols-6 gap-1.5 p-2" data-annotation-palette>
      {COLOR_KEYS.map((c) => (
        <button
          key={c}
          type="button"
          title={COLORS[c].label}
          aria-label={COLORS[c].label}
          data-annotation-color={c}
          onClick={() => onChange(c)}
          style={colorStyle(c)}
          className={cn(
            NOTE_BG,
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2",
            value === c ? "border-brand-500" : c === "default" ? "border-gray-300 dark:border-gray-600" : "border-transparent hover:border-gray-400",
          )}
        >
          {value === c && <Check size={13} className="text-brand-600" />}
        </button>
      ))}
    </div>
  );
}

/** Cores dos marcadores: tons legíveis no tema claro e no escuro. */
export const LABEL_COLORS: Record<LabelColor, { label: string; hex: string }> = {
  red: { label: "Vermelho", hex: "#dc2626" },
  orange: { label: "Laranja", hex: "#ea580c" },
  yellow: { label: "Amarelo", hex: "#ca8a04" },
  green: { label: "Verde", hex: "#16a34a" },
  teal: { label: "Verde-água", hex: "#0d9488" },
  blue: { label: "Azul", hex: "#2563eb" },
  purple: { label: "Roxo", hex: "#9333ea" },
  pink: { label: "Rosa", hex: "#db2777" },
  brown: { label: "Marrom", hex: "#a16207" },
  gray: { label: "Cinza", hex: "#6b7280" },
};
export const labelHex = (c: LabelColor | null | undefined) => (c ? LABEL_COLORS[c]?.hex : undefined);

/** Escolha da cor do marcador ("Sem cor" + a paleta). */
export function LabelColorPalette({ value, onChange }: { value: LabelColor | null; onChange: (c: LabelColor | null) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1" data-annotation-label-palette>
      <button
        type="button"
        title="Sem cor"
        aria-label="Sem cor"
        onClick={() => onChange(null)}
        className={cn("flex h-6 w-6 items-center justify-center rounded-full border-2 border-gray-300 dark:border-gray-600", value === null && "ring-2 ring-brand-500 ring-offset-1")}
        data-annotation-label-color="none"
      >
        <span className="block h-px w-4 rotate-45 bg-gray-400" />
      </button>
      {LABEL_COLOR_KEYS.map((c) => (
        <button
          key={c}
          type="button"
          title={LABEL_COLORS[c].label}
          aria-label={LABEL_COLORS[c].label}
          onClick={() => onChange(c)}
          style={{ background: LABEL_COLORS[c].hex }}
          className={cn("flex h-6 w-6 items-center justify-center rounded-full", value === c && "ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-gray-900")}
          data-annotation-label-color={c}
        >
          {value === c && <Check size={12} className="text-white" />}
        </button>
      ))}
    </div>
  );
}

/** Marcar/desmarcar marcadores da anotação, com busca e "Criar". */
export function LabelPicker({
  labels,
  value,
  onChange,
  onCreate,
}: {
  labels: AnnotationLabel[];
  value: string[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string) => Promise<string | null>;
}) {
  const [q, setQ] = useState("");
  const shown = labels.filter((l) => !q.trim() || normalizeText(l.name).includes(normalizeText(q)));
  const exact = labels.some((l) => normalizeText(l.name) === normalizeText(q));
  return (
    <div className="w-60 p-2" data-annotation-labels>
      <p className="px-1 pb-1 text-theme-sm font-medium text-gray-700 dark:text-gray-300">Marcar anotação</p>
      <div className="relative mb-1">
        <Search size={13} className="absolute left-2 top-2.5 text-gray-400" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === "Enter" && q.trim() && !exact) {
              e.preventDefault();
              const id = await onCreate(q.trim());
              if (id) onChange([...value, id]);
              setQ("");
            }
          }}
          placeholder="Nome do marcador"
          className="h-8 w-full rounded-md border border-gray-200 bg-transparent pl-7 pr-2 text-theme-sm focus:border-brand-300 focus:outline-none dark:border-gray-700"
        />
      </div>
      <ul className="max-h-56 overflow-y-auto custom-scrollbar">
        {shown.map((l) => (
          <li key={l.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-theme-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5">
              <input type="checkbox" checked={value.includes(l.id)} onChange={(e) => onChange(e.target.checked ? [...value, l.id] : value.filter((x) => x !== l.id))} />
              {l.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: labelHex(l.color) }} />}
              <span className="truncate">{l.name}</span>
            </label>
          </li>
        ))}
      </ul>
      {q.trim() && !exact && (
        <button
          type="button"
          className="mt-1 flex w-full items-center gap-1.5 rounded px-1 py-1 text-left text-theme-sm text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-500/10"
          onClick={async () => {
            const id = await onCreate(q.trim());
            if (id) onChange([...value, id]);
            setQ("");
          }}
        >
          <Plus size={14} /> Criar “{q.trim()}”
        </button>
      )}
    </div>
  );
}

/** Imagem da anotação (guardada no GED). */
export function AnnotationImageView({ image, className, onClick }: { image: AnnotationImage; className?: string; onClick?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetchVersion(image.version_id, "inline")
      .then((f) => {
        objectUrl = URL.createObjectURL(f.blob);
        if (alive) setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image.version_id]);
  if (failed) return <span className="block p-2 text-theme-xs text-gray-500">[imagem indisponível: {image.name}]</span>;
  return url ? (
    <img src={url} alt={image.name} title={image.name} onClick={onClick} className={cn("block w-full object-cover", onClick && "cursor-zoom-in", className)} data-annotation-image />
  ) : (
    <span className={cn("block h-28 w-full animate-pulse bg-black/5", className)} />
  );
}

// ---------- Fase 2: lembrete e vínculo ----------

const pad = (n: number) => String(n).padStart(2, "0");
/** Date → valor do <input type="datetime-local">. */
export const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Atalhos de lembrete como no Keep: mais tarde hoje, amanhã e próxima semana. */
export function reminderPresets(now = new Date()): { label: string; at: Date }[] {
  const at = (days: number, h: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, 0, 0, 0);
    return d;
  };
  const out: { label: string; at: Date }[] = [];
  if (now.getHours() < 18) out.push({ label: "Mais tarde hoje · 18:00", at: at(0, 18) });
  out.push({ label: "Amanhã · 08:00", at: at(1, 8) });
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  out.push({ label: "Próxima semana · seg., 08:00", at: at(toMonday, 8) });
  return out;
}

export function reminderText(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === today.toDateString()) return `Hoje, ${hm}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Amanhã, ${hm}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${d.getFullYear() !== today.getFullYear() ? `/${d.getFullYear()}` : ""}, ${hm}`;
}

export function ReminderPicker({
  value,
  whatsapp,
  onChange,
  onClose,
}: {
  value: string | null;
  whatsapp: boolean;
  onChange: (iso: string | null, whatsapp: boolean) => void;
  onClose: () => void;
}) {
  const [local, setLocal] = useState(value ? toLocalInput(new Date(value)) : "");
  const [wa, setWa] = useState(whatsapp);
  return (
    <div className="w-72 p-2" data-annotation-reminder>
      <p className="px-1 pb-1 text-theme-sm font-medium text-gray-700 dark:text-gray-300">Lembrete</p>
      {reminderPresets().map((p) => (
        <button
          key={p.label}
          type="button"
          onClick={() => {
            onChange(p.at.toISOString(), wa);
            onClose();
          }}
          className="block w-full rounded px-2 py-1.5 text-left text-theme-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-white/5"
        >
          {p.label}
        </button>
      ))}
      <div className="mt-1 border-t border-gray-100 px-1 pt-2 dark:border-gray-800">
        <label className="text-theme-xs text-gray-500">
          Escolher data e hora
          <input
            type="datetime-local"
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            className="mt-1 h-9 w-full rounded-md border border-gray-200 bg-transparent px-2 text-theme-sm dark:border-gray-700"
            data-annotation-reminder-input
          />
        </label>
        <label className="mt-2 flex items-center gap-2 text-theme-xs text-gray-600 dark:text-gray-400">
          <input type="checkbox" checked={wa} onChange={(e) => setWa(e.target.checked)} data-annotation-reminder-whatsapp />
          Avisar também pelo meu WhatsApp
        </label>
        <div className="mt-2 flex items-center justify-between">
          {value ? (
            <button
              type="button"
              onClick={() => {
                onChange(null, false);
                onClose();
              }}
              className="text-theme-xs text-error-600 hover:underline"
            >
              Remover lembrete
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={!local}
            onClick={() => {
              onChange(new Date(local).toISOString(), wa);
              onClose();
            }}
            className="rounded-md bg-brand-500 px-3 py-1.5 text-theme-xs font-medium text-white disabled:opacity-40"
            data-annotation-reminder-save
          >
            Salvar
          </button>
        </div>
      </div>
    </div>
  );
}

export type LinkType = "deal" | "person" | "organization";
export interface DraftLink {
  id: string;
  label: string;
  pipelineId?: string | null;
}
export type DraftLinks = Partial<Record<LinkType, DraftLink>>;

export const LINK_NOUN: Record<LinkType, string> = { deal: "Cartão", person: "Contato", organization: "Organização" };
