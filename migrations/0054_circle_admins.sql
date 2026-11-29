-- Co-admins: a circle can have more than one admin. groups.created_by stays the main one (adminOf() picks the next
-- one if they leave); everyone else who runs the circle is a row here.
CREATE TABLE group_admins (
  group_id   TEXT NOT NULL REFERENCES groups(id),
  member_id  TEXT NOT NULL REFERENCES members(id),
  added_by   TEXT,
  added_at   TEXT NOT NULL,
  PRIMARY KEY (group_id, member_id)
);
CREATE INDEX group_admins_member ON group_admins(member_id);

-- Someone who uses Hints is asked before an admin adds them to another circle (family/add). They answer with
-- Join or No thanks (family/answer).
CREATE TABLE circle_invites (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups(id),
  member_id   TEXT NOT NULL REFERENCES members(id),
  invited_by  TEXT NOT NULL REFERENCES members(id),
  created_at  TEXT NOT NULL,
  UNIQUE (group_id, member_id)
);
CREATE INDEX circle_invites_member ON circle_invites(member_id);
