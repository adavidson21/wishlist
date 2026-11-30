-- Gift ideas get what wishes have: your own photo (kept, not only used to guess what it is), and a size and color.
-- While an idea has its own photo, private_ideas.image_url points at GET photo?d=<idea id>, and it wins over the store's.
CREATE TABLE idea_photos (
  idea_id    TEXT PRIMARY KEY,
  photo      TEXT NOT NULL,   -- JPEG data URL from the app
  v          TEXT NOT NULL,   -- version for the photo URL, changes with each new photo
  updated_at TEXT NOT NULL
);
ALTER TABLE private_ideas ADD COLUMN size TEXT;
ALTER TABLE private_ideas ADD COLUMN color TEXT;
