-- Wishlist: follow a gift after it's ordered. A new "shipped" status sits between ordered (NULL) and 'home'
-- (arrived), plus when it should arrive, a tracking link, and the day each step happened. Only ever returned
-- to the buyer (and their household for a shared budget), same as status and stash.
-- arrives_on: YYYY-MM-DD. track_url: http(s) link. stage_at: JSON object, step -> ISO time it was reached
-- ({"shipped": "...", "home": "..."}); the ordered day is the purchase's created_at.
ALTER TABLE claims ADD COLUMN arrives_on TEXT;
ALTER TABLE claims ADD COLUMN track_url TEXT;
ALTER TABLE claims ADD COLUMN stage_at TEXT;
ALTER TABLE idea_claims ADD COLUMN arrives_on TEXT;
ALTER TABLE idea_claims ADD COLUMN track_url TEXT;
ALTER TABLE idea_claims ADD COLUMN stage_at TEXT;
ALTER TABLE gift_card_gifts ADD COLUMN arrives_on TEXT;
ALTER TABLE gift_card_gifts ADD COLUMN track_url TEXT;
ALTER TABLE gift_card_gifts ADD COLUMN stage_at TEXT;
