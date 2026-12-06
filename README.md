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
