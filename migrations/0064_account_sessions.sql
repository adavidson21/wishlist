-- Hints on the shared Accounts service (src/accounts.js): which shared session (Accounts sessions.id) each signed-in
-- device opened, so signing out here signs out that session too. NULL = none (Accounts off, or signed in before it).
ALTER TABLE devices ADD COLUMN account_session TEXT;
