-- Assignable family study tasks, separated from each student's private personal plan.
CREATE TABLE family_tasks (
  id           TEXT PRIMARY KEY,
  group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  assigned_to  TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  title        TEXT NOT NULL,
  subject      TEXT NOT NULL DEFAULT '',
  due_date     TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  completed_at INTEGER,
  FOREIGN KEY (group_id, assigned_to) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX family_tasks_group_due ON family_tasks(group_id, due_date, status);
CREATE INDEX family_tasks_member ON family_tasks(group_id, assigned_to, due_date);
