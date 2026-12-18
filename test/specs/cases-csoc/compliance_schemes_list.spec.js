import { test, expect } from '../../fixtures.js'
import { CasesPage } from '../../page-objects/cases.page.js'
import { mockBackend, PAGE_SIZE } from './environment.js'

// AMCR-712: the compliance schemes view of the case list, Unassigned tab.
// Only reads data, so it runs on every environment.
//
// Later stories changed parts of the ticket; these tests follow the page as
// it is now:
//   - the checkboxes work (AMCR-709 Assign to me), so they're enabled
//   - Assigned to me and Completed show cases (AMCR-709/713, AMCR-715), so
//     scenario 5 checks the count matches the cases shown, not that it's 0
//   - the list is paged, 20 a page, so "one row for each case" is checked
//     across every page

const COLUMNS = [
  'Organisation name',
  'Organisation ID',
  'Date submitted',
  'Submission status'
]
const TABS = ['Unassigned', 'Assigned to me', 'Assigned to team', 'Completed']

// The local mock's compliance scheme cases in other nations (the mock signs
// in as the England regulator).
const OTHER_NATION_SCHEMES = [
  'Caledonia Producer Scheme', // Scotland
  'Cymru Circular Scheme' // Wales
]

test.describe('Cases: compliance schemes list (AMCR-712)', () => {
  let casesPage

  test.beforeEach(async ({ page }) => {
    casesPage = new CasesPage(page)
  })


  test.describe('Unassigned tab', () => {
    test('Scenario 2: shows a row for each unassigned compliance scheme case', async () => {
      await casesPage.openTab('compliance-schemes', 'unassigned')
      const count = await casesPage.tabCount(casesPage.unassignedTab)
      test.skip(count === 0, 'No unassigned compliance scheme cases here')

      await expect(casesPage.columnHeaders).toHaveText([
        'Select all',
        ...COLUMNS
      ])
      await expect(casesPage.selectAllCheckbox).toBeEnabled()
      await expect(casesPage.rowCheckboxes).toHaveCount(
        Math.min(count, PAGE_SIZE)
      )
      for (const checkbox of await casesPage.rowCheckboxes.all()) {
        await expect(checkbox).toBeEnabled()
      }

      const rows = await casesPage.allRows('compliance-schemes', 'unassigned')
      expect(rows).toHaveLength(count)
      expect(new Set(rows.map((row) => row.caseId)).size).toBe(count)
      for (const row of rows) {
        expect(row.organisationName, row.caseId).toMatch(/\S/)
        expect(row.organisationId, row.caseId).toMatch(/\S/)
        expect(row.dateSubmitted, row.caseId).toMatch(DATE_SUBMITTED)
        expect(row.submissionStatus, row.caseId).toMatch(/\S/)
        expect(row.statusIsTag, row.caseId).toBe(true)
      }

      // No direct producer case is on the compliance schemes list.
      const directProducerIds = new Set(
        (await casesPage.allRows('direct-producers', 'unassigned')).map(
          (row) => row.caseId
        )
      )
      expect(rows.filter((row) => directProducerIds.has(row.caseId))).toEqual(
        []
      )
    })

    test('Scenario 3: the tab and heading show the number of cases', async () => {
      await casesPage.openTab('compliance-schemes', 'unassigned')
      const count = await casesPage.tabCount(casesPage.unassignedTab)
      test.skip(count === 0, 'No unassigned compliance scheme cases here')

      await expect(casesPage.unassignedTab).toHaveText(`Unassigned (${count})`)
      // e.g. "4 unassigned submissions"
      const noun = count === 1 ? 'submission' : 'submissions'
      await expect(casesPage.tabSummary).toHaveText(
        new RegExp(`^\\s*${count}\\s+unassigned ${noun}\\s*$`)
      )
    })

    test('Scenario 4: says when there are no unassigned cases', async () => {
      await casesPage.openTab('compliance-schemes', 'unassigned')
      const count = await casesPage.tabCount(casesPage.unassignedTab)
      test.skip(
        count > 0,
        `Needs no unassigned compliance scheme cases; there are ${count}`
      )

      await expect(casesPage.unassignedTab).toHaveText('Unassigned (0)')
      await expect(
        casesPage.emptyTabMessage('No unassigned submissions')
      ).toBeVisible()
      await expect(casesPage.rows).toHaveCount(0)
    })

    test('Scenario 6: shows only cases for my nation', async () => {
      test.skip(
        !mockBackend,
        "The list doesn't show a case's nation, so this needs the mock's known Scotland and Wales cases"
      )

      const names = (
        await casesPage.allRows('compliance-schemes', 'unassigned')
      ).map((row) => row.organisationName)

      expect(names.length).toBeGreaterThan(0)
      for (const other of OTHER_NATION_SCHEMES) {
        expect(names).not.toContain(other)
      }
    })
  })

  // Scenario 5. When the ticket was written these tabs had no data; they
  // now list cases, so each count must match the cases shown.
  for (const [tab, name, empty] of [
    ['assigned-to-me', 'Assigned to me', 'There are no cases assigned to you.'],
    [
      'assigned-to-team',
      'Assigned to team',
      'There are no cases assigned to your team.'
    ],
    ['completed', 'Completed', 'No completed submissions']
  ]) {
    test(`Scenario 5: the ${name} tab count matches its cases`, async () => {
      await casesPage.openTab('compliance-schemes', tab)

      await expect(casesPage.selectedTab).toHaveText(
        new RegExp(`^${name} \\(\\d+\\)$`)
      )
      const count = await casesPage.tabCount(casesPage.selectedTab)
      if (count === 0) {
        await expect(casesPage.emptyTabMessage(empty)).toBeVisible()
        await expect(casesPage.rows).toHaveCount(0)
      } else {
        await expect(casesPage.rows).toHaveCount(Math.min(count, PAGE_SIZE))
      }
    })
  }
})
