---
name: verify
description: Verify Libregloom's local table before a commit or review.
---

Run `npm run build` and `npm run verify`. Playwright starts and stops Vite and
drives real WebGL through Chromium. The browser test checks hex projection,
picking adjacent spaces, moving a miniature, camera controls, and reset.
Inspect the browser screenshot separately for legibility and composition.

The session test runs a host and two guests, reconnects during a target
choice, injects duplicate and stale commands, then restarts the host.

The encounter test plays through victory in three browser tabs, including
reconnect during an overflow ruling and a rewind that preserves the draw.

The online test uses three separate browser profiles with real WebRTC
channels and a controlled Nostr signaling relay. It verifies guest
reconnection, host identity after reload, and group turn advancement.

The encounter test also loads the glTF prop and restores an earlier action
from the shared log after victory. The restored choice keeps its draw and the
abandoned branch stays visible.

The zoo test parses every rules-zoo fixture and round-trips it through save,
checks the sandbox rule helpers (push into a trap, jump, line of sight, AoE,
initiative ties, shield, retaliate, elements, long rest), loads every fixture
in the browser, and checks that a GM edit survives reload, appears in the log
and rolls back. For legibility, screenshot a few fixtures
(`?fixture=zoo/conditions-gallery`, `zoo/aoe-wedge`, `zoo/dense-p90`) and
look at labels, previews and the card zones.
