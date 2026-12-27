-- Hints: three indexes on members, so everyday screens stop reading every person in the app (D1 bills each row a query
-- looks at). All are partial and only change when
-- someone joins, is handed over, or a just-me person is shared.
-- "Who do you look after?" (surpriseModes, just-me people, GET looked), asked on most screens.
CREATE INDEX IF NOT EXISTS members_managed ON members(managed_by) WHERE managed_by IS NOT NULL;
-- Just-me people a household shares (GET me, GET tracker, ideaViewer).
CREATE INDEX IF NOT EXISTS members_just_me_hh ON members(just_me_hh) WHERE just_me_hh IS NOT NULL;
-- "Who runs Hints?" (appOwner): the first person who joined, asked every time the app opens.
CREATE INDEX IF NOT EXISTS members_first ON members(created_at, id) WHERE managed_by IS NULL;
