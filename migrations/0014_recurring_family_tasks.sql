-- A family task can be a one-off or recur daily / on selected weekdays.
ALTER TABLE family_tasks ADD COLUMN repeat_rule TEXT NOT NULL DEFAULT 'once';
ALTER TABLE family_tasks ADD COLUMN repeat_days TEXT NOT NULL DEFAULT '';

CREATE TABLE family_task_checkins (
  task_id      TEXT NOT NULL REFERENCES family_tasks(id) ON DELETE CASCADE,
  group_id     TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  study_date   TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, user_id, study_date),
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX family_task_checkins_member ON family_task_checkins(group_id, user_id, study_date DESC);

-- Recurring completions earn one lasting star per task/day, including when a routine is later removed.
CREATE TABLE family_routine_star_awards (
  task_id    TEXT NOT NULL,
  group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  study_date TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, user_id, study_date),
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
);
CREATE INDEX family_routine_stars_member ON family_routine_star_awards(group_id, user_id);
