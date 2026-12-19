import { defineConfig } from '@playwright/test';

const port = process.env.LIBREGLOOM_TEST_PORT ?? '4187';
const url = `http://127.0.0.1:${port}`;

// LIBREGLOOM_OFFLINE=1 (the cluster runner) fails every non-loopback lookup at once; the pages' web font links would otherwise hang their load event.
const offline = process.env.LIBREGLOOM_OFFLINE ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] : [];

export default defineConfig({
  testDir: './tests',
  // tests/engine is the headless suite (npm test).
  testIgnore: ['engine/**'],
  workers: 1,
  use: {
    viewport: { width: 1440, height: 900 },
    // Walks, reveals and camera moves happen at once, so the suite does not wait on animation. Specs about motion opt back in.
    reducedMotion: 'reduce',
    baseURL: url,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...offline] },
  },
  webServer: {
    command: `npm run dev -- --port ${Number(port)} --strictPort`,
    url,
    env: { VITE_TRYSTERO_RELAY: process.env.LIBREGLOOM_PUBLIC_RELAYS ? '' : 'ws://127.0.0.1:4189' },
  },
});
