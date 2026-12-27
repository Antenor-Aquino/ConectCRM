// Configurações: menu lateral com as seções. As que chegam em outras fases
// aparecem desabilitadas, com a fase indicada.
import { useEffect, useState } from "react";
import { Ban, Bell, Database, LayoutGrid, MessageCircle, Trash2, FileText, Plug, Sparkles, KeyRound, ListChecks, Mail, Package, Receipt, SlidersHorizontal, Tags, Users, UsersRound, Workflow } from "lucide-react";
import { TaPanel, cn } from "@tailadmin";
import { planLabel } from "../../lib/license";
import { useLicense } from "../license/LicenseGate";
import type { DbEnv } from "../../lib/environment";
import { ActivityTypesSettings } from "./ActivityTypesSettings";
import { AiSettings } from "./AiSettings";
import { BackupSettings } from "./BackupSettings";
import { MenusSettings } from "./MenusSettings";
import { CustomFieldsSettings } from "./CustomFieldsSettings";
import { DocumentsSettings } from "./DocumentsSettings";
import { EmailSettings } from "./EmailSettings";
import { IntegrationsSettings } from "./IntegrationsSettings";
import { NotificationsSettings } from "./NotificationsSettings";
import { TrashSettings } from "./TrashSettings";
import { WhatsAppSettings } from "./WhatsAppSettings";
import { LossReasonsSettings } from "./LossReasonsSettings";
import { FunnelTypesSettings } from "./FunnelTypesSettings";
import { ProductsSettings } from "./ProductsSettings";
import { NfseSettings } from "./NfseSettings";
import { TagsSettings } from "./TagsSettings";
import { TeamsSettings } from "./TeamsSettings";
import { UsersSettings } from "./UsersSettings";

export type Section = "usuarios" | "equipes" | "licenca" | "tags" | "campos" | "produtos" | "motivos" | "tipos" | "tiposFunil" | "documentos" | "backup" | "ia" | "email" | "notificacoes" | "integracoes" | "lixeira" | "whatsapp" | "nfse" | "menus";

const SECTIONS: { id: Section | null; label: string; icon: React.ReactNode; phase?: string }[] = [
  { id: "usuarios", label: "Usuários", icon: <Users size={16} /> },
  { id: "equipes", label: "Equipes", icon: <UsersRound size={16} /> },
  { id: "licenca", label: "Licença", icon: <KeyRound size={16} /> },
  { id: "tags", label: "Tags", icon: <Tags size={16} /> },
  { id: "campos", label: "Campos personalizados", icon: <SlidersHorizontal size={16} /> },
  { id: "produtos", label: "Produtos e serviços", icon: <Package size={16} /> },
  { id: "nfse", label: "Nota fiscal", icon: <Receipt size={16} /> },
  { id: "tiposFunil", label: "Tipos de funil", icon: <Workflow size={16} /> },
  { id: "motivos", label: "Motivos de perda", icon: <Ban size={16} /> },
  { id: "tipos", label: "Tipos de atividade", icon: <ListChecks size={16} /> },
  { id: "documentos", label: "Documentos (GED)", icon: <FileText size={16} /> },
  { id: "email", label: "E-mail", icon: <Mail size={16} /> },
  { id: "whatsapp", label: "WhatsApp", icon: <MessageCircle size={16} /> },
  { id: "notificacoes", label: "Notificações", icon: <Bell size={16} /> },
  { id: "ia", label: "Inteligência artificial", icon: <Sparkles size={16} /> },
  { id: "integracoes", label: "Integrações", icon: <Plug size={16} /> },
  { id: "menus", label: "Menus", icon: <LayoutGrid size={16} /> },
  { id: "lixeira", label: "Lixeira", icon: <Trash2 size={16} /> },
  { id: "backup", label: "Backup e ambiente", icon: <Database size={16} /> },
];

export function SettingsView({ env, initialSection }: { env: DbEnv; initialSection?: Section }) {
  const [section, setSection] = useState<Section>(initialSection ?? "usuarios");
  return (
    <div className="flex gap-5">
      <aside className="w-60 shrink-0 self-start rounded-2xl border border-gray-200 bg-white p-3 shadow-theme-xs dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-2 px-2 text-base font-semibold text-gray-800 dark:text-white/90">Configurações</h2>
        {SECTIONS.map((s) => (
          <button
            key={s.label}
            type="button"
            disabled={!s.id}
            onClick={() => s.id && setSection(s.id)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-theme-sm",
              s.id === section ? "bg-brand-50 font-medium text-brand-600 dark:bg-brand-500/15" : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
              !s.id && "cursor-not-allowed opacity-50 hover:bg-transparent",
            )}
          >
            {s.icon}
            <span className="flex-1">{s.label}</span>
            {s.phase && <span className="text-[10px] text-gray-400">{s.phase}</span>}
          </button>
        ))}
      </aside>
      <div className="min-w-0 flex-1">
        {section === "usuarios" && <UsersSettings />}
        {section === "equipes" && <TeamsSettings />}
        {section === "licenca" && <LicensePanel />}
        {section === "tags" && <TagsSettings />}
        {section === "campos" && <CustomFieldsSettings />}
        {section === "produtos" && <ProductsSettings />}
        {section === "nfse" && <NfseSettings />}
        {section === "tiposFunil" && <FunnelTypesSettings />}
        {section === "motivos" && <LossReasonsSettings />}
        {section === "tipos" && <ActivityTypesSettings />}
        {section === "documentos" && <DocumentsSettings env={env} />}
        {section === "email" && <EmailSettings />}
        {section === "notificacoes" && <NotificationsSettings />}
        {section === "lixeira" && <TrashSettings />}
        {section === "menus" && <MenusSettings />}
        {section === "whatsapp" && <WhatsAppSettings />}
        {section === "integracoes" && <IntegrationsSettings />}
        {section === "ia" && (
          <div className="space-y-5">
            <AiSettings />
          </div>
        )}
        {section === "backup" && (
          <div className="space-y-5">
            <BackupSettings env={env} />
          </div>
        )}
      </div>
    </div>
  );
}

function LicensePanel() {
  const { result, openScreen, client } = useLicense();
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void client.savedKey().then(setKey);
  }, [client]);
  const masked = key ? `${key.slice(0, 11)}••••-••••-${key.slice(-4)}` : "—";
  return (
    <TaPanel title="Licença" subtitle="Licença por instalação (este computador).">
      <dl className="mb-4 grid grid-cols-[140px_1fr] gap-y-2 text-theme-sm">
        <dt className="text-gray-500">Situação</dt>
        <dd className="font-medium text-success-600">{result.valida ? "Ativa" : "Inativa"}</dd>
        <dt className="text-gray-500">Plano</dt>
        <dd className="text-gray-800 dark:text-white/90">{planLabel(result.dados) || "—"}</dd>
        <dt className="text-gray-500">Chave</dt>
        <dd className="font-mono text-gray-800 dark:text-white/90">{masked}</dd>
      </dl>
      <button type="button" className="text-theme-sm font-medium text-brand-600 hover:underline" onClick={openScreen}>
        Gerenciar licença (trocar chave, assinar, upgrade, cancelar) →
      </button>
    </TaPanel>
  );
}
