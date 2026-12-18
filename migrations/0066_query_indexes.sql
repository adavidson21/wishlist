-- Hints: indexes for the hourly job (src/wishlist.js runSchedule), so it reads only the rows it needs instead of
-- every wish on every run (D1 bills each row a query looks at).
-- The new-wish digest asks "anything added since the last digest?" every hour (wishDigest).
CREATE INDEX IF NOT EXISTS items_created ON items(created_at);
-- Wishes still waiting for a category guess (guessCategories). Partial, so it only holds the few that are waiting.
CREATE INDEX IF NOT EXISTS items_uncategorized ON items(created_at)
  WHERE category IS NULL AND category_auto IS NULL AND removed_at IS NULL;
