-- Add academic task categories, progress states, steps, and per-account in-app reminders.
ALTER TABLE family_tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT 'task'
  CHECK (task_type IN ('task', 'assignment', 'exam', 'habit'));
ALTER TABLE family_tasks ADD COLUMN progress_status TEXT NOT NULL DEFAULT 'open'
  CHECK (progress_status IN ('open', 'in_progress', 'done'));
UPDATE family_tasks SET progress_status = status;
UPDATE family_tasks SET task_type = 'habit' WHERE repeat_rule != 'once';

CREATE TABLE family_task_steps (
  id           TEXT PRIMARY KEY,
  task_id      TEXT NOT NULL REFERENCES family_tasks(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL,
  title        TEXT NOT NULL,
  completed_at INTEGER,
  created_at   INTEGER NOT NULL,
  UNIQUE (task_id, position)
);
CREATE INDEX family_task_steps_order ON family_task_steps(task_id, position);

CREATE TABLE family_reminder_preferences (
  user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  reminder_time TEXT NOT NULL DEFAULT '18:00' CHECK (reminder_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  updated_at    INTEGER NOT NULL
);
