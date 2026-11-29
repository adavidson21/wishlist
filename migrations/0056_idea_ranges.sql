-- Gift ideas for someone else get the same vaguer details as wishes (0055_wish_ranges): a category the giver picked
-- ("An idea" chips, or Experiences) and a ballpark price instead of an exact one.
-- price_range: 'u25', '25-50', '50-100', '100+' (NULL = none).
ALTER TABLE private_ideas ADD COLUMN category TEXT;
ALTER TABLE private_ideas ADD COLUMN price_range TEXT;
