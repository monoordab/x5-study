-- New accounts wait for the app owner's approval; invite links are single-use and say who they are for.

ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
UPDATE users SET approved = 1;                       -- accounts that exist today (the owner's) stay active

ALTER TABLE invites ADD COLUMN label TEXT NOT NULL DEFAULT '';   -- who the link is for, e.g. "حسن"
UPDATE invites SET max_uses = 1 WHERE max_uses IS NULL OR max_uses > 1;
