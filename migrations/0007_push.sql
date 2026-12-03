-- Web Push: one row per device that opted in. `kinds` is a comma list (adhkar,wird,tasks,exams),
-- `tz` the device's IANA time zone, `sent` the slot keys already sent today (so nothing is sent twice).
CREATE TABLE push_subs (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  kinds      TEXT NOT NULL DEFAULT '',
  tz         TEXT NOT NULL DEFAULT 'UTC',
  sent       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subs_user ON push_subs(user_id);
