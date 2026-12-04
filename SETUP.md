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

## 5. Classes, species and other content from GitHub

The app ships with the free SRD 5.2 content. To add your own:

- **Easiest:** create `data/content.json` in the same GitHub repo (start from `data/content.example.json`). Every deploy picks it up.
- **Separate repo:** create a repo just for content, for example `owlbear-content`.
  1. Add a `content.json`, open it on GitHub and click **Raw**.
  2. Copy that URL and put it in Netlify as `CONTENT_URLS`.
  3. For several files, separate the URLs with commas.
  4. Your table gets updates whenever you push. No redeploy needed, though players may need to refresh.

The format is in `CONTENT-FORMAT.md`. Entries with the same `id` replace the built-in ones.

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
npm test        # 78 checks: roles, limits, privacy, inspiration, combat
npm run mock    # the whole app with a local stand-in for Supabase at http://localhost:9900
```
