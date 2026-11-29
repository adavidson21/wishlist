-- Hints: "Done shopping" for someone, per occasion (season is the occasion's YYYYMMDD, like budgets.season, so it
-- starts fresh each Christmas and birthday). Private to the shopper. members.done_shared: the shopper also shows
-- their checks to their household. The person a check is for never sees it, even if they're in that household.
CREATE TABLE shopping_done (
  author_id  TEXT NOT NULL REFERENCES members(id),
  subject_id TEXT NOT NULL REFERENCES members(id),
  season     INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (author_id, subject_id, season)
);
ALTER TABLE members ADD COLUMN done_shared INTEGER NOT NULL DEFAULT 0;
