-- Star wallet, 5-star daily cap, prayer timing, family reward shop and redemption requests.
CREATE TABLE family_star_ledger (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL CHECK (delta BETWEEN -1000 AND 1000),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('earn','spend','refund')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  study_date TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE,
  UNIQUE (group_id,user_id,source_type,source_id)
);
CREATE INDEX family_star_balance ON family_star_ledger(group_id,user_id,created_at);
CREATE INDEX family_star_daily ON family_star_ledger(group_id,user_id,study_date,entry_type);

CREATE TABLE family_prayer_schedules (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  study_date TEXT NOT NULL,
  prayer TEXT NOT NULL CHECK(prayer IN ('fajr','dhuhr','asr','maghrib','isha')),
  adhan_time TEXT NOT NULL CHECK(adhan_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  grace_minutes INTEGER NOT NULL CHECK(grace_minutes BETWEEN 0 AND 60),
  timezone_offset INTEGER NOT NULL DEFAULT 180,
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(group_id,study_date,prayer)
);
CREATE TABLE family_prayer_logs (
  group_id TEXT NOT NULL, user_id TEXT NOT NULL, prayer TEXT NOT NULL CHECK(prayer IN ('fajr','dhuhr','asr','maghrib','isha')),
  study_date TEXT NOT NULL, prayed_at INTEGER NOT NULL, on_time INTEGER NOT NULL CHECK(on_time IN (0,1)),
  PRIMARY KEY(group_id,user_id,prayer,study_date),
  FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE
);

CREATE TABLE family_reward_items (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL, reward_type TEXT NOT NULL CHECK(reward_type IN ('cash','credit','gift')),
  stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 1000), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL
);
CREATE TABLE family_reward_requests (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL, item_id TEXT, reward_type TEXT NOT NULL CHECK(reward_type IN ('cash','credit','gift')),
  title TEXT NOT NULL, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 1000), amount_syp INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied')),
  created_at INTEGER NOT NULL, resolved_at INTEGER, resolved_by TEXT,
  FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(item_id) REFERENCES family_reward_items(id) ON DELETE SET NULL
);
CREATE INDEX family_reward_requests_queue ON family_reward_requests(group_id,status,created_at DESC);
