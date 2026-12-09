-- Members choose separately whether their daily study notes are visible to family managers.
ALTER TABLE family_profiles ADD COLUMN share_daily INTEGER NOT NULL DEFAULT 0 CHECK (share_daily IN (0, 1));

CREATE TABLE family_daily_entries (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  study_date  TEXT NOT NULL,
  subject     TEXT NOT NULL DEFAULT '',
  activity    TEXT NOT NULL,
  minutes     INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 600),
  created_at  INTEGER NOT NULL,
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX family_daily_member_date ON family_daily_entries(group_id, user_id, study_date DESC, created_at DESC);

-- One lasting star for the first successful completion of each family task.
CREATE TABLE family_star_awards (
  task_id    TEXT PRIMARY KEY,
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO family_star_awards (task_id, group_id, user_id, created_at)
  SELECT id, group_id, assigned_to, COALESCE(completed_at, updated_at) FROM family_tasks WHERE status = 'done';
CREATE INDEX family_stars_member ON family_star_awards(group_id, user_id);
