// Ficha da organização: dados da Receita, contatos, negócios, tarefas, notas e histórico.
import { ORG_TYPE_LABEL } from "../../lib/orgType";
import { useGfActive } from "../useGfActive";
import { useCallback, useEffect, useState } from "react";
import { Building2, ExternalLink, Merge, Pencil, Star, Trash2 } from "lucide-react";
import { TaButton } from "@tailadmin";
import { call } from "../../rpc/client";
import type { OrganizationDetail as OrgData } from "../../db/contacts";
import type { CustomField } from "../../db/customFields";
import { formatCnpj } from "../../lib/cnpj";
import { formatCepInput } from "../../lib/cep";
import { useSession } from "../session";
import { searchOrganizations } from "../cards/searchers";
import { ErrorText, SectionLabel } from "../ui/form";
import { useImages } from "../ui/ImageUpload";
import { NotesPanel } from "../ui/NotesPanel";
import { formatPhone } from "../ui/PhoneInput";
import { TagChip } from "../ui/TagPicker";
import { DocumentsPanel } from "../documents/DocumentsPanel";
import { ClientFinancePanel } from "./ClientFinancePanel";
import { GfContactButton } from "./GfContactButton";
import { ChangeLogList, CustomValuesView, DrawerShell, InfoRow, RelatedCards, RelatedTasks, Tabs } from "./detailParts";
import { MergeDialog } from "../ui/MergeDialog";
import { OrganizationFormModal } from "./OrganizationFormModal";
import { errorText } from "../../lib/errors";
import { EmailLink, PhoneLink } from "../ui/ContactLinks";
import { websiteUrl } from "../../lib/contactLinks";

type Tab = "contatos" | "negocios" | "tarefas" | "documentos" | "notas" | "historico" | "financeiro";

