-- Group ranking ("الترتيب"): each member chooses, per group, whether to take part. Off until they say yes.
-- Leaving the group deletes the membership row, so the choice is forgotten with it.
ALTER TABLE group_members ADD COLUMN share_stats INTEGER NOT NULL DEFAULT 0;
