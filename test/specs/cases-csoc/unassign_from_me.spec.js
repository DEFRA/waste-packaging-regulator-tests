import { test, expect } from '../../fixtures.js'
import { CasesPage } from '../../page-objects/cases.page.js'
import { caseworkerHeaders } from '../../api/case-management/client.js'
import {
  mockBackend,
  sharedEnvironment,
  allowSharedAssign,
  CHANGES_SHARED_DATA
} from './environment.js'

// AMCR-713: a regulator unassigns one or more cases assigned to them, from
// the Assigned to me tab of the case list, for direct producers and
// compliance schemes. The cases go back to the Unassigned tab.
//
// Acceptance criteria:
//   1  unassign one case: stays on Assigned to me, "1 submission unassigned",
//      the case leaves the list and appears on Unassigned, counts update
//   2  unassign 3 cases: "3 submissions unassigned", all 3 leave the list
//   3  nothing selected: error summary and message, nothing unassigned
//   4  the history entry: the case page doesn't show the case history yet,
//      so it's read from the case management API (GET /cases/{id}) when
//      caseManagementBaseURL is set, with the keys it needs on dev/test
//      (CDP_API_KEY, AUTH_SHARED_SECRET__MANAGEMENT_FE). Case management
//      records the date and time, the user and the previous assignee, but
//      not the user's role or regulator, so those aren't checked.
//
// Against a real case management, each unassign test first assigns cases to
// the signed-in user (Unassigned > Assign to me), so it never touches cases
// that were already assigned to them. With MOCK_DATA, assignments aren't
// kept, so the tests use the mock's cases already assigned to the user.

const producerTypes = [
  { type: 'direct-producers', label: 'Direct producers' },
  { type: 'compliance-schemes', label: 'Compliance schemes' }
]

const unassignedBanner = (count) =>
  count === 1 ? '1 submission unassigned' : `${count} submissions unassigned`

