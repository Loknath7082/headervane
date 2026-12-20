import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E config for HeaderVane
 * Uses pre-installed browsers at D:\github-tolls\.playwright
 * Tests run against local preview server (npm run preview)
 *
 * Viewport matrix (all 6 required viewports × dark/light):
 * 360×800, 390×844, 430×932, 768×1024, 1024×768, 1280×800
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
      name: 'chromium-360x800-dark',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 360, height: 800 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-360x800-light',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 360, height: 800 },
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-390x844-dark',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 390, height: 844 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-390x844-light',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-430x932-dark',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 430, height: 932 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-430x932-light',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 430, height: 932 },
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-768x1024-dark',
      use: {
        ...devices['iPad Pro'],
        viewport: { width: 768, height: 1024 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-768x1024-light',
      use: {
        ...devices['iPad Pro'],
        viewport: { width: 768, height: 1024 },
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-1024x768-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-1024x768-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        colorScheme: 'light',
      },
    },
    {
      name: 'chromium-1280x800-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'chromium-1280x800-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        colorScheme: 'light',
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
