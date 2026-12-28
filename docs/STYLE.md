# Hints style guide

How Hints looks, and which part to use for what. The colors, type and sizes come from the shared brand library (`public/brand/tokens.css`, a copy; don't edit it here). This page is what Hints does with them. `node scripts/check-style.mjs` (part of `npm run check`) fails when a stylesheet leaves the type or corner scale.

## The idea

A white page with big pictures. The pictures are the color, so everything around them stays quiet.

1. **One action color.** Wine (or the color picked in Settings) means "you can do something here": buttons, the line under a tab, the Add button. Nothing else is wine.
2. **Gold means special.** Top picks, dates coming up, how gifts are going, and a ring around someone with new wishes.
3. **Green means you're getting it.** Only that.
4. **No boxes around pictures.** A wish is a picture with words under it, straight on the page.
5. **Plain words.** Say what a button does ("Add a wish", "I'll get this"). One word for one thing.

## Color

| Use | Token | Light | Dark |
| --- | --- | --- | --- |
| Page | `--bg` | white | near black |
| Card, box to type in, round button | `--card` | light tint | one step up |
| Inside a card | `--panel` | a bit deeper | two steps up |
| On top of a tint: price tag, picked choice | `--raised` | white | lighter than the card |
| Hairlines | `--line` | | |
| Words / quieter words | `--ink` / `--muted` | | |
| Action | `--brand` with `--brand-ink` on it | wine | light pink |
| Quiet action | `--soft` with `--soft-ink` on it | | |
| Special | `--gold-soft` with `--ink` or `--gold-ink` | | |
| Yours to give | `--ok`, `--ok-soft` | | |
| Behind pictures | `--t0` to `--t3` | four pale tints, picked by the wish's id | |

In light mode the action color follows the season: wine in winter, raspberry in spring, rose in summer, cranberry in fall (`data-season`, set in `public/boot.js`). A color picked in Settings wins. Never write a color in a component; use a token, so dark mode and Black & white keep working.

## Type

Inter Tight (`--display`) for titles, tabs and big numbers. Figtree (`--sans`) for everything else. Sizes only from the scale:

| Token | Use |
| --- | --- |
| `--fs-3xl` | Page title |
| `--fs-2xl`, `--fs-xl` | Title of a pop-up, big numbers |
| `--fs-lg` | Section title, page tabs |
| `--fs-base` | Names, buttons, reading text |
| `--fs-md` | Supporting text, small buttons |
| `--fs-sm` | The quiet line under a picture |
| `--fs-xs` | Bottom bar labels, counts |

Sentence case everywhere, no capitals for style.

## Shape and space

- Corners: `--r-xl` pictures and pop-ups, `--r-lg` cards, `--r-md` buttons and boxes to type in, `--r-sm` small things inside those, `--r-pill` chips and the bottom bar.
- Shadows: none on the page. Only what floats over it (bottom bar, pop-ups, messages) has `--lift`.
- Anything you tap is at least `--tap` (44px) tall. Filter chips are 40px.

## Parts

| Part | Class | When |
| --- | --- | --- |
| Page header | `setHero(heroTitle(small line, title))` | Every page. A cover photo goes behind it only on someone's page. |
| Page tabs | `.ptabs` | Switching between parts of a page: My list, someone's list, Gifts. |
| Picked choice | `.seg` | Choosing one of a few inside a form or Settings. |
| Picture card | `.gcard` with `.gimg` and `.gbody` | Every wish or idea shown as a picture: Circles, My list, someone's list, ideas. Price bottom left, star top right, who's getting it across the bottom. |
| Simple list | `.clist` | The same wishes as plain rows. |
| Section title | `.label` (`.c-lbl` on Circles) | Every section, one style. |
| Main button | `.btn.primary`, `.add` | One per card or pop-up. |
| Quiet button | `.btn.soft` | The same action repeated on many cards, like "I'll get this". |
| Other button | `.btn`, `.btn.quiet` | Second choices. |
| Add another | `.add.soft` (dashed) | At the end of a list. |
| Round button | `.iconbtn`, `.hero-gear` | Icons. Always with an `aria-label`. |
| Card | `.card`, `.set-card`, `.hcard` | Settings and facts, never around a wish. |
| Gold strip | `.c-next`, `.c-count`, `.b-sum` | The next date, how gifts are going. |
| Faces | `.c-faces` | People, one tap from their list. |
| Add card | `.acard` | What a link or photo turns into: picture, name, price, sizes and colors as chips. Boxes to type in stay behind Edit and More details. |
| Pop-up | `openSheet()` | Adding, editing, details. The main button is at the bottom. |

## Adding something new

1. Look for it in the table first. If a part is close, use it as it is.
2. Look at it on a phone and a computer, in light, dark and Black & white.
3. Store photos come on white: in light mode the tint shows through (`mix-blend-mode: multiply`), in dark mode they keep their white square. Your own photos are never tinted.
4. If you do need a new part, add it to this page in the same change.
