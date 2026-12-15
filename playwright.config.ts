import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E config for HeaderVane
 * Uses pre-installed browsers at D:\github-tolls\.playwright
 * Tests run against local preview server (npm run preview)
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:8787',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium-mobile-dark',
      use: {
        ...devices['Pixel 5'],
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-mobile-light',
      use: {
        ...devices['Pixel 5'],
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-tablet-dark',
      use: {
        ...devices['iPad Pro'],
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-tablet-light',
      use: {
        ...devices['iPad Pro'],
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-desktop-dark',
      use: {
        ...devices['Desktop Chrome'],
        colorScheme: 'dark',
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'chromium-desktop-light',
      use: {
        ...devices['Desktop Chrome'],
        colorScheme: 'light',
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:8787',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
  expect: {
    toHaveScreenshot: { threshold: 0.2 },
  },
});