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
