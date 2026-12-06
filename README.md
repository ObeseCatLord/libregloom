# Libregloom

Round 0 is a local WebGL tabletop with original content.

With Node 24, run `npm ci` once, then `npm run dev` and open the URL it prints.
Drag the board to orbit and scroll to zoom. Select a miniature by clicking its
hex or its name, then click an empty hex to move it. Reset restores the opening
positions and camera.

Run `npx playwright install chromium` once for browser verification, then
`npm run build` and `npm run verify`.

On NixOS, use its Chromium build by setting `CHROMIUM_PATH` to the path
returned by `command -v chromium` inside `nix shell nixpkgs#chromium`.

## Local multiplayer

Start Vite and choose **Host a local table**. Open seat 2 and seat 3 in
separate tabs in the same browser profile. Commit one card in each tab,
then use the host's target-choice button. Close seat 2 and open it again
from the host's link to resume the choice. After resolving it, use the
host's rewind button to restore the same draw.

BroadcastChannel exchanges connection descriptions within the browser
profile. Ordered WebRTC data channels carry commands and seat-specific
snapshots. Keep the host URL to resume its journal in that browser.
Clearing this origin's site data clears the journal. The host and guests
share an origin in this local setup, so browser storage is accessible
from developer tools in that profile.

The current transport needs all tabs on the same browser profile and
origin. A Trystero transport can implement the same link interface for
remote play. Remote signaling and cross-network connectivity still
need their own integration test.

## The Salt Vault

Choose **Play The Salt Vault** to host the original three-seat encounter,
then open both guest seats. Commit two distinct cards. The strike card sets
initiative, and the stride card sets your movement allowance. Your hero can
move and strike in either order. Strikes reach three hexes and draw a seeded
modifier. End the turn to discard the cards. Rest trades the oldest discarded
card for the rest of that pile and two health.

Overkill opens a table ruling. Assign the excess damage to the other guardian
or waive it. The host can rewind that ruling immediately, preserving the
attack and its draw. Defeat both guardians to secure the vault.

The hand shows each card's Strike and Stride halves. Click one half on each
of two different cards, then commit. Reusing a card for the other half clears
its previous assignment. Committed cards stay visible during the turn.

The original card catalog lives in `src/content/salt-vault.json`. The loader
validates schema version, unique IDs, and numeric fields before use. Keep the
existing order within this pack because saved turns currently use card indices.

## Online tables

Serve the same build at a trusted HTTPS address that all players can
reach. Choose **Host an online table** and send each player their own seat
invite. Keep the host tab open during play. The host can reopen its URL in
the same browser profile to restart the table with the existing journal
and host identity. Treat links as private seat credentials. The host URL
contains credentials for both guest seats.

Online mode uses Trystero's Nostr relays for discovery. Game commands and
seat-filtered snapshots go to the host or the named guest over WebRTC.
Guest invitations pin the host's Trystero identity. The local table uses
BroadcastChannel for discovery and works without any public relay.

The localhost preview is useful for testing. An invite copied there
still points at localhost. For a real game, create the table from the
HTTPS address your party will use. Networks that require a TURN relay
may fail to connect with the current configuration.

The standard browser suite uses a controlled relay for reproducibility.
To try the online check against public relays, run
`LIBREGLOOM_PUBLIC_RELAYS=1 npm run verify -- tests/online.spec.ts`.

The encounter marks legal destinations in mint and valid strike targets in
coral. Open **Game log** to follow moves, attacks, rulings and restores.
The host can restore the state after a logged action. Later actions stay
in the log as a rewound branch. Restoring an unresolved attack preserves
its draw. The log records that a player committed a plan without exposing
the other seats' card choices.

The Salt Vault also loads its original salt-seal prop as a glTF mesh with
an embedded PNG and a base-color material. The standalone board still
runs if the optional prop fails to load.

During your turn click a committed card half, then choose a destination or strike target. A movement preview
shows a legal shortest route, and a strike preview shows the target, its
health, and its distance from the active hero. Confirm to commit the action,
or press Escape to discard the preview. Previewing consumes neither a move
nor a modifier draw.

The authored content pack now includes the objective, axial room tiles,
starting positions, and readable rules for both card halves. The viewer
and encounter use the same validated room data. Each card's prose is
displayed as text. Numeric fields still define the prototype's supported
Strike and Stride actions.

## Asset audition and campaign archives

Open [Asset audition](./audition.html) from the table header. Environment,
hero and enemy selections can be mixed from the Kenney and KayKit samples.
The larger layouts are synthetic rendering and roster fixtures.

Use Download sample pack to inspect a `.lgcampaign` archive and Open a pack
to preview it. See [campaign format and scale targets](docs/campaign-packs.md).

## License and content

Libregloom's code is released into the public domain under the
[Unlicense](UNLICENSE). The bundled sample models are CC0 (see
`public/models/audition/CREDITS.md`). The repository contains no content
from Gloomhaven or Gloomhaven Digital. The optional importer reads a copy you
own from your own install into a private local cache. Never commit or
share that cache.
