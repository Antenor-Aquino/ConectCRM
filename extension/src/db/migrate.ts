import type { DatabaseSync } from "./sql";
import migration0000 from "./migrations/0000_init.sql?raw";
import migration0001 from "./migrations/0001_activity_meeting_reminder.sql?raw";
import migration0002 from "./migrations/0002_pipeline_card_fields.sql?raw";
import migration0003 from "./migrations/0003_activity_end.sql?raw";
import migration0004 from "./migrations/0004_tag_activity.sql?raw";
import migration0005 from "./migrations/0005_ged.sql?raw";
import migration0006 from "./migrations/0006_note_documents.sql?raw";
import migration0007 from "./migrations/0007_tipo_prazo_final.sql?raw";
import migration0008 from "./migrations/0008_indice_atividade_cartao.sql?raw";
import migration0009 from "./migrations/0009_indices_volume.sql?raw";
import migration0010 from "./migrations/0010_numero_ticket.sql?raw";
import migration0011 from "./migrations/0011_vinculo_externo.sql?raw";
import migration0012 from "./migrations/0012_categorias_campos.sql?raw";
import migration0013 from "./migrations/0013_arquivar_cartao.sql?raw";
import migration0014 from "./migrations/0014_lembretes_notificacoes.sql?raw";
import migration0015 from "./migrations/0015_lixeira.sql?raw";
import migration0016 from "./migrations/0016_envio_whatsapp.sql?raw";
import migration0017 from "./migrations/0017_origem_registro.sql?raw";
import migration0018 from "./migrations/0018_financeiro.sql?raw";
import migration0019 from "./migrations/0019_financeiro_pacote.sql?raw";
import migration0020 from "./migrations/0020_campo_junto_ao_nome.sql?raw";
import migration0021 from "./migrations/0021_financeiro_contatos.sql?raw";
import migration0022 from "./migrations/0022_ged_pastas.sql?raw";
import migration0023 from "./migrations/0023_atividades_recorrentes.sql?raw";
import migration0024 from "./migrations/0024_lembrete_contato.sql?raw";
import migration0025 from "./migrations/0025_cartao_sem_financeiro.sql?raw";
import migration0026 from "./migrations/0026_primeiro_nome.sql?raw";
import migration0027 from "./migrations/0027_todo.sql?raw";
import migration0028 from "./migrations/0028_todo_lembretes.sql?raw";
import migration0029 from "./migrations/0029_todo_grupos.sql?raw";
import migration0030 from "./migrations/0030_todo_vinculos.sql?raw";
import migration0031 from "./migrations/0031_ged_todo.sql?raw";
import migration0032 from "./migrations/0032_nfse.sql?raw";
import migration0033 from "./migrations/0033_nfse_sem_funil.sql?raw";
import migration0034 from "./migrations/0034_nfse_textos.sql?raw";
import migration0035 from "./migrations/0035_nfse_emitida.sql?raw";
import migration0036 from "./migrations/0036_nfse_api.sql?raw";
import migration0037 from "./migrations/0037_nfse_xml.sql?raw";
import migration0038 from "./migrations/0038_nfse_cancelamento.sql?raw";
import migration0039 from "./migrations/0039_nfse_danfse_ged.sql?raw";
import migration0040 from "./migrations/0040_cobranca.sql?raw";
import migration0041 from "./migrations/0041_lembrete_anexos.sql?raw";
import migration0042 from "./migrations/0042_cobranca_inter.sql?raw";
import migration0043 from "./migrations/0043_cobranca_baixa_gf.sql?raw";
import migration0044 from "./migrations/0044_cartao_organizacoes.sql?raw";
import migration0045 from "./migrations/0045_organizacao_tipo.sql?raw";
import migration0046 from "./migrations/0046_chatwoot_ticket.sql?raw";
import migration0047 from "./migrations/0047_chatwoot_cancelamento.sql?raw";
import migration0048 from "./migrations/0048_funil_ficha_cartao.sql?raw";
import migration0049 from "./migrations/0049_cartao_pendente.sql?raw";
import migration0050 from "./migrations/0050_anotacoes.sql?raw";
import migration0051 from "./migrations/0051_anotacoes_vinculos.sql?raw";
import migration0052 from "./migrations/0052_anotacoes_marcador_cor.sql?raw";
import migration0053 from "./migrations/0053_tipos_de_funil.sql?raw";

