# The Ornery Owlbear

Tavern-style, mobile-first D&D 5e (2024 rules) character sheets for tables run by **The Ornery Owlbear**: accounts, campaigns, DM tools, Inspiration and live initiative on every phone.

(Inside the code the app is still called "Hearthsheet". Renaming it there would wipe characters players have already saved on their phones, so it stays.)

**Start here → [SETUP.md](SETUP.md)** walks through GitHub → Supabase → Netlify in about 20 minutes.

## What it does
- **Accounts**
  - Players and DMs sign in. The first account becomes Admin + DM.
  - Everyone starts as a Player with up to **4 characters**.
  - Admins can promote other people to DM.
- **Character builder & sheet**
  - Species, class, background, ability scores, feats, spells, weapon masteries and equipment.
  - Attacks, spell slots, resources, rests, dice rolls, and level-ups with every choice tracked.
  - Characters sync across devices.
- **Campaigns** (2–6 players)
  - The DM names the campaign and adds players by email or a 6-letter invite code.
  - Each player brings one character.
- **DM view**
  - Every character's HP, AC, initiative, Perception, spell DC and conditions, live.
  - Read-only access to any player's full sheet.
  - Damage or heal anyone, and the change lands on their phone instantly.
- **Inspiration**
  - The DM awards tokens to one player or the whole party, with a reason.
  - The player's phone gets a full-screen celebration (golden coin, particles, chime, vibration). They claim it and spend it later.
  - The DM sees when it's spent.
- **Live combat**
  - The party is added automatically, and players get a "Roll for initiative" alert.
  - Monster HP can be dice like `2d6`.
  - Phones chime and buzz for **On deck** and **Your turn**.
  - Players can end their own turn.
  - Enemy HP stays hidden from players.
- **Works offline / without an account**: until Supabase is connected (or if a player chooses), characters stay on the device and initiative runs on one device.

## Project layout
| Path | What |
|---|---|
| `index.html`, `css/`, `js/` | The app (no build step) |
| `img/`, `icons/` | The Ornery Owlbear sign and the home-screen icons made from it |
| `fonts/` | Almendra, Cinzel and Alegreya Sans, self-hosted so they work offline (SIL Open Font License) |
| `js/config.js` | Your Supabase URL + publishable key (or set them as Netlify env vars) |
| `supabase/schema.sql` | Database: tables, security rules, functions, realtime. Run once in Supabase. |
| `data/owlbear-content.example.json` | Example file to import into the Rules Library |
| `data/content.example.json` | Older content-pack template (still loads, not version-tracked) |
| `CONTENT-FORMAT.md` | How content files are written |
| `schema/content.schema.json` | JSON Schema for content files (for editors and validators) |
| `tests/` | Runs the database rules in a real Postgres, plus a local Supabase stand-in (`npm run mock`) |
| `scripts/build-config.mjs` | Netlify build step that writes `js/config.js` from env vars |

### JavaScript modules
| File | Role |
|---|---|
| `engine.js` | Rules: stats, proficiencies, HP, AC, spell slots, attacks, choices, magic items, rulesets |
| `library-core.js` | Rules Library logic shared with the tests: reading files, validation, dependencies, automation checks, diffs |
| `library.js` | Rules Library screens and data: import, history, rollback, versions, updates, rulesets, progression history |
| `app.js` | Builder and sheet UI |
| `cloud.js` | Supabase auth, sync and realtime |
| `campaign.js` | Accounts, campaigns, DM tools, Inspiration |
| `initiative.js` / `initiative-core.js` | Live combat |
| `fx.js` | Drum sounds (all synthesized), haptics, particles and full-screen moments |
| `vendor/supabase.js` | supabase-js 2.119.2 (MIT) |

## Licences
This work includes material from the System Reference Document 5.2 by Wizards of the Coast LLC, available at https://dnd.wizards.com/resources/systems-reference-document, licensed under CC-BY-4.0. Hearthsheet is not affiliated with Wizards of the Coast or D&D Beyond. supabase-js is MIT-licensed. The fonts are under the SIL Open Font License (`fonts/OFL-LICENSE.txt`). The Ornery Owlbear name and logo belong to their owner.
