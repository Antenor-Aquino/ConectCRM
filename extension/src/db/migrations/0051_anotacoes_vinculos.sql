-- Anotações, fase 2 (spec 27): vínculo com cartão, contato ou organização e lembrete.
ALTER TABLE annotation ADD COLUMN deal_id TEXT REFERENCES deal(id);
ALTER TABLE annotation ADD COLUMN person_id TEXT REFERENCES person(id);
ALTER TABLE annotation ADD COLUMN organization_id TEXT REFERENCES organization(id);
-- Lembrete (ISO) e quando o aviso saiu; remind_whatsapp = avisar também pelo WhatsApp do usuário.
ALTER TABLE annotation ADD COLUMN remind_at TEXT;
ALTER TABLE annotation ADD COLUMN reminded_at TEXT;
ALTER TABLE annotation ADD COLUMN remind_whatsapp INTEGER NOT NULL DEFAULT 0;
CREATE INDEX annotation_deal ON annotation(deal_id) WHERE deleted_at IS NULL;
CREATE INDEX annotation_remind ON annotation(remind_at) WHERE deleted_at IS NULL AND reminded_at IS NULL;
