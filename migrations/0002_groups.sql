-- Account roles, profiles, groups, invites and an activity log.

ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';        -- 'user' | 'superadmin' (no API sets it)
ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN color TEXT NOT NULL DEFAULT '#8C96FF';
ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'basic';       -- 'basic' | 'x5' (the owner's own study program)
ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_by  TEXT NOT NULL,                                           -- who created it (kept after they leave)
  created_at  INTEGER NOT NULL
);

CREATE TABLE group_members (
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL,                                           -- 'owner' | 'admin' | 'member'
  joined_at   INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user ON group_members(user_id);

CREATE TABLE invites (
  code        TEXT PRIMARY KEY,                                        -- random, URL-safe
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  max_uses    INTEGER,                                                 -- NULL = no limit
  uses        INTEGER NOT NULL DEFAULT 0,
  revoked     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX invites_group ON invites(group_id);

CREATE TABLE audit (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          INTEGER NOT NULL,
  actor_id    TEXT,
  group_id    TEXT,
  action      TEXT NOT NULL,
  target_id   TEXT,
  detail      TEXT
);
CREATE INDEX audit_group ON audit(group_id, at);
