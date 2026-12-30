-- Selo "Parceria paga" (posts do X com link de afiliado ou publicidade)
ALTER TABLE posts ADD COLUMN paid_partnership INTEGER NOT NULL DEFAULT 0;
