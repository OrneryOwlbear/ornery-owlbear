# Owlbear content format

All rules content is data. The **Rules Library** stores it: the built-in SRD 5.2, official or third-party material you're licensed to use, your homebrew, and the entries DMs make by hand in a campaign's Table Library. Every entry is versioned, and characters keep the version they use until their player accepts an update.

**How content gets in**

- **Rules Library → Import** (site Admin): choose one or more JSON files, check the preview, then import. This is the main way.
- **Table Library** (a campaign's DM): make classes, subclasses, species, features, spells and weapons with the forms. No JSON needed.
- **Older content packs** (`data/content.json`, `CONTENT_URLS`, or "Add a content pack" on one phone) still load, but they aren't version-tracked. The Admin can import them with **Content library → Import into the Rules Library**.

Working example: `data/owlbear-content.example.json`. Machine-readable schema: `schema/content.schema.json`.

Abilities are `str dex con int wis cha`. Skills are kebab-case: `animal-handling`, `sleight-of-hand` and so on. Ids are lowercase letters, numbers and dashes.

---

## The file

```json
{
  "format": "owlbear-content",
  "formatVersion": 1,
  "rules": "2024",
  "source": {
    "key": "ember-crown-homebrew",
    "name": "Ember Crown Homebrew",
    "kind": "homebrew",
    "publisher": "Alice",
    "license": "Private table use",
    "attribution": "Written for the Ember Crown campaign.",
    "url": "https://example.com",
    "version": "1.3"
  },
  "content": {
    "classes": [], "subclasses": [], "classFeatures": [], "species": [], "backgrounds": [],
    "feats": [], "spells": [], "weapons": [], "armor": [], "gear": [], "magicItems": [],
    "optionSets": { "maneuvers": [] }
  }
}
```

| Field | Meaning |
|---|---|
| `rules` | `"2024"` or `"2014"`: the ruleset of every entry in the file. One entry can override it with its own `"rules"`. |
| `source.kind` | `srd` (official SRD), `official` (other official material you're licensed to use), `third-party`, `homebrew` or `hand-made`. |
| `source.key` | Stable id for the source. Re-importing with the same key updates the same source. |
| `publisher`, `license`, `attribution`, `url`, `version` | Shown on every entry from this source. SRD content must carry `CC-BY-4.0` and its attribution; third-party content needs its publisher and license. |

Only import material you have the right to use.

## Ids, versions and updates

- An entry is identified by its **type + ruleset + id** (plus its parent class for subclasses, and its set for options).
- Importing an entry that already exists:
  - **Identical** → "Unchanged", nothing happens.
  - **Different** → becomes the next version. Characters using it stay on their version and see **Rules update available**, with a list of what changed and its effect on their numbers, before they accept.
- Every import is recorded in **History**. Rolling one back disables the entries it created and returns updated entries to their previous version. Nothing is deleted, and no character loses the version it uses.
- Entries are never deleted, only **disabled**. A disabled entry disappears from character creation and level-up, but characters that already use it keep working.
- "Possible duplicate" means another entry has the same name but a different id. To update an entry, use the same id.

## Rulesets

- Every entry belongs to 2014 or 2024. Campaigns use 2024 by default. The DM can allow 2014, both, and (with both on) mixing inside one character.
- Players only see content that fits their character's ruleset.
- `"compatible": ["2014"]` on a 2024 entry (or the reverse) lets it be picked by characters on the other ruleset too.
- 2014 and 2024 entries can share an id (two different `fighter` classes, say). References inside a file resolve to the same ruleset first.
- Ruleset differences the app applies: 2024 backgrounds give ability increases and an origin feat; 2014 characters don't get background increases. Exhaustion uses the 2024 −2 per level rule, or for 2014 characters the six-step table, which the player tracks by hand.

---

## Features: the building block

Species, classes, subclasses, feats, options and magic items all use the same feature shape:

```json
{ "level": 3, "name": "Frenzy", "desc": "Text shown on the sheet.",
  "act": "bonus",
  "res": "rage",
  "effects": [ … ],
  "choices": [ … ],
  "manual": "You can't be charmed while raging." }
```

| Field | Meaning |
|---|---|
| `level` | Class level for class and subclass features; character level for species features. |
| `act` | `action`, `bonus`, `reaction` or `other`. Puts the feature on the Actions tab. |
| `res` | Id of a resource this spends (shows uses left and a "Use" button). |
| `roll` | Dice to roll from the feature, such as `"1d8+mod"` or `"2d10+4d6"`. |
| `effects` | Automatic math (see below). |
| `choices` | Things the player picks (see below). |
| `manual` | Text or a list of texts naming mechanics that must be tracked by hand. |
| `automation` | `"full"` tells the importer the text is fully covered by the effects, so it doesn't guess from the wording. |

### What happens with mechanics the app can't automate

Nothing is silently ignored:

- The importer checks every field and effect, and the wording of the rules text (dice, advantage, resistance, limited uses, bonuses, speed, proficiencies).
- Anything not covered by structured fields gets a label:
  - **Partly automated** or **Track by hand** in the import preview, the library and the level-up preview.
  - **By hand** on the character's Features tab.
  - A line in the sheet's **Track by hand** list, with its full rules text and a note of what to do yourself.
- Unknown fields are kept and flagged the same way.

### Effects (automatic math)

| Effect | Meaning |
|---|---|
| `{"skills": ["insight"]}`, `{"expertise": ["stealth"]}`, `{"saves": ["wis"]}` | proficiencies / expertise |
| `{"armor": ["heavy","shield"]}`, `{"weapons": ["martial"]}`, `{"tools": ["Smith's Tools"]}` | training |
| `{"abilities": {"str": 2}, "cap": 20}` | ability increase (with a maximum) |
| `{"setAbility": {"str": 19}}` | sets a score to at least this (Gauntlets of Ogre Power) |
| `{"speed": 10, "noHeavy": true}` | walking speed bonus (optionally not in heavy armor) |
| `{"speeds": {"fly": 30, "swim": "walk"}}` | other speeds; `"walk"` = equal to walking speed |
| `{"darkvision": 60}`, `{"senses": {"blindsight": 10, "tremorsense": 30}}` | senses |
| `{"resist": ["fire"]}`, `{"immune": ["poison"]}`, `{"vulnerable": ["cold"]}` | damage resistance / immunity / vulnerability |
| `{"conditionImmune": ["charmed"]}` | condition immunity |
| `{"ac": 1}`, `{"acArmored": 1}` | +AC always / while wearing armor |
| `{"unarmored": {"abilities": ["dex","con"], "shield": true}}` | Unarmored Defense formula |
| `{"saveAll": 1}`, `{"saveBonus": "cha"}` | +N to every save / add an ability modifier to every save |
| `{"attack": {"melee": 1, "ranged": 1, "spell": 1, "all": 1}}` | attack roll bonuses |
| `{"damage": {"melee": 2, "ranged": 2, "all": 1}}` | weapon damage bonuses |
| `{"rangedAtk": 2}` | +attack with ranged weapons (Archery) |
| `{"spellAttack": 1}`, `{"spellDc": 1}` | spell attack / save DC bonus |
| `{"initiative": 2}`, `{"initProf": true}` | initiative bonus / add proficiency bonus |
| `{"hpMax": 5}`, `{"hpPerLevel": 1}`, `{"hpPerLevel": 1, "cls": "sorcerer", "flat": 2}` | hit point maximum |
| `{"passive": {"perception": 5}}` | passive Perception / Investigation / Insight bonus |
| `{"critRange": 19}`, `{"jack": true}` | crit on 19–20 / half PB on non-proficient checks |
| `{"skillBonus": {"arcana": "wis"}}` | add an ability modifier to a skill |
| `{"cantrips": 1, "cls": "cleric"}`, `{"extraLists": ["wizard"]}` | extra cantrip / extra spell list |
| `{"spells": [{"id": "misty-step", "minLevel": 5}]}` | always-prepared or granted spells |
| `{"languages": ["Draconic"]}` | languages |
| `{"martialArts": true}`, `{"pactBlade": true}`, `{"breath": {…}}` | Monk / pact weapon / breath weapon rules |
| `{"note": "Advantage on saves against being frightened."}` | a reminder shown on the sheet (not automated) |

### Choices (the player picks; shows up as "choices waiting")

| `type` | Fields | Result |
|---|---|---|
| `skill` | `n`, optional `from: [...]` | skill proficiencies |
| `expertise` | `n`, optional `from` | expertise in proficient skills |
| `ability` | `n`, `from`, `amount`, optional `cap` | +X to chosen abilities |
| `asi` | — | +2 / +1+1 picker |
| `asiOrFeat` | `category` (default `general`) | 2014-style: +2 ability points **or** a feat |
| `feat` | `category`: origin / general / fighting / epic (or your own) | pick a feat, whose own choices then appear |
| `option` | `n`, plus `options: [...]` or `optionSet: "name"` | pick from a list (maneuvers, invocations, fighting styles…) |
| `spell` | `n`, `level`, `list` | pick specific spells |

- `n` can be a class column: `"n": "col:invocations"`.
- Every choice needs an `id` that is unique inside its feature.
- Every selection is stored permanently in the character's progression history, level by level.

---

## Classes (levels 1–20)

```json
{ "id": "blood-hunter", "name": "Blood Hunter", "hitDie": 10, "primary": ["str", "dex"], "primaryAny": true,
  "saves": ["str", "wis"], "armor": ["light", "medium", "shield"], "weapons": ["simple", "martial"], "tools": [],
  "skills": { "n": 3, "from": ["athletics", "insight", "survival"] },
  "multiclass": { "armor": ["light", "medium", "shield"], "weapons": ["martial"], "skills": 0 },
  "masteries": [2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2],
  "subclassLevel": 3,
  "caster": null,
  "resources": [ { "id": "rite", "name": "Crimson Rite", "uses": "prof", "recharge": "short" } ],
  "columns": [ { "id": "hemocraft", "name": "Hemocraft Die", "values": ["1d4", "1d4", "1d4", "1d4", "1d6", …] } ],
  "features": [ … every feature, levels 1–20 … ],
  "subclasses": [ { "id": "ghostslayer", "name": "Order of the Ghostslayer", "features": [ … ] } ] }
```

- 20-value arrays are indexed by class level (index 0 = level 1). Use `0` for "not yet".
- Resources:
  - `uses` can be a number, 20 values, `"level"`, `"prof"`, an ability (`"cha"` = that modifier, minimum 1) or `"5*level"`.
  - Add `"from": 2` to start at a level, `"shortFrom": 5` to switch to Short Rest recharge, and `"pool": true` for a point pool.
  - `recharge` is `short`, `long`, `dawn`, `turn` or `none`.
- **Subclass level:** mark it with a feature `{"level": 3, "name": "Blood Hunter Subclass", "subclass": true}`.
- **Ability Score Improvements:** a feature with `"choices": [{"id": "feat", "type": "feat", "category": "general"}]` (2024), or `{"id": "asi", "type": "asiOrFeat"}` (2014).
- `"placeholder": true` marks generic "Subclass Feature" rows. They hide once a subclass is picked.

### Spellcasting
```json
"caster": { "ability": "int", "progression": "third", "list": "wizard",
            "cantrips": [0,0,2,2,…], "prepared": [0,0,3,4,…], "spellbook": false }
```
`progression` is `full`, `half`, `third` or `pact`. Pact casters also need `pactSlots` and `pactLevel` (20 values each). Spell slots, including multiclass slots, are worked out automatically.

## Subclasses

Inside the class (above) or on their own, pointing at the class with `class`:

```json
"subclasses": [ { "id": "ash-knight", "name": "Ash Knight", "class": "fighter", "blurb": "…",
                  "features": [ { "level": 3, "name": "Cinder Guard", "desc": "…", "effects": [ { "acArmored": 1 } ] } ],
                  "resources": [ … ] } ]
```

## Class features (add to an existing class or subclass)

```json
"classFeatures": [ { "class": "fighter", "level": 7, "name": "Tactical Shift", "desc": "…" },
                   { "class": "fighter", "subclass": "champion", "level": 10, "name": "…", "desc": "…" } ]
```

## Species
```json
{ "id": "tabaxi", "name": "Tabaxi", "size": "Medium", "speed": 30, "blurb": "…",
  "resources": [ … ], "features": [ { "level": 1, "name": "Feline Agility", "desc": "…" } ] }
```
2014 species usually include their ability increases: `{"effects": [{"abilities": {"dex": 2, "cha": 1}}]}` on a level 1 feature.

## Backgrounds
```json
{ "id": "guide", "name": "Guide", "abilities": ["dex","con","wis"], "feat": "magic-initiate-druid",
  "skills": ["stealth","survival"], "tool": "Cartographer's Tools", "equipment": "…" }
```
Starting equipment is text; players add the items to their inventory. 2014 backgrounds leave out `abilities` and `feat`.

## Feats
```json
{ "id": "ember-touched", "name": "Ember Touched", "category": "general", "repeatable": false,
  "prereq": { "level": 4, "abilities": { "cha": 13 }, "any": false, "feat": "fire-adept", "class": ["sorcerer", "warlock"],
              "spellcasting": true, "proficiency": ["medium"], "species": ["dragonborn"], "text": "Level 4+, Cha 13+" },
  "desc": "…", "effects": [ … ], "choices": [ … ], "resources": [ … ] }
```
Every `prereq` field is checked when the player picks. `"any": true` means any one of the listed abilities is enough. `text` is what the player sees.

## Option sets (maneuvers, invocations, fighting styles…)
```json
"optionSets": { "maneuvers": [ { "id": "riposte", "name": "Riposte", "desc": "…", "act": "reaction", "res": "superiority" } ] }
```
A choice with `"optionSet": "maneuvers"` offers them. Options can carry `minLevel` (class level), `prereq` (same fields as feats; an option the character doesn't qualify for is shown but can't be picked), `effects` and their own `choices`.

## Spells
```json
{ "id": "ice-knife", "name": "Ice Knife", "level": 1, "school": "Conjuration",
  "time": "action", "range": "60 ft", "comp": "S, M", "dur": "Instantaneous",
  "conc": false, "ritual": false, "classes": ["druid","sorcerer","wizard"],
  "atk": "ranged", "save": "dex", "dmg": "1d10", "dmgType": "piercing", "heal": null,
  "scale": null, "desc": "…", "higher": "…" }
```
- `time` is `action`, `bonus` or `reaction`, or free text like `"1 minute"`.
- `"scale": "cantrip"` grows damage dice at character levels 5, 11 and 17.
- A spell's attack, save, damage and healing roll from the sheet. The rest of its text (areas, conditions, ongoing effects) is shown for the player to apply.

## Weapons, armor and gear
```json
{ "id": "rapier", "name": "Rapier", "kind": "weapon", "cat": "martial-melee", "dmg": "1d8", "type": "piercing",
  "props": ["finesse"], "mastery": "vex" }
{ "id": "mithral-plate", "name": "Mithral Plate", "kind": "armor", "cat": "heavy", "ac": 18, "dexMax": 0 }
```

## Magic items
```json
{ "id": "flame-tongue-longsword", "name": "Flame Tongue Longsword", "base": "longsword", "rarity": "rare", "attune": true,
  "bonus": 0, "effects": [ { "resist": ["fire"] } ],
  "charges": { "max": 3, "recharge": "dawn", "regain": "1d3" },
  "features": [ { "name": "Ignite", "act": "bonus", "res": "charges", "desc": "…" } ],
  "spells": ["burning-hands"] }
```
- `base` copies a weapon or armor (damage, AC, properties).
- `bonus` is the +X to attack and damage (weapons) or AC (armor).
- `effects` apply only while the item is equipped, and attuned if it needs attunement.
- `charges` become a tracked resource.
- `features` with `"res": "charges"` spend them.
- Casting the item's `spells` is tracked by hand.

---

## What the importer checks

- **Structure:** required fields, ids, 20-value arrays, dice, ability and skill names, resource references. Each error names the exact path, such as `Subclass "Ash Knight" › features[1].level: must be 1–20`. Entries with errors can't be imported; the rest can.
- **Duplicates:** the same id twice in one file is an error. The same name under a different id, in the file or the library, is a warning.
- **Dependencies:** parent classes and subclasses, feats named by backgrounds and prerequisites, granted spells, option sets, magic item base items. If one is missing, the entry is blocked until it's added (in the same file or the library).
- **Automation:** what will be calculated and what must be tracked by hand.

The importer reads this format and older Owlbear content packs only. Files in other apps' formats are refused.