export function OrganizationDetail({
  organizationId,
  onClose,
  onChanged,
  onOpenPerson,
  onOpenCard,
}: {
  organizationId: string;
  onClose: () => void;
  onChanged: () => void;
  onOpenPerson: (id: string) => void;
  onOpenCard: (pipelineId: string, cardId: string) => void;
}) {
  const { users } = useSession();
  const [o, setO] = useState<OrgData | null | undefined>(undefined);
  const [fields, setFields] = useState<CustomField[]>([]);
  const [tab, setTab] = useState<Tab>("contatos");
  // Aba Financeiro só com a integração com a Gestão Financeira ativada.
  const gfActive = !!useGfActive();
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const images = useImages([o?.logo_id]);

  // Os campos vêm junto: um campo novo pode ter sido criado no formulário de edição.
  const load = useCallback(
    () => Promise.all([call("organizations.get", { id: organizationId }).then((r) => setO(r ?? null)), call("customFields.list", { entity: "organization" }).then(setFields)]),
    [organizationId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const after = async () => {
    await load();
    onChanged();
  };

  if (o === undefined) return <DrawerShell onClose={onClose}>Carregando…</DrawerShell>;
  if (o === null) return <DrawerShell onClose={onClose}>Organização não encontrada.</DrawerShell>;

  const address = [
    [o.street, o.number].filter(Boolean).join(", "),
    o.complement,
    o.district,
    [o.city, o.state].filter(Boolean).join(" - "),
    o.cep && `CEP ${formatCepInput(o.cep)}`,
    o.country !== "Brasil" ? o.country : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const site = websiteUrl(o.website);

  return (
    <DrawerShell onClose={onClose}>
      <div className="mb-5 flex items-center gap-4 pr-10">
        {o.logo_id && images[o.logo_id] ? (
          <img src={images[o.logo_id]} alt="" className="h-16 w-16 rounded-2xl object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-warning-100 text-warning-700">
            <Building2 size={28} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-theme-xl font-semibold text-gray-800 dark:text-white/90">{o.name}
            {o.name_ext && <span className="font-normal text-gray-500" data-name-ext> - {o.name_ext}</span>}
          </h1>
          {o.legal_name && <p className="text-theme-sm text-gray-500">{o.legal_name}</p>}
        </div>
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        <TaButton startIcon={<Pencil size={15} />} onClick={() => setEditing(true)}>
          Editar
        </TaButton>
        <GfContactButton crmRef={`organization:${o.id}`} refreshKey={o.version} />
        <TaButton startIcon={<Merge size={15} />} onClick={() => setMerging(true)}>
          Mesclar duplicada
        </TaButton>
        <TaButton
          variant="ghost"
          className="ml-auto"
          startIcon={<Trash2 size={15} />}
          onClick={async () => {
            if (!confirm(`Excluir a organização "${o.name}"? Vai para a lixeira com as notas e as atividades ligadas só a ela, de onde pode ser restaurada.`)) return;
            try {
              await call("organizations.delete", { id: o.id });
              onChanged();
              onClose();
            } catch (e) {
              setError(errorText(e));
            }
          }}
        >
          Excluir
        </TaButton>
      </div>
      <ErrorText>{error}</ErrorText>

      <div className="grid gap-6 lg:grid-cols-[minmax(260px,2fr)_minmax(0,3fr)]">
        <div className="min-w-0">
          <SectionLabel className="mt-0">Empresa</SectionLabel>
          <InfoRow label="CNPJ">{o.cnpj && formatCnpj(o.cnpj)}</InfoRow>
          <InfoRow label="Tipo">{o.org_type ? ORG_TYPE_LABEL[o.org_type] : null}</InfoRow>
          <InfoRow label="Segmento">{o.segment}</InfoRow>
          <InfoRow label="Site">
            {site && (
              <a className="inline-flex items-center gap-1 text-brand-600 hover:underline" href={site} target="_blank" rel="noopener">
                {o.website} <ExternalLink size={12} />
              </a>
            )}
          </InfoRow>
          <InfoRow label="Responsável">{users.find((u) => u.id === o.owner_id)?.name}</InfoRow>
          <InfoRow label="Telefone">{o.phone && <PhoneLink phone={o.phone} className="text-brand-600">{formatPhone(o.phone)}</PhoneLink>}</InfoRow>
          <InfoRow label="E-mail">{o.email && <EmailLink email={o.email} className="text-brand-600">{o.email}</EmailLink>}</InfoRow>
          <InfoRow label="Endereço">{address}</InfoRow>
          <InfoRow label="Tags">
            {o.tags.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {o.tags.map((t) => (
                  <TagChip key={t.id} tag={t} />
                ))}
              </span>
            )}
          </InfoRow>
          <CustomValuesView fields={fields} values={o.customValues} />
          {o.description && (
            <>
              <SectionLabel>Descrição</SectionLabel>
              <p className="whitespace-pre-wrap text-theme-sm text-gray-700 dark:text-gray-300">{o.description}</p>
            </>
          )}
        </div>
        <div className="min-w-0">
          <Tabs<Tab>
            tabs={[
              ["contatos", `Contatos (${o.persons.length})`],
              ["negocios", "Negócios"],
              ["tarefas", "Atividades"],
              ["documentos", "Documentos"],
              ...(gfActive ? ([["financeiro", "Financeiro"]] as [Tab, string][]) : []),
              ["notas", "Notas"],
              ["historico", "Histórico"],
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === "contatos" &&
            (o.persons.length === 0 ? (
              <p className="text-theme-sm text-gray-400">Nenhum contato vinculado.</p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {o.persons.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="flex w-full items-center gap-2 py-2.5 text-left text-theme-sm text-brand-600 hover:underline" onClick={() => onOpenPerson(p.id)}>
                      {p.name}
                      {p.name_ext && <span className="text-gray-500"> - {p.name_ext}</span>}
                      {!!p.is_primary && <Star size={11} fill="currentColor" className="text-warning-500" />}
                    </button>
                  </li>
                ))}
              </ul>
            ))}
          {tab === "negocios" && <RelatedCards filter={{ organizationId: o.id }} onOpenCard={onOpenCard} />}
          {tab === "tarefas" && <RelatedTasks filter={{ organizationId: o.id }} />}
          {gfActive && tab === "financeiro" && <ClientFinancePanel filter={{ organizationId: o.id }} onOpenCard={onOpenCard} />}
          {tab === "documentos" && <DocumentsPanel type="organization" id={o.id} />}
          {tab === "notas" && <NotesPanel entityType="organization" entityId={o.id} title={o.name} />}
          {tab === "historico" && <ChangeLogList table="organization" id={o.id} />}
        </div>
      </div>

      {editing && (
        <OrganizationFormModal
          organizationId={o.id}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await after();
          }}
        />
      )}
      {merging && (
        <MergeDialog
          entity="organization"
          aId={o.id}
          search={searchOrganizations}
          onClose={() => setMerging(false)}
          onMerged={async (keepId) => {
            setMerging(false);
            // Ficou o outro registro: este deixou de existir.
            if (keepId !== o.id) {
              onChanged();
              onClose();
            } else await after();
          }}
        />
      )}
    </DrawerShell>
  );
}
