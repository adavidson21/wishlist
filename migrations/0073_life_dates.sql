-- Life dates (Alexis, Dec 26 2026): a person's or a household's own gift days, like a graduation, a wedding, an
-- anniversary or a retirement. Holidays are shared by a circle (circle_occasions); these belong to one person
-- (member_id) or one household (household_id, "Both of us"), never both. See src/lib/occasions.js LIFE_KINDS.
--   kind: anniversary | graduation | wedding | shower | housewarming | retirement | other (name required)
--   month, day: the date. year: set for a date that happens once ("Just once"), NULL for every year.
--   audience: 'all' (everyone who shops for them) or 'household' (just their household, like an anniversary).
-- Gifts are still filed under the date (YYYYMMDD seasons), so editing or removing a date never loses a mark.
CREATE TABLE IF NOT EXISTS life_dates (
  id TEXT PRIMARY KEY,
  member_id TEXT REFERENCES members(id) ON DELETE CASCADE,
  household_id TEXT REFERENCES households(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 31),
  year INTEGER,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'household')),
  created_at TEXT NOT NULL,
  CHECK ((member_id IS NULL) <> (household_id IS NULL))
);
CREATE INDEX IF NOT EXISTS life_dates_member ON life_dates (member_id);
CREATE INDEX IF NOT EXISTS life_dates_household ON life_dates (household_id);
-- Anniversaries saved on households (migration 0061) move here: every year, both of us, just the household.
-- households.anniversary is no longer read or written after this.
INSERT INTO life_dates (id, household_id, kind, month, day, audience, created_at)
  SELECT 'anniv-' || id, id, 'anniversary', CAST(substr(anniversary, 1, 2) AS INTEGER), CAST(substr(anniversary, 4, 2) AS INTEGER), 'household', datetime('now')
  FROM households WHERE anniversary GLOB '[0-9][0-9]-[0-9][0-9]';
UPDATE households SET anniversary = NULL;
