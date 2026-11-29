-- Vaguer wishes ("cozy socks, $25 to $50, something like this is fine").
-- price_range: a ballpark instead of an exact price: 'u25', '25-50', '50-100', '100+' (NULL = none).
-- flex: how picky the owner is: 'exact' (exactly this), 'similar' (something like this is fine), 'surprise' (surprise me). NULL = not said.
ALTER TABLE items ADD COLUMN price_range TEXT;
ALTER TABLE items ADD COLUMN flex TEXT;