export const MIGRATIONS: { name: string; sql: string }[] = [
  { name: "0000_init.sql", sql: migration0000 },
  { name: "0001_activity_meeting_reminder.sql", sql: migration0001 },
  { name: "0002_pipeline_card_fields.sql", sql: migration0002 },
  { name: "0003_activity_end.sql", sql: migration0003 },
  { name: "0004_tag_activity.sql", sql: migration0004 },
  { name: "0005_ged.sql", sql: migration0005 },
  { name: "0006_note_documents.sql", sql: migration0006 },
  { name: "0007_tipo_prazo_final.sql", sql: migration0007 },
  { name: "0008_indice_atividade_cartao.sql", sql: migration0008 },
  { name: "0009_indices_volume.sql", sql: migration0009 },
  { name: "0010_numero_ticket.sql", sql: migration0010 },
  { name: "0011_vinculo_externo.sql", sql: migration0011 },
  { name: "0012_categorias_campos.sql", sql: migration0012 },
  { name: "0013_arquivar_cartao.sql", sql: migration0013 },
  { name: "0014_lembretes_notificacoes.sql", sql: migration0014 },
  { name: "0015_lixeira.sql", sql: migration0015 },
  { name: "0016_envio_whatsapp.sql", sql: migration0016 },
  { name: "0017_origem_registro.sql", sql: migration0017 },
  { name: "0018_financeiro.sql", sql: migration0018 },
  { name: "0019_financeiro_pacote.sql", sql: migration0019 },
  { name: "0020_campo_junto_ao_nome.sql", sql: migration0020 },
  { name: "0021_financeiro_contatos.sql", sql: migration0021 },
  { name: "0022_ged_pastas.sql", sql: migration0022 },
  { name: "0023_atividades_recorrentes.sql", sql: migration0023 },
  { name: "0024_lembrete_contato.sql", sql: migration0024 },
  { name: "0025_cartao_sem_financeiro.sql", sql: migration0025 },
  { name: "0026_primeiro_nome.sql", sql: migration0026 },
  { name: "0027_todo.sql", sql: migration0027 },
  { name: "0028_todo_lembretes.sql", sql: migration0028 },
  { name: "0029_todo_grupos.sql", sql: migration0029 },
  { name: "0030_todo_vinculos.sql", sql: migration0030 },
  { name: "0031_ged_todo.sql", sql: migration0031 },
  { name: "0032_nfse.sql", sql: migration0032 },
  { name: "0033_nfse_sem_funil.sql", sql: migration0033 },
  { name: "0034_nfse_textos.sql", sql: migration0034 },
  { name: "0035_nfse_emitida.sql", sql: migration0035 },
  { name: "0036_nfse_api.sql", sql: migration0036 },
  { name: "0037_nfse_xml.sql", sql: migration0037 },
  { name: "0038_nfse_cancelamento.sql", sql: migration0038 },
  { name: "0039_nfse_danfse_ged.sql", sql: migration0039 },
  { name: "0040_cobranca.sql", sql: migration0040 },
  { name: "0041_lembrete_anexos.sql", sql: migration0041 },
  { name: "0042_cobranca_inter.sql", sql: migration0042 },
  { name: "0043_cobranca_baixa_gf.sql", sql: migration0043 },
  { name: "0044_cartao_organizacoes.sql", sql: migration0044 },
  { name: "0045_organizacao_tipo.sql", sql: migration0045 },
  { name: "0046_chatwoot_ticket.sql", sql: migration0046 },
  { name: "0047_chatwoot_cancelamento.sql", sql: migration0047 },
  { name: "0048_funil_ficha_cartao.sql", sql: migration0048 },
  { name: "0049_cartao_pendente.sql", sql: migration0049 },
  { name: "0050_anotacoes.sql", sql: migration0050 },
  { name: "0051_anotacoes_vinculos.sql", sql: migration0051 },
  { name: "0052_anotacoes_marcador_cor.sql", sql: migration0052 },
  { name: "0053_tipos_de_funil.sql", sql: migration0053 },
];

/** Aplica as migrations pendentes; devolve quantas rodaram. */
export function runMigrations(db: DatabaseSync): number {
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);");
  const applied = new Set(db.exec("SELECT name FROM _migrations")[0]?.values.map((v) => v[0] as string) ?? []);
  let count = 0;
  for (const { name, sql } of MIGRATIONS) {
    if (applied.has(name)) continue;
    // Migrations que refazem tabelas (ex.: mudar um CHECK) marcam
    // "-- foreign_keys: off": o PRAGMA só vale fora da transação, e as chaves
    // são conferidas antes do COMMIT.
    const fkOff = sql.startsWith("-- foreign_keys: off");
    const fkWasOn = fkOff && db.exec("PRAGMA foreign_keys")[0]?.values[0]?.[0] === 1;
    if (fkOff) db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      if (fkOff && db.exec("PRAGMA foreign_key_check").length) throw new Error(`Migração ${name}: chaves estrangeiras inválidas.`);
      db.run("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)", [name, new Date().toISOString()]);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    } finally {
      if (fkWasOn) db.exec("PRAGMA foreign_keys = ON");
    }
    count++;
  }
  return count;
}
