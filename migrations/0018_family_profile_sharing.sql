-- Keep education-profile sharing distinct from mandatory member progress summaries.
ALTER TABLE family_profiles ADD COLUMN share_profile INTEGER NOT NULL DEFAULT 0 CHECK(share_profile IN (0,1));
UPDATE family_profiles SET share_profile = share_study;
