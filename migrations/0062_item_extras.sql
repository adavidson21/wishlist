-- Hints: more ways to say exactly which one, past size and color ("Storage: 256 GB", "Scent: Lavender").
-- extras: JSON array of [label, value] pairs, at most 6, in the order the owner added them. NULL = none.
ALTER TABLE items ADD COLUMN extras TEXT;
