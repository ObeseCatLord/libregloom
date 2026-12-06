import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  use: {
    viewport: { width: 1440, height: 900 },
    baseURL: 'http://127.0.0.1:4187',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: { command: 'npm run dev -- --port 4187 --strictPort', url: 'http://127.0.0.1:4187' },
});
