-- Your own order for your wish list (drag to reorder on My list). NULL = not placed yet: those come first,
-- top picks then newest, so a new wish shows up at the top. Others see this order by default.
ALTER TABLE items ADD COLUMN sort_pos INTEGER;
