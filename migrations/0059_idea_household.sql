-- Gift ideas are seen by the author's household by default (never by the person they're for, and never by anyone
-- managed / looked after). shared = 1 still means everyone shopping for them in your circles.
-- hh_share = 0 keeps an idea "Just me". Existing ideas become household-visible too (Alexis, 2026-11-30).
ALTER TABLE private_ideas ADD COLUMN hh_share INTEGER NOT NULL DEFAULT 1;
