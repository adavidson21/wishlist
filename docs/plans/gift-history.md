# Plan: Gift history

Status: shipped (Nov 2026).

## Problem

Budget and Purchases only show upcoming occasions. After Christmas there's no record of what you gave anyone, so it's easy to repeat a gift and hard to plan next year's budget.

## What it does

- **Budget > Past gifts:** everything you've given, by year, then occasion, then person, with what you spent and a total per year. Searchable by name or gift.
- **On someone's page:** "You've given Sam" with your last few gifts to them, and a See all link.
- Your gifts, plus your household's gifts to people outside it (labeled "from Mike"), matching shared budgets.
- Wishes, ideas, suggestions, group gift shares and gift cards all count. A group gift shows your share.

## How

When an occasion passes, the hourly Cron Trigger copies each purchase into `gift_history`: a snapshot of the title, link, photo, what you spent, and who it was for. It's a snapshot so it survives later edits and deletes. Removing a wish or idea snapshots first too, so nothing is lost in the gap before the next run.

## Data

Migration `0035_gift_history.sql`: `gift_history`, unique on (buyer, kind, ref, season). Kind is `item`, `idea` or `card`.

## Before the app (Nov 2026)

Years from your own spreadsheets import with `scripts/import-history.mjs` into `past_totals` (budget and spent per person per occasion) and `past_gifts` (migration `0057_past_gifts.sql`). The person can be someone who isn't in the app (kept as a name); `member_id` links them when they are, so they also show on that person's page. Same visibility as `gift_history`. Re-running an import replaces its `source`.

For someone with imported years, History has By year (each person with spent of budget, grouped Christmas then Birthdays) and By person (every year side by side), plus year chips and search.

## API

`GET history` `{ member? }`: your gifts, newest first, plus `totals` (imported budget and spent per person per occasion). With `member`, only gifts to them. Imported gifts have kind `past` and may have no `subjectId`.
