-- Family study materials are a shared name/subject list; files can be organised separately.
DROP TABLE IF EXISTS study_files;

CREATE TABLE family_materials (
  id         TEXT PRIMARY KEY,
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  owner_id   TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  title      TEXT NOT NULL,
  subject    TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX family_materials_group ON family_materials(group_id, created_at DESC);
