# Hearthsheet content format

All rules content is data. The app ships with the SRD 5.2 (2024 rules) and merges your content on top of it.

- **For the whole table:** put a file at `data/content.json` and redeploy. Every player gets it.
- **From another GitHub repo:** put the file's *Raw* URL in Netlify's `CONTENT_URLS` env var (comma-separate several), or in `contentUrls` in `js/config.js`. Files load in order, and later ones win on matching ids.
- **For one device:** use **Content library → Add a content pack** in the app.
- An entry with the same `id` as a built-in one **replaces** it. Add `"_remove": true` to an entry to delete a built-in one.
- `"replaceSrd": true` drops all built-in species/classes/backgrounds/feats/spells. You can also replace only some: `"replaceSrd": ["classes", "species"]`. Weapons and armor stay either way.

See `data/content.example.json` for a working example of every type below.

Abilities are `str dex con int wis cha`. Skills are kebab-case: `animal-handling`, `sleight-of-hand`, and so on.

---

## Features: the building block

Species, classes, subclasses and option sets all use the same feature shape:

```json
{ "level": 3, "name": "Frenzy", "desc": "Text shown on the sheet.",
  "act": "bonus",            // optional: action | bonus | reaction | other → shows on the Actions tab
  "res": "rage",             // optional: id of a resource this uses (shows uses left, adds a "Use" button)
  "effects": [ ... ],        // optional: automatic math (see below)
  "choices": [ ... ] }       // optional: things the player must pick (see below)
```

`level` is the **class level** for class/subclass features and the **character level** for species features.

### Effects (automatic math)

| Effect | Meaning |
|---|---|
| `{"skills": ["insight"]}` | skill proficiency |
| `{"expertise": ["stealth"]}` | expertise |
| `{"saves": ["wis"]}` | saving-throw proficiency |
| `{"armor": ["heavy","shield"]}`, `{"weapons": ["martial"]}`, `{"tools": ["Smith's Tools"]}` | proficiencies |
| `{"abilities": {"str": 2}, "cap": 20}` | ability increase (with a maximum) |
| `{"speed": 10, "noHeavy": true}` | speed bonus (optionally not in heavy armor) |
| `{"darkvision": 60}` | darkvision range |
| `{"resist": ["fire"]}` | damage resistance |
| `{"hpPerLevel": 1}` / `{"hpPerLevel": 1, "cls": "sorcerer", "flat": 2}` | extra HP per character level, or per class level plus a flat amount |
| `{"unarmored": {"abilities": ["dex","con"], "shield": true}}` | Unarmored Defense formula |
| `{"initProf": true}` | add PB to initiative |
| `{"acArmored": 1}` | +AC while wearing armor |
| `{"rangedAtk": 2}` | +attack with ranged weapons |
| `{"critRange": 19}` | crit on 19–20 |
| `{"jack": true}` | half PB on non-proficient checks |
| `{"saveBonus": "cha"}` | add an ability mod to all saves |
| `{"skillBonus": {"arcana": "wis"}}` | add an ability mod to a skill |
| `{"cantrips": 1, "cls": "cleric"}` | one extra cantrip known for a class |
| `{"extraLists": ["wizard"]}` | the class can also prepare from these spell lists |
| `{"spells": [{"id": "misty-step", "minLevel": 5}]}` | always-prepared or granted spells (gated by level) |
| `{"martialArts": true}` / `{"pactBlade": true}` | monk / pact-weapon attack rules |

### Choices (the player picks; shows up as "choices waiting")

| `type` | Fields | Result |
|---|---|---|
| `skill` | `n`, optional `from: [...]` | skill proficiencies |
| `expertise` | `n`, optional `from` | expertise in proficient skills |
| `ability` | `n`, `from`, `amount`, optional `cap` | +X to chosen abilities |
| `asi` | — | +2 / +1+1 picker |
| `feat` | `category`: origin / general / fighting / epic (or your own) | pick a feat, whose own choices then appear |
| `option` | `n`, plus `options: [...]` or `optionSet: "name"` | pick from a list; each option can carry `desc`, `act`, `effects`, `choices`, `minLevel` |
| `spell` | `n`, `level`, `list` | pick specific spells (Magic Initiate, Mystic Arcanum) |

`n` can be a class column: `"n": "col:invocations"`.

Every choice needs an `id` that is unique inside its feature.

