-- Holidays per circle (src/lib/occasions.js HOLIDAYS). One row per holiday a circle keeps. kind is a built-in
-- ("christmas", "valentines", "mothers", "fathers", "hanukkah") or "custom:<id>" with its own name, month and day.
-- A person's holidays are the ones on in any circle they're in. Every circle today keeps Christmas, as before.
CREATE TABLE IF NOT EXISTS circle_occasions (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT,
  month INTEGER,
  day INTEGER,
  created_at TEXT NOT NULL,
  PRIMARY KEY (group_id, kind)
);
INSERT OR IGNORE INTO circle_occasions (group_id, kind, created_at) SELECT id, 'christmas', datetime('now') FROM groups;
