-- X5 Study: accounts, sessions and each user's saved progress.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,                -- random id (UUID)
  email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash   TEXT NOT NULL,                   -- PBKDF2-SHA256, base64
  pass_salt   TEXT NOT NULL,                   -- random 16 bytes, base64
  pass_iter   INTEGER NOT NULL,                -- PBKDF2 iterations used
  created_at  INTEGER NOT NULL                 -- unix ms
);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,                -- SHA-256 of the cookie token (the raw token is never stored)
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE progress (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,                   -- the app state as JSON
  updated_at  INTEGER NOT NULL                 -- unix ms, used to spot newer copies
);

-- failed sign-in attempts, to slow down password guessing
CREATE TABLE login_attempts (
  key         TEXT PRIMARY KEY,                -- 'ip:<ip>' or 'email:<email>'
  count       INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
