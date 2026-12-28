-- How well Hints reads each store's links (/admin Overview, "Links by store"): one row per store per day, one write per
-- link someone looks up that wasn't already remembered. No person and no link, and swept after 60 days.
CREATE TABLE link_stats (
  day    TEXT NOT NULL,
  site   TEXT NOT NULL,
  tries  INTEGER NOT NULL DEFAULT 0,
  named  INTEGER NOT NULL DEFAULT 0,
  priced INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, site)
);
