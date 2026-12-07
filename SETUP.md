# The Ornery Owlbear — setup guide

You need three things, in this order:

1. **GitHub** holds the code.
2. **Supabase** holds accounts, characters, campaigns and live combat.
3. **Netlify** hosts the site.

It takes about 20 minutes and every step is on a free plan.

You can also do step 3 first. Until Supabase is connected, the site runs in **offline mode**: characters stay on each phone, and combat uses a single-device tracker.

---

## 1. GitHub: put the code online

1. Create a free account at <https://github.com>, then click **New repository**.
2. Name it `ornery-owlbear` (or anything you like), choose **Private** (or Public), and click **Create repository**.
3. On the empty repo page, click **uploading an existing file**.
4. Drag in **everything inside** the project folder from the zip: `index.html`, `js/`, `css/`, `supabase/` and the rest. Don't drag the folder itself.
5. Click **Commit changes**.

To change things later, edit files on GitHub, or upload new versions. Netlify redeploys automatically.

---

## 2. Supabase: accounts and data

### 2a. Create the project
1. Sign up at <https://supabase.com>, then click **New project**.
2. Pick a name (for example `ornery-owlbear`), a database password (save it somewhere) and the region closest to your table.
3. Wait a minute while the project starts.

### 2b. Create the database
1. In the left menu, open **SQL Editor** and click **New query**.
2. Open `supabase/schema.sql` from this project, copy **all** of it, paste it into the editor and click **Run**.
   - You should see "Success. No rows returned".
   - It's safe to run again later, for example after an update.

This creates:

| Table | Holds |
|---|---|
| `profiles` | Each person: name, role (Player or DM), admin flag |
| `characters` | Up to 4 per person, the full sheet plus live HP and Inspiration |
| `campaigns` | Name, pitch and invite code |
| `campaign_members` | Who plays in which campaign (2–6 players) |
| `encounters`, `combatants` | Live initiative |
| `campaign_events` | Inspiration awards, damage and the table log |

Plus the security rules and the realtime feed.

### 2c. Get your keys
1. Click **Connect** at the top of the project (or go to **Project Settings → API Keys**).
2. Copy the **Project URL**. It looks like `https://abcdefghij.supabase.co`.
3. Copy the **publishable** key, which starts with `sb_publishable_`.
   - An older project shows an `anon` key instead. That works too.
   - This key is meant to be public, because the security rules protect the data.
   - **Never** use the `secret` / `service_role` key in the site.

### 2d. Auth settings
Go to **Authentication → URL Configuration**:
- **Site URL**: your Netlify address (from step 3), for example `https://ornery-owlbear.netlify.app`.
- **Redirect URLs**: add the same address. Add `http://localhost:8888` too if you'll test on your computer.

Then go to **Authentication → Sign In / Providers → Email**:
- **Confirm email**: Supabase's built-in email service only sends a few emails per hour. For a small group of friends, it's easiest to **turn this off**.
  - If you keep it on and expect many sign-ups at once, set up custom SMTP under **Authentication → Emails**.
- **Allow new users to sign up**: keep this on so players can create accounts.
  - Turn it off if you'd rather add people yourself, under **Authentication → Users → Add user / Invite**.

---

## 3. Netlify: host the site

1. Sign up at <https://netlify.com> using **Log in with GitHub**.
2. Click **Add new project → Import an existing project → GitHub**, then pick your repo.
3. Leave the build settings as they are. `netlify.toml` already sets them.
4. Before deploying, open **Environment variables** (on the same page, or later under **Site configuration**) and add:

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | your Project URL from 2c |
   | `SUPABASE_ANON_KEY` | your publishable (or anon) key from 2c |

5. Click **Deploy**. When it's done, copy your site address and put it in Supabase's **Site URL** (step 2d).

**No Netlify environment variables?** You can type the two values straight into `js/config.js` on GitHub instead. Either way works.

**Want a nicer address?** Use **Domain management → Options → Edit site name**, for example `ornery-owlbear.netlify.app`.

---

## 4. First sign-in: you become the DM

- **The first person to create an account becomes Admin + Dungeon Master automatically.** Make that you.
- Everyone after that starts as a **Player** and can build **up to 4 characters**.
- To make someone else a DM, go to **Home → ⚙ (your profile) → Manage people & roles**. Only admins see this.
- You can play too. A DM account has characters like everyone else, and you can join other people's campaigns.

### Running a campaign
1. **New campaign** → give it a name and a one-line pitch.
2. Add players: **Add player** (by the email they signed up with) or share the **6-letter invite code**. They tap **Join with code**.
3. Each player picks which of their characters to bring.
4. From the campaign screen you can:
   - see every character's HP, AC, initiative, passive Perception, spell DC and conditions;
   - tap a player to **view their full sheet** (read-only), deal damage or heal, or remove them;
   - **Give Inspiration**: pick one player or the whole party, add a reason, and their phone shows a full-screen golden celebration with sound and vibration;
   - **Run combat**:
     - The party is added for you, and players' phones get a "Roll for initiative" alert.
     - Add monsters (HP can be dice, like `2d6`), then **Start**.
     - Phones chime and buzz for "On deck" and "Your turn".

