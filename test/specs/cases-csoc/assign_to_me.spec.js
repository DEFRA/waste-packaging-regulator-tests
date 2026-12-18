import { test, expect } from '../../fixtures.js'
import { CasesPage } from '../../page-objects/cases.page.js'
import {
  mockBackend,
  sharedEnvironment,
  allowSharedAssign,
  CHANGES_SHARED_DATA,
  PAGE_SIZE
} from './environment.js'

// AMCR-709: a regulator assigns open, unassigned CSoC cases to themselves from
// the Unassigned tab of /cases, and sees the cases assigned to them on the
// Assigned to me tab. Both producer types work the same way.
//
// Acceptance criteria covered (from the ticket, via FE PR #200):
//   1, 2, 8  assign one / several cases: success banner, stays on Unassigned
//   3        Select all selects only the current page's cases
//   4        submitting nothing: error summary, inline error, "Error:" title
//   7        Assigned to me tab: count, Unassign button, the cases are yours
// Not covered here:
//   5        partial failure (another user assigned the case first) needs two
//            users racing for one case; the API tests cover the
//            already_assigned result (test/api/case-management).
//   6        the assigned timeline entry: case management records it, and the
//            API tests check it; the case detail page doesn't show it yet.
//
// With MOCK_DATA (local / github), the frontend's mock case management
// doesn't keep assignments: the banner reports them, but counts and tabs
// don't change. So the tests check what the page reports, not that the case
// moved.

const producerTypes = [
  {
    type: 'direct-producers',
    label: 'Direct producers',
    unassignedSummary: /^\s*\d+\s+unassigned cases?\s*$/
  },
  {
    type: 'compliance-schemes',
    label: 'Compliance schemes',
    unassignedSummary: /^\s*\d+\s+unassigned submissions?\s*$/
  }
]

