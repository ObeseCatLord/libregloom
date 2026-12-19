# What would get used?

December 18 inventory, before the crypt sprites. If you have the private report, start in **Pilot maps** for boards or **Families** for figures. Filter **Scenarios** by an enemy, then check its neighbours in the same encounter. A less common enemy that finishes a cast can be more useful than the next most frequent one.

## Figures

Two overlapping views. Digital gives placement counts on 120 maps (95 GH and 25 Jaws). Six already had environment studies, leaving 114 for planning. All conditional placements count, so those figures would never all be on the table at once.

Secretariat gives 385 scenario records across five campaigns, including those same two boxes. We merged sections by parent, folded some ID suffixes, included possible rule spawns and counted each monster ID once per scenario. Branches can be separate records. Text-only spawns and orphan sections can be missed.

| Campaign | Scenarios | Linked sections | Scenarios with tile references |
|---|---:|---:|---:|
| Gloomhaven | 95 | 2 | 94 |
| Jaws of the Lion | 25 | 2 | 25 |
| Gloomhaven 2E | 104 | 281 | 0 |
| Frosthaven | 141 | 350 | 38 |
| Forgotten Circles | 20 | 89 | 20 |

Each row below includes the previous rows. “Full” means every listed monster in a nonempty roster matches. It says nothing about heroes, scenery or whether the live loader has an alias. Family rows assume a distinct readable version of **every** listed variant.

| Available art | Digital placements / 2,052 | Full / 114 | Any / 385 | Full / 385 |
|---|---:|---:|---:|---:|
| Original 16 pack keys | 548 | 1 | 144 | 5 |
| Add seven families | 1,507 | 33 | 323 | 69 |
| Add ten more | 1,951 | 79 | 351 | 200 |
| Add northern enemies | 1,954 | 80 | 379 | 243 |

* First seven are cultists, demons, spirits, imps, hounds, serpents and slimes. The crypt already has cards for a cultist and three demons. A living spirit would broaden coverage. A demon would make a useful direct card vs model comparison.
* Next ten are drakes, Inox, stone constructs, artillery, feral bears, Vermlings, Harrowers, deep terror, lurkers and Savvas.
* Machines, Algox, corpse variants and Abael barely move the Digital count but add 43 full rosters across the series. Choose by campaign.

## Boards

We assigned one likely starting kit per Digital map by hand. The 114 remaining split into masonry 36, timber 21, rock 16, wilds 13, infernal 11, coast 8, waterworks 6 and ice 3. Mixed rooms need judgement. Generic obstacle IDs tell you the footprint, rarely the object.

The first four kits cover 86 candidates. **75** also fit a prop set with doors including narrow frames, loot, plates, water, thorns, traps, rubble and obstacles up to three hexes (straight, bent and clustered). Try a second layout before investing in bespoke trim. Pits, hot coals, effects, portals and special objectives still need attention.

Tile references alone cannot tell you the prop mix. The older generated maps looked almost empty because the importer supplied doors and chests. Never use those to infer the scenery budget of GH2E or Frosthaven.

## Rerun locally

With Node 24, npm ci, [Secretariat and Digital imports](../../README.md) at their default paths, run from the repo root. The [keys](../../tools/bsp-study/coverage-keys.json) contain names only. Copy that file and add normalized keys to estimate a new batch. The script expects the surveyed Digital map set and checks its kit assignments.

```sh
cache="$HOME/.cache/libregloom"
out=$(mktemp -d)
node_modules/.bin/tsx tools/bsp-study/inventory.mjs "$cache/src/ghs/data" "$cache/digital" tools/bsp-study/coverage-keys.json > "$out/index.html"
echo "$out/index.html"
```

Keep the HTML private. It includes scenario names, objectives and spoilers. The [generator](../../tools/bsp-study/inventory.mjs) defines the family matches and the six exclusions. This is a planning snapshot, so newer data or different keys can change the counts.
