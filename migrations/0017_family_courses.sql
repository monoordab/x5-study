-- Family course catalog, approval requests, lesson plans, and manager-provided video links.
CREATE TABLE family_courses (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  slug TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE(group_id,slug)
);
CREATE INDEX family_courses_active ON family_courses(group_id,active,title);

CREATE TABLE family_course_lessons (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES family_courses(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(course_id,position)
);
CREATE INDEX family_course_lessons_order ON family_course_lessons(course_id,position);

CREATE TABLE family_course_requests (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES family_courses(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT REFERENCES users(id),
  FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX family_course_one_pending_request ON family_course_requests(group_id,user_id,course_id) WHERE status='pending';
CREATE INDEX family_course_requests_queue ON family_course_requests(group_id,status,created_at DESC);

CREATE TABLE family_course_enrollments (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES family_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL UNIQUE REFERENCES family_course_requests(id),
  enrolled_at INTEGER NOT NULL,
  enrolled_by TEXT NOT NULL REFERENCES users(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  PRIMARY KEY(group_id,course_id,user_id),
  FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id) ON DELETE CASCADE
);
