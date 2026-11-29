-- Hints: people only you shop for (a teacher, the bus driver, coworkers). A managed person (managed_by = you) with
-- just_me = 1 is in no circle, so no circle ever sees them, and they never sign in.
-- just_me_hh: set when you share them with your household (joint budgets). It's not members.household_id, which would
-- pull them into your household's circles.
ALTER TABLE members ADD COLUMN just_me INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN just_me_hh TEXT;
