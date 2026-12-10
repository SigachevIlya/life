import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 2,
  timeout: process.env.CI ? 60000 : 30000,
  expect: { timeout: 7000 },
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4175/LifeApp/', timezoneId: 'Europe/Moscow', locale: 'ru-RU', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'] } },
  ],
  webServer: [
    { command: 'node scripts/demo.mjs --port 4178', url: 'http://127.0.0.1:4178/__life_demo__/', reuseExistingServer: false },
    { command: 'node scripts/serve.mjs --dist --port 4175 --base LifeApp', url: 'http://127.0.0.1:4175/LifeApp/', reuseExistingServer: false },
    { command: 'node scripts/serve.mjs --dist --port 4176', url: 'http://127.0.0.1:4176/', reuseExistingServer: false },
  ],
});
