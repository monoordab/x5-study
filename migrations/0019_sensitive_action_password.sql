CREATE TABLE security_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  action_password_hash TEXT NOT NULL,
  action_password_salt TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
