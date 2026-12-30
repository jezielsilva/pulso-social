-- Configurações simples (chave/valor). Usada para guardar o chat do Telegram conectado.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