for (const { type, label, unassignedSummary } of producerTypes) {
  test.describe(`Cases: assign to me (${label})`, () => {
    test.describe('Unassigned tab', () => {
      let casesPage
      let unassignedCount

      test.beforeEach(async ({ page }) => {
        casesPage = new CasesPage(page)
        await casesPage.openTab(type, 'unassigned')
        unassignedCount = await casesPage.tabCount(casesPage.unassignedTab)
      })

      test('shows the unassigned cases with Assign to me', async () => {
        await expect(casesPage.pageHeading).toBeVisible()
        await expect(casesPage.tabSummary).toHaveText(unassignedSummary)
        await expect(casesPage.tabSummary).toContainText(
          String(unassignedCount)
        )
        test.skip(unassignedCount === 0, 'No unassigned cases')
        await expect(casesPage.assignToMeButton).toBeVisible()
        await expect(casesPage.rows).toHaveCount(
          Math.min(unassignedCount, PAGE_SIZE)
        )
      })

      // Scenario 4. Nothing is sent to case management, so this is safe on
      // shared environments.
      test('shows an error when no case is selected', async ({ page }) => {
        test.skip(unassignedCount === 0, 'No unassigned cases')

        await casesPage.submitWithNothingSelected()

        await expect(page).toHaveTitle(/^Error: /)
        await expect(casesPage.errorSummary).toContainText('There is a problem')
        await expect(casesPage.inlineError).toHaveText(
          'Error: Select a submission to assign'
        )
        await expect(casesPage.successBanner).toHaveCount(0)
        await expect(casesPage.tabCount(casesPage.unassignedTab)).resolves.toBe(
          unassignedCount
        )

        // The summary links to the first case's checkbox.
        await casesPage.errorSummary
          .getByRole('link', { name: 'Select a submission to assign' })
          .click()
        await expect(casesPage.rowCheckboxes.first()).toBeFocused()
      })

      // Scenario 3.
      test('Select all selects only the cases on this page', async () => {
        test.skip(
          unassignedCount <= PAGE_SIZE,
          `Needs more than ${PAGE_SIZE} unassigned cases for a second page; there are ${unassignedCount}`
        )

        await casesPage.selectAllCheckbox.check()
        await expect(casesPage.checkedRowCheckboxes).toHaveCount(PAGE_SIZE)

        await casesPage.nextPageLink.click()
        await expect(casesPage.rows).toHaveCount(
          Math.min(unassignedCount - PAGE_SIZE, PAGE_SIZE)
        )
        await expect(casesPage.selectAllCheckbox).not.toBeChecked()
        await expect(casesPage.checkedRowCheckboxes).toHaveCount(0)
      })

      // These assign real cases. Against shared dev/test data they run only
      // with ALLOW_SHARED_ASSIGN=true, and each one unassigns the cases it
      // assigned afterwards (Assigned to me > Unassign), leaving the cases as
      // they were apart from an assigned and an unassigned entry in each
      // case's history. One at a time: they all take the first cases on the
      // list, so running together they'd race for the same ones.
      test.describe('assigning', () => {
        test.skip(sharedEnvironment && !allowSharedAssign, CHANGES_SHARED_DATA)
        test.describe.configure({ mode: 'serial' })

        let assignedIds = []

        test.afterEach(async () => {
          // The mock keeps no assignments, so there's nothing to undo.
          if (mockBackend || assignedIds.length === 0) return
          const leftOver = await casesPage.unassignFromMe(type, assignedIds)
          assignedIds = []
          if (leftOver.length > 0) {
            // Not on Assigned to me: the assign didn't happen (the test
            // failed first) or someone else changed them since.
            test.info().annotations.push({
              type: 'cleanup',
              description: `Not found on Assigned to me, left as they are: ${leftOver.join(', ')}`
            })
          }
        })

        // Scenario 1.
        test('assigns one case to me', async ({ page }) => {
          test.skip(unassignedCount === 0, 'No unassigned cases')

          const selected = await casesPage.selectRows(1)
          // Recorded first, so the cases are unassigned even if the assertions
          // below fail.
          assignedIds = selected
          await casesPage.assignToMe()

          await expect(casesPage.successBanner).toContainText(
            '1 submission assigned to you'
          )
          await expect(casesPage.importantBanner).toHaveCount(0)
          // Stays on the same producer type's Unassigned tab.
          await expect(page).toHaveURL(
            new RegExp(`/cases\\?type=${type}&tab=unassigned`)
          )
          if (!mockBackend) {
            await expect(
              casesPage.tabCount(casesPage.unassignedTab)
            ).resolves.toBe(unassignedCount - 1)
          }
        })

        // Scenarios 2 and 8: several cases go in one request.
        test('assigns several cases to me', async () => {
          test.skip(unassignedCount < 3, 'Needs at least 3 unassigned cases')

          const selected = await casesPage.selectRows(3)
          // Recorded first, so the cases are unassigned even if the assertions
          // below fail.
          assignedIds = selected
          await casesPage.assignToMe()

          await expect(casesPage.successBanner).toContainText(
            '3 submissions assigned to you'
          )
          await expect(casesPage.importantBanner).toHaveCount(0)
        })

        // Scenario 3: Select all then Assign to me assigns the whole page.
        test('assigns every case on the page with Select all', async () => {
          test.skip(unassignedCount === 0, 'No unassigned cases')
          const onPage = Math.min(unassignedCount, PAGE_SIZE)

          await casesPage.selectAllCheckbox.check()
          const selected = await casesPage.checkedCaseIds()
          // Recorded first, so the cases are unassigned even if the assertions
          // below fail.
          assignedIds = selected
          await casesPage.assignToMe()

          await expect(casesPage.successBanner).toContainText(
            onPage === 1
              ? '1 submission assigned to you'
              : `${onPage} submissions assigned to you`
          )
        })

        // Scenario 3: the last page's Select all covers only its own cases.
        test('assigns the cases on a later page with Select all', async ({
          page
        }) => {
          test.skip(
            unassignedCount <= PAGE_SIZE,
            `Needs more than ${PAGE_SIZE} unassigned cases for a second page; there are ${unassignedCount}`
          )
          const onSecondPage = Math.min(unassignedCount - PAGE_SIZE, PAGE_SIZE)

          await casesPage.nextPageLink.click()
          await casesPage.selectAllCheckbox.check()
          const selected = await casesPage.checkedCaseIds()
          // Recorded first, so the cases are unassigned even if the assertions
          // below fail.
          assignedIds = selected
          await casesPage.assignToMe()

          await expect(casesPage.successBanner).toContainText(
            onSecondPage === 1
              ? '1 submission assigned to you'
              : `${onSecondPage} submissions assigned to you`
          )
          // Stays on page 2.
          await expect(page).toHaveURL(/[?&]page=2(&|$)/)
        })
      })
    })

    // Scenario 7.
    test.describe('Assigned to me tab', () => {
      let casesPage
      let assignedCount

      test.beforeEach(async ({ page }) => {
        casesPage = new CasesPage(page)
        await casesPage.openTab(type, 'assigned-to-me')
        assignedCount = await casesPage.tabCount(casesPage.assignedToMeTab)
      })

      test('shows the count of cases assigned to me', async () => {
        await expect(casesPage.tabSummary).toHaveText(
          assignedCount === 1
            ? '1 case assigned to you'
            : `${assignedCount} cases assigned to you`
        )
        test.skip(assignedCount === 0, 'No cases assigned to this user')
        await expect(casesPage.rows).toHaveCount(
          Math.min(assignedCount, PAGE_SIZE)
        )
        await expect(casesPage.unassignButton).toBeVisible()
        await expect(casesPage.assignToMeButton).toHaveCount(0)
      })

      test('a case on the tab is assigned to me', async ({ page }) => {
        test.skip(assignedCount === 0, 'No cases assigned to this user')

        await casesPage.rowLinks.first().click()

        await expect(page).toHaveURL(/\/cases\/CSoC\/[^/?]+\?/)
        // The list's signed-in user isn't shown by name, so locally (mock
        // auth signs in as James Walker) the name is checked; elsewhere,
        // that the case has an assignee.
        const assignee = casesPage.summaryRowValue('Assigned to')
        if (mockBackend) {
          await expect(assignee).toHaveText('James Walker')
        } else {
          await expect(assignee).toHaveText(/\S/)
          await expect(assignee).not.toHaveText(/^\s*Unassigned\s*$/)
        }
      })
    })
  })
}
