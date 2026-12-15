-- Hints: a short ID number for each person (#1, #2, ...), shown on the owner's dashboard (public/admin.html) so two
-- people with the same name can be told apart at a glance. Given in the order people joined and never reused: the
-- counter lives in app_keys ("member_num") and only goes up, so a deleted person's number isn't handed out again.
-- People added later get theirs the next time the dashboard loads (memberNums in src/wishlist.js).
ALTER TABLE members ADD COLUMN num INTEGER;
UPDATE members SET num = (
  SELECT COUNT(*) FROM members o WHERE o.created_at < members.created_at OR (o.created_at = members.created_at AND o.rowid <= members.rowid)
);
CREATE UNIQUE INDEX members_num ON members(num);
INSERT INTO app_keys (name, value) SELECT 'member_num', COALESCE(MAX(num), 0) FROM members WHERE true
  ON CONFLICT (name) DO UPDATE SET value = excluded.value;
