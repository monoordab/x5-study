-- Family workspace: private study profile, opt-in progress summaries, and shared study materials.
CREATE TABLE family_profiles (
  group_id       TEXT NOT NULL,
  user_id        TEXT NOT NULL,
  level          TEXT NOT NULL DEFAULT '',
  institution    TEXT NOT NULL DEFAULT '',
  program        TEXT NOT NULL DEFAULT '',
  year           TEXT NOT NULL DEFAULT '',
  subjects       TEXT NOT NULL DEFAULT '',
  share_study    INTEGER NOT NULL DEFAULT 0 CHECK (share_study IN (0, 1)),
  updated_at     INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id),
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);

CREATE TABLE study_files (
  id             TEXT PRIMARY KEY,
  group_id       TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  owner_id       TEXT NOT NULL,
  owner_name     TEXT NOT NULL,
  title          TEXT NOT NULL,
  subject        TEXT NOT NULL DEFAULT '',
  filename       TEXT NOT NULL,
  content_type   TEXT NOT NULL,
  size           INTEGER NOT NULL,
  object_key     TEXT NOT NULL UNIQUE,
  created_at     INTEGER NOT NULL
);
CREATE INDEX study_files_group ON study_files(group_id, created_at DESC);
