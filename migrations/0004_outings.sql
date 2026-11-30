-- "لمّات": plans a group makes together — vote on place and time, who's coming, who brings what, who paid.

CREATE TABLE outings (
  id           TEXT PRIMARY KEY,
  group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  created_by   TEXT NOT NULL,                       -- the organiser (kept even if they leave)
  title        TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  currency     TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'planning',    -- planning | confirmed | cancelled
  place_id     TEXT,                                -- chosen option once confirmed
  time_id      TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX outings_group ON outings(group_id, updated_at);

CREATE TABLE outing_options (
  id           TEXT PRIMARY KEY,
  outing_id    TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,                       -- place | time
  label        TEXT NOT NULL,
  at           INTEGER,                             -- for times: unix ms
  created_by   TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX outing_options_outing ON outing_options(outing_id);

CREATE TABLE outing_votes (
  option_id    TEXT NOT NULL REFERENCES outing_options(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (option_id, user_id)
);

CREATE TABLE outing_rsvp (
  outing_id    TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL,                       -- going | maybe | no
  at           INTEGER NOT NULL,
  PRIMARY KEY (outing_id, user_id)
);

CREATE TABLE outing_items (
  id           TEXT PRIMARY KEY,
  outing_id    TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
  label        TEXT NOT NULL,
  claimed_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_by   TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX outing_items_outing ON outing_items(outing_id);

CREATE TABLE outing_expenses (
  id           TEXT PRIMARY KEY,
  outing_id    TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
  paid_by      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);
CREATE INDEX outing_expenses_outing ON outing_expenses(outing_id);

CREATE TABLE outing_comments (
  id           TEXT PRIMARY KEY,
  outing_id    TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body         TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX outing_comments_outing ON outing_comments(outing_id, created_at);
