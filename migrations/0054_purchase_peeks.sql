-- Hints: surprises for the people who look after someone. A parent who looks after their kid's list (or anyone in
-- the kid's household) shops for them too, so other people's purchases on that list are hidden from them by
-- default. A row here means that viewer chose "Show what's been bought" for that person. Even then, buyer names
-- stay hidden (src/wishlist.js surpriseModes).
CREATE TABLE purchase_peeks (
  viewer_id  TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (viewer_id, subject_id)
);
