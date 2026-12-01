-- foreign_keys: off
-- Anotações (spec 27): bloco de anotações pessoal no estilo Google Keep.
-- Cada usuário vê só as próprias (owner_id). Imagens ficam no GED, vinculadas
-- à anotação (document_link.entity_type = 'annotation').

CREATE TABLE annotation (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspace(id),
  owner_id      TEXT NOT NULL REFERENCES app_user(id),
  title         TEXT,
  body          TEXT,
  -- 'text' = texto livre; 'list' = lista de verificação (itens em annotation_item).
  kind          TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'list')),
  color         TEXT NOT NULL DEFAULT 'default',
  pinned        INTEGER NOT NULL DEFAULT 0,
  archived_at   TEXT,
  -- Ordem no mosaico (maior primeiro, como o Keep: a nova vai para o topo).
  position      REAL NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT,
  deleted_at    TEXT,
  version       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX annotation_owner ON annotation(owner_id, archived_at) WHERE deleted_at IS NULL;

CREATE TABLE annotation_item (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspace(id),
  annotation_id  TEXT NOT NULL REFERENCES annotation(id),
  text           TEXT NOT NULL,
  done           INTEGER NOT NULL DEFAULT 0,
  position       REAL NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  created_by     TEXT,
  updated_at     TEXT NOT NULL,
  updated_by     TEXT,
  deleted_at     TEXT,
  version        INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX annotation_item_annotation ON annotation_item(annotation_id) WHERE deleted_at IS NULL;

-- Marcadores próprios das Anotações (separados das etiquetas dos cartões), por usuário.
CREATE TABLE annotation_label (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspace(id),
  owner_id      TEXT NOT NULL REFERENCES app_user(id),
  name          TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT,
  deleted_at    TEXT,
  version       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX annotation_label_owner ON annotation_label(owner_id) WHERE deleted_at IS NULL;

CREATE TABLE annotation_label_link (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspace(id),
  annotation_id  TEXT NOT NULL REFERENCES annotation(id),
  label_id       TEXT NOT NULL REFERENCES annotation_label(id),
  created_at     TEXT NOT NULL,
  created_by     TEXT,
  updated_at     TEXT NOT NULL,
  updated_by     TEXT,
  deleted_at     TEXT,
  version        INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX annotation_label_link_unique ON annotation_label_link(annotation_id, label_id) WHERE deleted_at IS NULL;
CREATE INDEX annotation_label_link_label ON annotation_label_link(label_id) WHERE deleted_at IS NULL;

-- GED: documentos também se vinculam a anotações (entity_type 'annotation').
-- O SQLite não altera CHECK: a tabela é refeita (ver 0031_ged_todo.sql).
CREATE TABLE document_link_new (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspace(id),
  document_id   TEXT NOT NULL REFERENCES document(id),
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('person', 'organization', 'deal', 'activity', 'todo', 'annotation')),
  entity_id     TEXT NOT NULL,
  auto          INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  updated_by    TEXT,
  deleted_at    TEXT,
  version       INTEGER NOT NULL DEFAULT 1
);
INSERT INTO document_link_new SELECT id, workspace_id, document_id, entity_type, entity_id, auto, created_at, created_by, updated_at, updated_by, deleted_at, version FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE UNIQUE INDEX document_link_unique ON document_link(document_id, entity_type, entity_id) WHERE deleted_at IS NULL;
CREATE INDEX document_link_entity ON document_link(entity_type, entity_id) WHERE deleted_at IS NULL;
