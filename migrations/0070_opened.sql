-- Hints: nothing about what was bought shows until you say you've opened your gifts.
-- opened_season: the last Christmas or birthday (YYYYMMDD) you said you opened gifts for.
-- held_secret = 1: held for an occasion you haven't said that about yet. Off shoppers' lists, but its owner still
-- sees it as a normal wish. settleReceived (src/lib/members.js) keeps it right, including for wishes already held.
ALTER TABLE members ADD COLUMN opened_season INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN held_secret INTEGER NOT NULL DEFAULT 0;