for (const { type, label } of producerTypes) {
  test.describe(`Cases: unassign from me (${label})`, () => {
    let casesPage

    test.beforeEach(async ({ page }) => {
      casesPage = new CasesPage(page)
    })

    // Scenario 3. Nothing is sent to case management, so this is safe on
    // shared environments.
    test('shows an error when no case is selected', async ({ page }) => {
      await casesPage.openTab(type, 'assigned-to-me')
      const assignedBefore = await casesPage.tabCount(casesPage.assignedToMeTab)

      await casesPage.submitUnassignWithNothingSelected()

      await expect(page).toHaveTitle(/^Error: /)
      await expect(page).toHaveURL(/[?&]tab=assigned-to-me(&|$)/)
      await expect(casesPage.errorSummary).toContainText('There is a problem')
      await expect(
        casesPage.errorSummary.getByRole('link', {
          name: 'Select a submission to unassign'
        })
      ).toBeVisible()
      await expect(casesPage.inlineError).toHaveText(
        'Error: Select a submission to unassign'
      )
      // The message sits above the Unassign button.
      const messageIsAboveButton = await casesPage.inlineError.evaluate(
        (message, button) =>
          Boolean(
            message.compareDocumentPosition(button) & 4 // Node.DOCUMENT_POSITION_FOLLOWING
          ),
        await casesPage.unassignButton.elementHandle()
      )
      expect(messageIsAboveButton).toBe(true)
      await expect(casesPage.successBanner).toHaveCount(0)
      await expect(casesPage.tabCount(casesPage.assignedToMeTab)).resolves.toBe(
        assignedBefore
      )
    })

    test.describe('unassigning', () => {
      test.skip(sharedEnvironment && !allowSharedAssign, CHANGES_SHARED_DATA)
      // One at a time: they take the first cases on the list, so running
      // together they'd race for the same ones.
      test.describe.configure({ mode: 'serial' })

      // Cases a test assigned for itself and hasn't unassigned yet.
      let toCleanUp = []

      test.afterEach(async () => {
        if (mockBackend || toCleanUp.length === 0) return
        const leftOver = await casesPage.unassignFromMe(type, toCleanUp)
        toCleanUp = []
        if (leftOver.length > 0) {
          test.info().annotations.push({
            type: 'cleanup',
            description: `Not found on Assigned to me, left as they are: ${leftOver.join(', ')}`
          })
        }
      })

      // Returns `count` case ids assigned to the signed-in user, and opens
      // the Assigned to me page holding them.
      async function casesAssignedToMe(count) {
        if (mockBackend) {
          await casesPage.openTab(type, 'assigned-to-me')
          const available = await casesPage.rowCheckboxes.count()
          test.skip(available < count, `Needs ${count} cases assigned to me`)
          return casesPage.rowCheckboxes
            .evaluateAll((boxes) => boxes.map((box) => box.value))
            .then((ids) => ids.slice(0, count))
        }

        await casesPage.openTab(type, 'unassigned')
        const unassigned = await casesPage.tabCount(casesPage.unassignedTab)
        test.skip(
          unassigned < count,
          `Needs ${count} unassigned cases to assign first; there are ${unassigned}`
        )
        const ids = await casesPage.selectRows(count)
        toCleanUp = ids
        await casesPage.assignToMe()
        await expect(casesPage.successBanner).toContainText(
          count === 1
            ? '1 submission assigned to you'
            : `${count} submissions assigned to you`
        )

        const onPage = await casesPage.findTabPageWith(
          type,
          'assigned-to-me',
          new Set(ids)
        )
        expect(onPage.sort()).toEqual([...ids].sort())
        return ids
      }

      // Scenario 1.
      test('unassigns one case', async ({ page }) => {
        const ids = await casesAssignedToMe(1)
        const assignedBefore = await casesPage.tabCount(
          casesPage.assignedToMeTab
        )
        const unassignedBefore = await casesPage.tabCount(
          casesPage.unassignedTab
        )

        await casesPage.tickCases(ids)
        await casesPage.unassign()

        await expect(page).toHaveURL(/[?&]tab=assigned-to-me(&|$)/)
        await expect(casesPage.successBanner).toContainText(unassignedBanner(1))
        if (mockBackend) return

        toCleanUp = []
        await expect(casesPage.caseCheckbox(ids[0])).toHaveCount(0)
        await expect(
          casesPage.tabCount(casesPage.assignedToMeTab)
        ).resolves.toBe(assignedBefore - 1)
        await expect(casesPage.tabCount(casesPage.unassignedTab)).resolves.toBe(
          unassignedBefore + 1
        )

        // Back on the Unassigned tab.
        const found = await casesPage.findTabPageWith(
          type,
          'unassigned',
          new Set(ids)
        )
        expect(found).toEqual(ids)
      })

      // Scenario 4.
      test('records the unassignment in the case history', async ({
        playwright
      }) => {
        test.skip(
          mockBackend,
          "The mock frontend's cases aren't in case management"
        )
        const apiURL = process.env.caseManagementBaseURL?.trim()
        test.skip(
          !apiURL,
          'caseManagementBaseURL is not set for this ENVIRONMENT, so the case history cannot be read'
        )

        const [caseId] = await casesAssignedToMe(1)
        await casesPage.tickCases([caseId])
        const unassignedAt = Date.now()
        await casesPage.unassign()
        await expect(casesPage.successBanner).toContainText(unassignedBanner(1))
        toCleanUp = []

        const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY
        const api = await playwright.request.newContext({
          baseURL: apiURL.endsWith('/') ? apiURL : `${apiURL}/`,
          ...(proxy ? { proxy: { server: proxy } } : {})
        })
        const response = await api.get(`cases/${encodeURIComponent(caseId)}`, {
          headers: caseworkerHeaders()
        })
        expect(response.status()).toBe(200)
        const body = await response.json()
        await api.dispose()

        // Newest first: the unassignment, then the assignment before it.
        const [unassigned, assigned] = body.timeline
        expect(unassigned).toMatchObject({
          action: 'unassigned',
          performedById: expect.any(String),
          performedByName: expect.stringMatching(/\S/),
          details: {
            previousAssigneeId: unassigned.performedById,
            previousAssigneeName: unassigned.performedByName
          }
        })
        expect(assigned.action).toBe('assigned')
        // Recorded at the time of the unassign (allowing for clock drift).
        expect(
          Math.abs(Date.parse(unassigned.performedAt) - unassignedAt)
        ).toBeLessThan(5 * 60_000)
      })

      // Scenario 2.
      test('unassigns three cases', async ({ page }) => {
        const ids = await casesAssignedToMe(3)
        const assignedBefore = await casesPage.tabCount(
          casesPage.assignedToMeTab
        )

        await casesPage.tickCases(ids)
        await casesPage.unassign()

        await expect(page).toHaveURL(/[?&]tab=assigned-to-me(&|$)/)
        await expect(casesPage.successBanner).toContainText(unassignedBanner(3))
        if (mockBackend) return

        toCleanUp = []
        for (const id of ids) {
          await expect(casesPage.caseCheckbox(id)).toHaveCount(0)
        }
        await expect(
          casesPage.tabCount(casesPage.assignedToMeTab)
        ).resolves.toBe(assignedBefore - 3)
      })
    })
  })
}
