-- Holidays a person celebrates themselves (src/lib/occasions.js PERSONAL_HOLIDAYS: Mother's Day, Father's Day,
-- Valentine's Day). Those count for someone only when a circle of theirs has the holiday on AND they turned it on
-- here (Alexis, Dec 26 2026: "each person opts in"). Christmas, Hanukkah and a circle's own days stay on for everyone.
CREATE TABLE IF NOT EXISTS member_holidays (
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, kind)
);
-- 1 once they (or whoever looks after them) answered "Which of these do you get gifts for?" (the My list card).
ALTER TABLE members ADD COLUMN holidays_asked INTEGER NOT NULL DEFAULT 0;
