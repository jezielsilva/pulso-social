-- Permite contas do Threads. SQLite não altera CHECK: recria a tabela preservando o vínculo dos posts.
CREATE TABLE _post_acc AS SELECT id, account_id FROM posts WHERE account_id IS NOT NULL;
CREATE TABLE accounts_new (
  id TEXT PRIMARY KEY,
  network TEXT NOT NULL CHECK (network IN ('instagram','x','threads')),
  external_id TEXT NOT NULL,
  username TEXT,
  name TEXT,
  avatar TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  token_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (network, external_id)
);
INSERT INTO accounts_new SELECT id, network, external_id, username, name, avatar, access_token, refresh_token, token_expires_at, created_at FROM accounts;
DROP TABLE accounts;
ALTER TABLE accounts_new RENAME TO accounts;
UPDATE posts SET account_id = (SELECT account_id FROM _post_acc WHERE _post_acc.id = posts.id) WHERE id IN (SELECT id FROM _post_acc);
DROP TABLE _post_acc;
