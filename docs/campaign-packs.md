# Campaign packs and scale targets

## Archive v1

A `.lgcampaign` is a ZIP containing `manifest.json`, one or more
`encounters/<id>.json` files and optional `models/<id>.glb` files. The manifest
has `format: "libregloom-campaign"`, `version: 1`, a title, an ordered
`encounters` array of paths, and a `models` array with label, path, and kind
(`figure`, `prop`, or `room`). The encounter files use the validated Salt Vault
schema with authored card IDs, prose, numeric effects, axial floor tiles and
five prototype starting positions.

Use **Download sample pack** in the audition to get a worked example.
Opening an archive stays in the browser and provides a selection of its
encounters, cards, and model swatches. Use GLB with embedded materials and
textures. The client caps archive size, expanded size, and entry count,
and resolves no external model URLs.

The current schema plays the built-in single-room game. Imported packs
are previews. A playable multi-room version needs room IDs, topology and
doors, party-size-specific spawns, objective transitions, and stable
card IDs in saves. Model IDs should remain independent of logic.
Bind sessions and replay journals to a gameplay manifest fingerprint
before allowing arbitrary playable packs.

## Read-only Digital measurements

Measured from installed Steam build 20286313. The counts are serialized
records, with overlapping tile records represented separately. Placed monsters
include records for conditional placements. These are workload estimates,
not a headcount of what a player can see at one time. P90 is nearest rank.

| Base campaign metric, across 95 files | Median | P90 | Max |
| --- | ---: | ---: | ---: |
| Rooms | 3 | 6 | 8 |
| Tile records | 146 | 204 | 250 |
| Placed monster records | 18 | 28 | 35 |
| Monster records in the fullest room | 7 | 12 | 17 |
| Distinct monster class IDs | 4 | 5 | 9 |
| Props | 21 | 34 | 55 |
| Objective records | 1 | 3 | 9 |
| Level events | 0 | 5 | 12 |

The 25 Jaws files have median 3 rooms, 114 tile records, and 11 monster records,
with P90 of 5, 147, and 20. They have more level events: median 3, P90 16,
and max 26. The base archive has 496 ability-card records and 17 class IDs
with level-one cards. These classes have 8–12 level-one entries, median 10.
The full archive's per-class counts have median 29, including one extra
non-roster ID with a single entry.

## Original fixtures and design targets

The audition offers synthetic loads of 3 rooms / 146 hexes / 18 enemies
and 6 rooms / 204 hexes / 28 enemies. All figures are visible simultaneously
to exercise rendering and the roster. Both load a ten-card hand and show
HP and initiative on the figure list. A future engine stress case should
replay branching commands with four players, 8 rooms, 250 tiles, 35
placed figures, 9 monster classes, and 12 queued events. Keep scenario
layout, encounter composition and names independently authored.

Agent GM modeled hand depletion and damage as separate clocks. A ten-card
hand can fund at most 25 two-card action rounds if every rest burns one
card and no other effect costs a card. In that original tomb encounter,
the recorded greedy policy won 24% with 9 cards and 57.8% with 10. That
sensitivity is a useful target for experiments, not a balance claim for
Libregloom. Start with paired seeds and vary hand size, walking distance,
and pressure from enemies independently. Record wins, exhaustion, rounds,
and unresolved rulings. Use player sessions to check whether the pacing feels
right.

Content breadth can grow from a three-scenario original arc to a branching
campaign with roughly 95 nodes. Exercise a 95-node graph and a roughly
500-card catalog using independent generated fixtures before committing to
authoring that much playable content.
