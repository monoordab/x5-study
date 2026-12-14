-- Family accounts sign in with a manager-assigned username. Legacy email accounts remain valid.
ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX users_username_unique ON users(username) WHERE username IS NOT NULL;
