-- Hints: group gifts get a buyer and a way to settle up. Additive only, so the app from before keeps working.
-- claims.lead = 1: the person buying this group gift (one chip_in row per wish and occasion). Starts as whoever
--   started it and can be handed to anyone else in the group.
-- claims.bought_at / total_cents (on the buyer's row): the buyer bought it, and what it cost in total (optional).
-- claims.paid_at (on everyone else's row): the buyer checked them off as paid back.
-- members.pay_app ('venmo', 'paypal', 'cashapp') and pay_handle: where people pay you back, shown only to the
--   people in a group gift you're buying.
ALTER TABLE claims ADD COLUMN lead INTEGER NOT NULL DEFAULT 0;
ALTER TABLE claims ADD COLUMN bought_at TEXT;
ALTER TABLE claims ADD COLUMN total_cents INTEGER;
ALTER TABLE claims ADD COLUMN paid_at TEXT;
ALTER TABLE members ADD COLUMN pay_app TEXT;
ALTER TABLE members ADD COLUMN pay_handle TEXT;

-- Group gifts already going: whoever started them is the buyer.
UPDATE claims SET lead = 1
 WHERE chip_in = 1 AND NOT EXISTS (
   SELECT 1 FROM claims c2 WHERE c2.item_id = claims.item_id AND c2.season = claims.season AND c2.chip_in = 1
      AND (c2.created_at < claims.created_at OR (c2.created_at = claims.created_at AND c2.buyer_id < claims.buyer_id)));
