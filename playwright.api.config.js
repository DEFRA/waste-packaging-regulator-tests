import dotenv from 'dotenv'
import { defineConfig } from '@playwright/test'

const env = process.env.ENVIRONMENT || 'dev'
dotenv.config({ path: `.env.${env}` })

// In the CDP test container (PROFILE=api) every outbound request has to go
// through the platform's egress proxy, which CDP passes in as HTTPS_PROXY /
// HTTP_PROXY. Playwright's request context ignores those variables, so they're
// passed on explicitly. Unset locally, so requests go direct.
const proxyServer = process.env.HTTPS_PROXY || process.env.HTTP_PROXY

// API tests call the backend services directly — no browser, no B2C sign-in —
// so they run from their own config instead of joining the browser project
// matrix in playwright.config.js. Each service is its own project, with its
// baseURL from .env.<ENVIRONMENT> (or the shell):
// Specs request relative paths such as 'cases'. new URL('cases', base) drops
// the last path segment unless base ends in '/', so a base like
// .../waste-obligations must keep its trailing slash.
const envValue = (name) => process.env[name]?.trim() || undefined

const withTrailingSlash = (url) => (url && !url.endsWith('/') ? `${url}/` : url)

const services = [
  {
    name: 'case-management',
    testDir: './test/api/case-management',
    baseURL: envValue('caseManagementBaseURL'),
    variable: 'caseManagementBaseURL'
  },
  {
    name: 'waste-obligations',
    testDir: './test/api/waste-obligations',
    baseURL: envValue('wasteObligationsBaseURL'),
    variable: 'wasteObligationsBaseURL'
  }
]

const projects = services
  .filter((service) => service.baseURL)
  .map(({ name, testDir, baseURL }) => ({
    name,
    testDir,
    use: { baseURL: withTrailingSlash(baseURL) }
  }))

if (projects.length === 0) {
  throw new Error(
    `No API URLs for ENVIRONMENT "${env}". Set ${services.map((s) => s.variable).join(' or ')} in .env.${env}.`
  )
}

export default defineConfig({
  testMatch: '**/*.spec.js',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report/api' }],
    ['allure-playwright', { resultsDir: 'allure-results' }]
  ],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { accept: 'application/json' },
    ...(proxyServer ? { proxy: { server: proxyServer } } : {})
  },
  projects
})
