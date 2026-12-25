-- Hints: a history of marks on wishes, so "did two people buy this?" has an answer. Unmarking deletes the claims row,
-- so without this nothing says it ever happened. Never returned to the wish's owner.
-- action: mark, unmark, join, leave (group gifts), blocked (tried to mark a wish that was taken), also (someone else
--   has it marked, and this person says they bought it too), returned (they don't have that extra one anymore).
-- season: the occasion the mark was for. open = 1: an "also" that still stands (cleared once it's returned or it
--   becomes their mark). title is a copy, so the history still reads right after a wish is edited or deleted.
CREATE TABLE claim_log (
  id         INTEGER PRIMARY KEY,
  owner_id   TEXT NOT NULL REFERENCES members(id),
  item_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  actor_id   TEXT NOT NULL REFERENCES members(id),
  action     TEXT NOT NULL,
  season     INTEGER,
  open       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX claim_log_owner ON claim_log(owner_id, created_at);
-- Small and only holds open extras: one per person per wish, and all a list view has to read.
CREATE UNIQUE INDEX claim_log_open ON claim_log(owner_id, item_id, actor_id) WHERE open = 1;

-- Marks that already stand start the history.
INSERT INTO claim_log (owner_id, item_id, title, actor_id, action, season, created_at)
  SELECT i.owner_id, i.id, i.title, c.buyer_id, CASE WHEN c.chip_in = 1 THEN 'join' ELSE 'mark' END, c.season, c.created_at
    FROM claims c JOIN items i ON i.id = c.item_id;