Campaigns hold 2–6 players, and combat needs at least 2. To change these limits, edit the numbers at the top of `supabase/schema.sql` and run it again.

---

### Rules Library (site Admin)
The Admin (the first account) gets **Rules Library** on the home screen. It holds all rules content in one place, each entry with its source, license and version history.

1. **Import the SRD 5.2** first (one button). Characters keep calculating exactly as before; the official rules just become version-tracked.
2. **Import → Choose JSON files** for anything else, in the format in `CONTENT-FORMAT.md` (`data/owlbear-content.example.json` is a working example). Before anything changes you see every entry marked:
   - **New**, **Update** (with a list of changes and how many characters use it), **Unchanged** or **Re-enable**;
   - **Possible duplicates**, **Missing dependencies** (for example a subclass whose class isn't in the library) and **Errors**, each with the exact field.
3. Untick anything you don't want, then **Import**.
4. **History** lists every import. **Roll back** disables what it added and returns updated entries to their previous version. Nothing is deleted.
5. **Library** lets you search and filter entries. Tap one to see its versions, compare versions, see which characters use it, enable or disable it, or export it.
6. **Checks** shows broken references and how much of the content the app calculates automatically.

Mechanics the app can't calculate are never dropped: they keep their full rules text and are marked **Track by hand** on character sheets.

Older content packs (`data/content.json`, `CONTENT_URLS`, or packs added on one phone) still load. They show "not version-tracked" under **Content library**, with a button to import them into the Rules Library.

### Table Library (your campaign's own content)
Open a campaign → **Table Library → Manage → New entry**.

- **Class, Subclass and Species** entries show up in the character builder for everyone in the campaign. Set the hit die, saves, armor and weapons, spellcasting (full, half, third or pact) and list each feature with the level it's gained at, its uses and dice. Ability Score Improvements and the subclass pick are added for you.
- For everything else, pick Feature / Spell / Weapon, give it a group (like "Battle Master") and, for subclass features, the level it unlocks at. **Save + next** keeps the group so you can enter a whole subclass in a row.

Players add entries from their sheet (**Features → + Custom → Choose from your DM's Table Library**), one at a time or a whole group at once. Write entries as short summaries in your own words.

**Editing and disabling.** Every save is a new version. Players see **Rules update available** on their sheet, with what changed, and choose when to accept it. **Disable** hides an entry from pickers; characters that already have it keep it.

**Rulesets.** New campaigns use the 2024 rules. On the campaign screen, **Rulesets** lets the DM also allow 2014 content and, with both on, mixing inside one character.

### Characters made before the Rules Library
The first time each player opens the updated app, their characters are checked once:
- The app works out the ruleset where it can (everything from the SRD means 2024).
- If it isn't sure, the character shows **Confirm this character's ruleset** instead of guessing.
- The app records which content versions each character uses and starts the **Progression history** (⋯ menu on the sheet).
- It confirms the character's numbers are identical before and after. If they aren't, the character is flagged for review.

**Updating the database:** when an update changes `supabase/schema.sql`, open Supabase → **SQL Editor**, paste the whole file again and click **Run**. It's safe to re-run and keeps all your data. (The first run after this update also moves your existing Table Library entries into the Rules Library. The old table is kept as a backup.)

---

## 5. Content from GitHub (older content packs)

The Rules Library (above) is the recommended way to add content. Content packs from GitHub still work, but they aren't version-tracked:

- `data/content.json` in the same GitHub repo (start from `data/content.example.json`) is picked up on every deploy.
- Or put the file's GitHub **Raw** URL in Netlify as `CONTENT_URLS` (comma-separate several).

To move a pack into the Rules Library, the Admin opens **Content library → Import into the Rules Library**.

---

## Good to know

- **Phones only alert while the app is open.**
  - Browsers can't buzz a locked phone, so the tracker keeps the screen awake during combat.
  - iPhones get sound but only light taps, not full vibration (a Safari limitation).
  - Each player can test alerts from their profile.
- **Characters sync across devices.** Sign in on a phone and a tablet and edits flow between them. HP and Inspiration changes from the DM land live.
- **Offline:** changes are saved on the phone and sync when it reconnects.
- **Backups:** Supabase backs up daily on paid plans. On the free plan, players can also use **Export .json** from a character's Notes tab.
- **Security:** players can't see other players' sheets, enemy HP, or other people's emails. Only the campaign's DM sees the full party. All of this is enforced by the database, not just the app.

## Testing without Supabase (optional, for tinkerers)

`tests/` runs the real database rules on your computer (Node 18+):

```
cd tests
npm install
npm test                         # database rules: roles, limits, privacy, inspiration, combat, rally
node test-library-db.mjs         # Rules Library database: imports, versions, rollback, usage, rulesets, history
node test-library-core.mjs       # file reading, validation, dependencies, automation flags, diffs
node test-engine.mjs             # 87 characters calculate identically to the previous version
node test-engine-mechanics.mjs   # magic items, new effects, rulesets, pinned versions
npm run mock                     # the whole app with a local stand-in for Supabase at http://localhost:9900
```
