import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'studio/test',
  timeout: 60_000,
  // Each test starts its own studio server on a free port, in a temporary folder.
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
  },
});
