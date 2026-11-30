import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.js',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    launchOptions: process.env.DDL_REVIEW_CHROMIUM ? {
      executablePath: process.env.DDL_REVIEW_CHROMIUM,
      args: ['--no-sandbox'],
    } : {},
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
  },
});
