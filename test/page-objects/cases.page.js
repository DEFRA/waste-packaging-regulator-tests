import { Page } from './page.js'

// The case management case list: CSoC cases by producer type
// (?type=direct-producers|compliance-schemes) and tab
// (?tab=unassigned|assigned-to-me|assigned-to-team|completed), 20 a page.
// Opened at /certificates-of-compliance/cases: on dev/test the proxy only
// routes that prefix to this frontend (/cases there is a 404), and locally
// the frontend serves the list at both.
class CasesPage extends Page {
  get pageHeading() {
    return this.page.getByRole('heading', {
      name: 'View certificates and statements of compliance'
    })
  }

  // Tab links read e.g. "Unassigned (25)". Anchored so a row link containing
  // the same word can't match.
  tab(name) {
    return this.page.getByRole('link', {
      name: new RegExp(`^${name} \\(\\d+\\)$`)
    })
  }

  get unassignedTab() {
    return this.tab('Unassigned')
  }

  get assignedToMeTab() {
    return this.tab('Assigned to me')
  }

  // "25 unassigned cases", "1 case assigned to you", ...
  get tabSummary() {
    return this.page.locator('.govuk-tabs__panel p.govuk-body-l')
  }

  get assignToMeButton() {
    return this.page.getByRole('button', { name: 'Assign to me' })
  }

  get unassignButton() {
    return this.page.getByRole('button', { name: 'Unassign' })
  }

  get rows() {
    return this.page.locator('tbody.govuk-table__body tr')
  }

  get rowCheckboxes() {
    return this.page.locator('tbody.govuk-table__body input[name="caseIds"]')
  }

  get checkedRowCheckboxes() {
    return this.page.locator(
      'tbody.govuk-table__body input[name="caseIds"]:checked'
    )
  }

  get selectAllCheckbox() {
    return this.page.locator('#select-all')
  }

  get rowLinks() {
    return this.page.locator('tbody.govuk-table__body td:nth-child(2) a')
  }

  get nextPageLink() {
    return this.page.locator('.govuk-pagination__next a')
  }

  get errorSummary() {
    return this.page.locator('.govuk-error-summary')
  }

  get inlineError() {
    return this.page.locator('#case-selection-error')
  }

  get successBanner() {
    return this.page.locator('.govuk-notification-banner--success')
  }

  // Blue "Important" banner: cases that couldn't be assigned.
  get importantBanner() {
    return this.page.locator(
      '.govuk-notification-banner:not(.govuk-notification-banner--success)'
    )
  }

  async openTab(organisationType, tab, pageNumber) {
    const page = pageNumber ? `&page=${pageNumber}` : ''
    await super.open(
      `${process.env.dashboardBaseURL}/certificates-of-compliance/cases?type=${organisationType}&tab=${tab}${page}`
    )
  }

  // The number in a tab's link, e.g. 25 for "Unassigned (25)".
  async tabCount(tabLocator) {
    const text = await tabLocator.innerText()
    return Number(text.match(/\((\d+)\)/)[1])
  }

  // Ticks the first `count` rows on the page and returns their case ids.
  async selectRows(count) {
    for (let i = 0; i < count; i++) {
      await this.rowCheckboxes.nth(i).check()
    }
    return this.checkedCaseIds()
  }

  // The case ids of the ticked rows.
  async checkedCaseIds() {
    return this.checkedRowCheckboxes.evaluateAll((boxes) =>
      boxes.map((box) => box.value)
    )
  }

  // A case's checkbox on the current page, by case id.
  caseCheckbox(caseId) {
    return this.page.locator(
      `tbody.govuk-table__body input[name="caseIds"][value="${caseId}"]`
    )
  }

  // Ticks the given cases on the current page.
  async tickCases(caseIds) {
    for (const id of caseIds) {
      await this.caseCheckbox(id).check()
    }
  }

  // Unassigns the given cases from the signed-in user, from the Assigned to
  // me tab, page by page: test clean-up. Returns the ids it couldn't find
  // there.
  async unassignFromMe(organisationType, caseIds) {
    const remaining = new Set(caseIds)
    // Each pass unassigns the matching cases on one page; the list then
    // shifts, so the next pass starts again from page 1.
    for (let pass = 0; remaining.size > 0 && pass < 10; pass++) {
      const onPage = await this.findTabPageWith(
        organisationType,
        'assigned-to-me',
        remaining
      )
      if (onPage.length === 0) break
      await this.tickCases(onPage)
      onPage.forEach((id) => remaining.delete(id))
      await this.unassign()
    }
    return [...remaining]
  }

  // Opens the first page of a tab holding any of `ids` (a Set), and returns
  // the ones on it (none when no page has them).
  async findTabPageWith(organisationType, tab, ids) {
    for (let pageNumber = 1; pageNumber <= 50; pageNumber++) {
      await this.openTab(organisationType, tab, pageNumber)
      const onPage = await this.rowCheckboxes.evaluateAll((boxes) =>
        boxes.map((box) => box.value)
      )
      const matches = onPage.filter((id) => ids.has(id))
      if (matches.length > 0) return matches
      if ((await this.nextPageLink.count()) === 0) return []
    }
    return []
  }

  // Assigns the ticked cases in case management: changes data, so the
  // shared-env-safety-check requires a guard wherever a spec calls it.
  async assignToMe() {
    await this.assignToMeButton.click()
    await this.page.waitForLoadState()
  }

  // Unassigns the ticked cases in case management: changes data, so the
  // shared-env-safety-check requires a guard wherever a spec calls it.
  async unassign() {
    await this.unassignButton.click()
    await this.page.waitForLoadState()
  }

  // Presses Unassign with nothing ticked: like submitWithNothingSelected, the
  // frontend rejects it before calling case management, and this throws
  // rather than submit if any case is ticked. Listed in the safety check's
  // READ_ONLY_METHODS.
  async submitUnassignWithNothingSelected() {
    const ticked = await this.checkedRowCheckboxes.count()
    if (ticked > 0) {
      throw new Error(
        `submitUnassignWithNothingSelected: ${ticked} case(s) are ticked, which would unassign them`
      )
    }
    await this.unassignButton.click()
    await this.page.waitForLoadState()
  }

  // Presses Assign to me with nothing ticked. The frontend rejects that
  // before calling case management, so this is safe on dev/test: it throws
  // rather than submit if any case is ticked. Listed in the safety check's
  // READ_ONLY_METHODS.
  async submitWithNothingSelected() {
    const ticked = await this.checkedRowCheckboxes.count()
    if (ticked > 0) {
      throw new Error(
        `submitWithNothingSelected: ${ticked} case(s) are ticked, which would assign them`
      )
    }
    await this.assignToMeButton.click()
    await this.page.waitForLoadState()
  }
}

export { CasesPage }
