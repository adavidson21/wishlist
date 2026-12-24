-- Hints: "Got it myself". A wish you bought for yourself leaves everyone's list and goes to your Received list,
-- the same as a gift you got (received_at, received_season = the day you got it). got_self_at marks it as your
-- own purchase, so Received says so and someone who had already marked it sees why it's gone.
ALTER TABLE items ADD COLUMN got_self_at TEXT;
