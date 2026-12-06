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
