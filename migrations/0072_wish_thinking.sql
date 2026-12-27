-- Hints: "Thinking about it" on someone else's wish. Other people shopping for them see who's considering it; nothing
-- is taken, and it's never returned to the wish's owner. Removed when that person marks the wish, and only shown for
-- a while (THINKING_DAYS in src/lib/thinking.js).
CREATE TABLE wish_thinking (
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  member_id  TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, member_id)
);
CREATE INDEX wish_thinking_member ON wish_thinking(member_id);
