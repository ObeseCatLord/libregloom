import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';

const port = process.env.LIBREGLOOM_TEST_PORT ?? '4187';
// LIBREGLOOM_TEST_GPU=1 renders WebGL on the GPU (ANGLE over Vulkan) instead of in software; run it through the host's GPU wrapper.
const gpu = !!process.env.LIBREGLOOM_TEST_GPU;
const glArgs = gpu ? ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const url = `http://127.0.0.1:${port}`;

// LIBREGLOOM_OFFLINE=1 (the cluster runner, a pod with only a loopback interface): fail every non-loopback lookup at once, since the
// pages' web font links would otherwise hang their load event, and let WebRTC peers connect over loopback with plain host candidates.
const offline = process.env.LIBREGLOOM_OFFLINE
  ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns']
  : [];

export default defineConfig({
  testDir: './tests',
  // tests/engine is the headless suite (npm test).
  testIgnore: ['engine/**'],
  // Specs share nothing but the dev server: each test gets its own browser context, and the online relay is an in-test route. So files and tests run in parallel; LIBREGLOOM_WORKERS (or --workers) overrides the default.
  workers: Number(process.env.LIBREGLOOM_WORKERS) || Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2))),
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
    env: { VITE_TEST_LOWFX: (process.env.LIBREGLOOM_TEST_LOWFX ?? (gpu ? '0' : '1')) === '1' ? '1' : '', VITE_TRYSTERO_RELAY: process.env.LIBREGLOOM_PUBLIC_RELAYS ? '' : 'ws://127.0.0.1:4189' },
  },
});
