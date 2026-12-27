-- Tipos de funil cadastráveis (spec 01, seção 2.2): "Licitação", "Chamado",
-- "Obra"... Cada tipo tem por base um dos três tipos padrão (comercial,
-- operacional, projeto) e se comporta igual a ele (campos, desfechos, tags,
-- campos personalizados, financeiro); só os textos mudam (nome do cartão).

CREATE TABLE card_type (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspace(id),
  -- Nome do cartão no singular, como aparece nas telas ("Licitação").
  name          TEXT NOT NULL,
  -- Gênero do nome, para "Nova licitação" / "Novo chamado".
  gender        TEXT NOT NULL DEFAULT 'm' CHECK (gender IN ('m', 'f')),
  base_type     TEXT NOT NULL CHECK (base_type IN ('comercial', 'operacional', 'projeto')),
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT,
  deleted_at    TEXT,
  version       INTEGER NOT NULL DEFAULT 1
);

-- Funil de um tipo cadastrado (NULL = só o tipo padrão de pipeline.type).
ALTER TABLE pipeline ADD COLUMN card_type_id TEXT REFERENCES card_type(id);
