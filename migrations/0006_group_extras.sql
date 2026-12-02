-- Group extras: shared khatma (30 parts to take and finish), a weekly goal for the whole group, and "عاشت إيدك" cheers.

CREATE TABLE khatmas (
  id           TEXT PRIMARY KEY,
  group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  created_by   TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open'          -- open | complete
);
CREATE INDEX khatmas_group ON khatmas(group_id, created_at);

CREATE TABLE khatma_parts (
  khatma_id    TEXT NOT NULL REFERENCES khatmas(id) ON DELETE CASCADE,
  juz          INTEGER NOT NULL,                      -- 1..30
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  done         INTEGER NOT NULL DEFAULT 0,
  claimed_at   INTEGER,
  done_at      INTEGER,
  PRIMARY KEY (khatma_id, juz)
);

-- one repeating weekly goal per group, measured from the numbers of members who take part in the ranking
CREATE TABLE group_goals (
  group_id     TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  metric       TEXT NOT NULL,                         -- minutes | lessons | pages | days
  target       INTEGER NOT NULL,
  set_by       TEXT NOT NULL,
  set_at       INTEGER NOT NULL
);

-- a cheer: at most one per person per day, only between members who take part in the ranking
CREATE TABLE kudos (
  group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_user    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day          TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (group_id, from_user, to_user, day)
);
CREATE INDEX kudos_group_day ON kudos(group_id, day);
