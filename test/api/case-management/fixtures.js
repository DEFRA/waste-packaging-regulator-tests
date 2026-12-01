import { test as base, expect } from '@playwright/test'
import { CaseManagementApi } from './client.js'

// dev/test share one live database. Read-only tests run everywhere; tests
// that create or change cases only run against a local service.
export const sharedEnvironment = !['local', 'github'].includes(
  process.env.ENVIRONMENT
)
export const CHANGES_SHARED_DATA =
  'Creates or changes cases in shared dev/test data — only runs against a local service'

export const test = base.extend({
  api: async ({ request }, use) => {
    await use(new CaseManagementApi(request))
  }
})

export { expect }
