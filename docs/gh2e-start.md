# Gloomhaven Second Edition: a new campaign and scenarios 1 and 2

What the Secretariat import gives a first campaign, what had to be authored, and how.

## Survey (fields only; no book content here)

Secretariat's scenario files carry, for scenarios 1 and 2: the title, `unlocks`, `rewards` (gold, experience, faction
reputation), the monster classes, and per room a list of monsters with a type or per-party-size placement
(`player2`, `player3`, `player4`). Sections carry the monsters and numbered treasures of the rooms a door reveals.

Missing from the data: hex geometry, door and section links, obstacles, traps, difficult terrain, start hexes, coin
tokens, chest positions, special rules and conclusion text. The importer therefore generated placeholder maps
(`layout: generated`). Classes, level-1 cards, perks and items are complete for the six starting classes. The
creator-pack monster stat and ability cards are blank templates, so monster stats could only be checked against
Secretariat's own tables, not against card images.

## Authored maps

Maps for scenarios 1 and 2 are transcribed from the scenario and section books into the existing book-map format
(`tools/import-book-maps.ts`: rooms in doubled-width hex coordinates, doors joining rooms by shared label, monsters
with `p2`/`p3`/`p4` placements, overlays, `treasure` numbers, `coin` tokens and a `goal` section). The sources live in
the private cache (`~/.cache/libregloom/book-maps/gh2e/<scenario>.json`), never in git:

    npx tsx tools/import-book-maps.ts --edition gh2e --results ~/.cache/libregloom/book-maps/gh2e
    npm run import-ghs -- --edition gh2e --no-fetch

The importer merges them in place of the generated maps (`scenario.layout: "book"`). Where the printed book and
Secretariat disagree, the map follows the book; `book-maps/gh2e/deviations.json` (private) lists those placements so
the placement test can account for them.

## New campaign

`camp.html?edition=gh2e&new` (or the "New campaign" box on the pitch page) makes an empty party kept with the camp
session. Scenario 1 is open, the six starting classes are offered, and each new character gets the rulebook's starting
gold. A won scenario opens the scenarios the import says it unlocks and applies its rewards.

The camp has a **Shop** (the button beside the camp's name, and on the Items heading of a character's modal). It sells
the available supply at the campaign's prosperity: items 001-016 at prosperity 1, then 8 more a level to level 5 and
5 more a level after (rulebook p. 52), plus anything a design, a treasure or a sale has put back. A character owns one
copy of an item and the box holds the printed number of copies, so a held copy is out of the supply; a sale pays half
the cost rounded down and puts the item back (p. 57). The seat only names the item: prices are the rules' own. A bought
item goes to the character's items and is equipped from the modal as before. The import carries no reputation
requirements, so the shop says to check the item card for one. Jaws of the Lion items are not sold (the rulebook does
not say a GH2E campaign uses them).

## Figures

The camp's party cards and turntable use the owner's private model pack (the same optional ZIP the table uses,
`standees.zip` in the private art folder) for the classes it has a model for: Bruiser, Cragheart, Silent Knife,
Spellweaver, Tinkerer, Wildfury and Hatchet. Mindthief, Demolitionist, Red Guard and Voidwarden have none yet and keep
the CC0 stand-in. A client without the pack keeps the stand-in for every class.

## Tests

`tests/engine/gh2e-start.test.ts` (skips without the private import) covers the authored layout, party-size placements
against Secretariat, doors and the win, the new campaign, and headless runs. `npm run sim -- --import DIR --scenario 1
--new-campaign gh2e --heroes 3 --autoplay` runs a table to a result with a simple player (`tools/lib/autoplay.ts`).
`tests/gh2e-start.spec.ts` drives the camp flow in a browser.
# Gloomhaven Second Edition: a new campaign and scenarios 1 and 2

What the Secretariat import gives a first campaign, what had to be authored, and how.

## Survey (fields only; no book content here)

Secretariat's scenario files carry, for scenarios 1 and 2: the title, `unlocks`, `rewards` (gold, experience, faction
reputation), the monster classes, and per room a list of monsters with a type or per-party-size placement
(`player2`, `player3`, `player4`). Sections carry the monsters and numbered treasures of the rooms a door reveals.

Missing from the data: hex geometry, door and section links, obstacles, traps, difficult terrain, start hexes, coin
tokens, chest positions, special rules and conclusion text. The importer therefore generated placeholder maps
(`layout: generated`). Classes, level-1 cards, perks and items are complete for the six starting classes. The
creator-pack monster stat and ability cards are blank templates, so monster stats could only be checked against
Secretariat's own tables, not against card images.

## Authored maps

Maps for scenarios 1 and 2 are transcribed from the scenario and section books into the existing book-map format
(`tools/import-book-maps.ts`: rooms in doubled-width hex coordinates, doors joining rooms by shared label, monsters
with `p2`/`p3`/`p4` placements, overlays, `treasure` numbers, `coin` tokens and a `goal` section). The sources live in
the private cache (`~/.cache/libregloom/book-maps/gh2e/<scenario>.json`), never in git:

    npx tsx tools/import-book-maps.ts --edition gh2e --results ~/.cache/libregloom/book-maps/gh2e
    npm run import-ghs -- --edition gh2e --no-fetch

The importer merges them in place of the generated maps (`scenario.layout: "book"`). Where the printed book and
Secretariat disagree, the map follows the book; `book-maps/gh2e/deviations.json` (private) lists those placements so
the placement test can account for them.

## New campaign

`camp.html?edition=gh2e&new` (or the "New campaign" box on the pitch page) makes an empty party kept with the camp
session. Scenario 1 is open, the six starting classes are offered, and each new character gets the rulebook's starting
The camp's shop and figures are described above.

## Tests

`tests/engine/gh2e-start.test.ts` (skips without the private import) covers the authored layout, party-size placements
against Secretariat, doors and the win, the new campaign, and headless runs. `npm run sim -- --import DIR --scenario 1
--new-campaign gh2e --heroes 3 --autoplay` runs a table to a result with a simple player (`tools/lib/autoplay.ts`).
`tests/gh2e-start.spec.ts` drives the camp flow in a browser.

## Bench states over the import

`src/bench/private.ts` lists five states (scenario 1 at two, three and four characters, scenario 2 at three, and a new
GH2E campaign in camp). They carry only an edition, a scenario number and class ids; the table is built from the import the
machine serves when the state opens, and without an import the page says "No private import" instead of crashing.
`flights/gh2e-flight.json` strings them together and asks the player to compare each board with the book. They are not in
the bundled list (`benchStates`), so the bench spec does not need the import; `tests/gh2e-start.spec.ts` covers them.

The first camera frame looks at the rooms already revealed instead of the whole board, so a scenario with several rooms
opens on its first room.
