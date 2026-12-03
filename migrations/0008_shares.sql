-- Share packs: a snapshot of someone's habits / adhkar / reading list behind a short code. Anyone signed in and approved
-- can preview it and add it to their own plan. (Web Push was dropped in favour of in-app reminders.)
DROP TABLE IF EXISTS push_subs;

CREATE TABLE shares (
  code       TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX shares_user ON shares(user_id, created_at);
