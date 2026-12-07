import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './browser-tests',
  testMatch: '**/*.spec.js',
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        channel:
          process.env.PLAYWRIGHT_CHANNEL ??
          (process.platform === 'win32' ? 'msedge' : undefined),
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'mobile',
      use: {
        channel:
          process.env.PLAYWRIGHT_CHANNEL ??
          (process.platform === 'win32' ? 'msedge' : undefined),
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'webkit-mobile',
      use: {
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
