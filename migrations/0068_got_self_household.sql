-- Hints: "Got it myself" stays private unless you turn this on. Then your household sees what you got yourself in
-- the last 90 days on your page ("Got it themselves"). Off by default.
ALTER TABLE members ADD COLUMN got_self_hh INTEGER NOT NULL DEFAULT 0;