---

## Species
```json
{ "id": "aasimar", "name": "Aasimar", "size": "Medium", "speed": 30, "blurb": "…",
  "resources": [ { "id": "healing-hands", "name": "Healing Hands", "uses": "prof", "recharge": "long" } ],
  "features": [ … ] }
```

## Backgrounds
```json
{ "id": "guide", "name": "Guide", "abilities": ["dex","con","wis"], "feat": "magic-initiate-druid",
  "skills": ["stealth","survival"], "tool": "Cartographer's Tools", "equipment": "…" }
```

## Feats
```json
{ "id": "tough", "name": "Tough", "category": "origin", "repeatable": false,
  "prereq": { "level": 4, "abilities": { "str": 13 }, "text": "Str 13+" },
  "desc": "…", "effects": [ … ], "choices": [ … ] }
```

## Classes (full level guide)
```json
{ "id": "fighter", "name": "Fighter", "hitDie": 10, "primary": ["str"], "saves": ["str","con"],
  "armor": ["light","medium","heavy","shield"], "weapons": ["simple","martial"], "tools": [],
  "skills": { "n": 2, "from": ["athletics","perception"] },
  "multiclass": { "armor": ["light","medium","shield"], "weapons": ["martial"], "skills": 0 },
  "masteries": [3,3,3,4,4,4,4,4,4,5,5,5,5,5,5,6,6,6,6,6],
  "subclassLevel": 3,
  "caster": null,
  "resources": [ { "id": "actionsurge", "name": "Action Surge", "uses": [0,1,1,…], "recharge": "short" } ],
  "columns": [ { "id": "sneak", "name": "Sneak Attack", "values": ["1d6","1d6","2d6",…] } ],
  "features": [ … every feature, levels 1–20 … ],
  "subclasses": [ { "id": "champion", "name": "Champion", "blurb": "…", "features": [ … ], "resources": [ … ] } ] }
```

- 20-value arrays are indexed by class level (index 0 = level 1). Use `0` for "not yet".
- `uses` can also be `"level"`, `"prof"`, an ability (`"cha"` = that mod, min 1) or `"5*level"`. Add `"from": 2` to start at a level, `"shortFrom": 5` to switch to Short Rest recharge, and `"pool": true` for a point pool.
- **Mark the subclass level** with a feature `{"level": 3, "name": "Fighter Subclass", "subclass": true}`.
- **ASI levels:** a feature with `"choices": [{"id":"feat","type":"feat","category":"general"}]`.
- Generic "Subclass Feature" rows can be marked `"placeholder": true`. They hide once a subclass is picked.
- **Add subclasses without redefining the class:** put them in a top-level `"subclasses": [{ "class": "fighter", … }]` array.

### Spellcasting
```json
"caster": { "ability": "int", "progression": "full", "list": "wizard",
            "cantrips": [3,3,3,4,…], "prepared": [4,5,6,7,…], "spellbook": true }
```
`progression` is `full`, `half`, `third` or `pact`. Pact casters also need `pactSlots: [20]` and `pactLevel: [20]`. Spell slots, including multiclass slots, are worked out automatically.

## Spells
```json
{ "id": "ice-knife", "name": "Ice Knife", "level": 1, "school": "Conjuration",
  "time": "action", "range": "60 ft", "comp": "S, M", "dur": "Instantaneous",
  "conc": false, "ritual": false, "classes": ["druid","sorcerer","wizard"],
  "atk": "ranged", "save": "dex", "dmg": "1d10", "dmgType": "piercing", "heal": null,
  "scale": null, "desc": "…", "higher": "…" }
```
`time` is `action`, `bonus` or `reaction`, or free text like `"1 minute"`. Set `"scale": "cantrip"` to have damage dice grow at character levels 5, 11 and 17. A missing spell referenced by a feature shows up on the sheet as **Missing**, so you can tell what to add.

## Weapons / armor / gear
```json
{ "id": "rapier", "name": "Rapier", "kind": "weapon", "cat": "martial-melee", "dmg": "1d8", "type": "piercing",
  "props": ["finesse"], "mastery": "vex" }
{ "id": "mithral-plate", "name": "Mithral Plate", "kind": "armor", "cat": "heavy", "ac": 18, "dexMax": 0 }
```
These go in the `weapons`, `armor` and `gear` arrays.
