-- Admin-created accounts and coarse last-active status for the evaluation dashboard.
ALTER TABLE users ADD COLUMN last_active_at INTEGER;
UPDATE users
   SET last_active_at = NULLIF(MAX(
     COALESCE((SELECT MAX(created_at) FROM sessions s WHERE s.user_id = users.id), 0),
     COALESCE((SELECT updated_at FROM progress p WHERE p.user_id = users.id), 0)
   ), 0);
