import { Page } from './page.js'

// A detail page sits under the list, e.g. /certificates-of-compliance/{orgId}
// or /certificates-of-compliance/{orgId}/{documentType}/{id}. A bare
// /\/certificates-of-compliance/ also matches the list URL, so waiting on it
// returned immediately while the detail page was still loading.
const DETAIL_URL = /\/certificates-of-compliance\/[^/?#]+/

class CertificatesPage extends Page {
  get pageHeading() {
    return this.page.getByRole('heading', {
      name: 'View certificates and statements of compliance'
    })
  }

  get searchInput() {
    return this.page.getByLabel('Search by organisation name or ID')
  }

  get searchButton() {
    return this.page.getByRole('button', { name: 'Search' })
  }

  get directProducersTab() {
    return this.page.getByRole('link', { name: 'Direct producers' })
  }

  get complianceSchemesTab() {
    return this.page.getByRole('link', { name: 'Compliance schemes' })
  }

  // Anchored to the whole accessible name ("Pending (6)") rather than a bare
  // substring match — mock organisation names like "Wales Direct Producer 4
  // Pending Ltd" also contain the word "Pending", and an unanchored /Pending/i
  // matches those row links too, turning the tab locator into a multi-element
  // strict-mode violation.
  get pendingTab() {
    return this.page.getByRole('link', { name: /^Pending \(\d+\)$/i })
  }

  get acceptedTab() {
    return this.page.getByRole('link', { name: /^Accepted \(\d+\)$/i })
  }

  get notSubmittedTab() {
    return this.page.getByRole('link', { name: /^Not submitted \(\d+\)$/i })
  }

  get firstTableRowLink() {
    return this.page.locator(
      'tbody.govuk-table__body tr:first-child :is(td, th):first-child a'
    )
  }

  tableRowWithTag(tagText) {
    return this.page
      .locator('tbody.govuk-table__body tr')
      .filter({
        has: this.page.locator('.govuk-tag', { hasText: tagText })
      })
      .first()
  }

  tableRowLinkWithTag(tagText) {
    return this.tableRowWithTag(tagText).locator(':is(td, th):first-child a')
  }

  tableRowLinkWithRecyclingTag(tagText) {
    return this.page
      .locator('tbody.govuk-table__body tr')
      .filter({
        has: this.page.locator('td:nth-child(3) .govuk-tag', {
          hasText: new RegExp(`^${tagText}$`)
        })
      })
      .first()
      .locator(':is(td, th):first-child a')
  }

  tableRowLinkWithRegulation43Tag(tagText) {
    return this.page
      .locator('tbody.govuk-table__body tr')
      .filter({
        // Exact match: a bare 'Compliant' also matched 'Not compliant'.
        has: this.page.locator('td:nth-child(4) .govuk-tag', {
          hasText: new RegExp(`^${tagText}$`)
        })
      })
      .first()
      .locator(':is(td, th):first-child a')
  }

  get searchResults() {
    return this.page.locator('#search-results')
  }

  get searchResultsSummary() {
    return this.searchResults.locator('p').first()
  }

  get searchResultsTable() {
    return this.searchResults.locator('table')
  }

  get searchResultsColumnHeadings() {
    return this.searchResultsTable.locator('thead th')
  }

  get clearSearchLink() {
    return this.searchResults.getByRole('link', { name: 'Clear search' })
  }

  get errorSummary() {
    return this.page.locator('.govuk-error-summary')
  }

  get searchResultRows() {
    return this.searchResultsTable.locator('tbody tr')
  }

  // Cells are addressed as :is(td, th) by position rather than by td index,
  // so this reads the same whether or not the environment has the change that
  // makes the organisation name cell a row header.
  async getSearchResultRows() {
    const count = await this.searchResultRows.count()
    const rows = []

    for (let i = 0; i < count; i++) {
      const cells = this.searchResultRows.nth(i).locator(':is(td, th)')
      const link = cells.nth(0).locator('a')

      rows.push({
        organisationName: (await link.innerText()).trim(),
        href: await link.getAttribute('href'),
        organisationReferenceNumber: (await cells.nth(1).innerText()).trim(),
        submissionStatus: (
          await cells.nth(2).locator('.govuk-tag').innerText()
        ).trim()
      })
    }

    return rows
  }

  // A producer holding more than one submission cannot be conjured from real
  // data, so this searches a bounded list of candidate names and returns the
  // rows of the first organisation that comes back with more than one, or null.
  async findProducerWithMultipleSubmissions(names) {
    for (const name of names) {
      await this.search(name)
      // getSearchResultRows() reads immediately, so without these waits it
      // read the previous page's rows and the next search was typed while the
      // page was still navigating. Wait for this term's results page first;
      // the name came from a real row, so at least one result must come back.
      await this.page.waitForURL(
        (url) => url.searchParams.get('search') === name
      )
      await this.searchResultRows.first().waitFor()

      const rowsByOrganisation = new Map()

      for (const row of await this.getSearchResultRows()) {
        const key = row.organisationReferenceNumber
        rowsByOrganisation.set(key, [
          ...(rowsByOrganisation.get(key) ?? []),
          row
        ])
      }

      for (const rows of rowsByOrganisation.values()) {
        if (rows.length > 1) {
          return rows
        }
      }
    }

    return null
  }

  get listTabTableRows() {
    return this.page.locator('.govuk-tabs tbody.govuk-table__body tr')
  }

  async search(term) {
    await this.searchInput.fill(term)
    await this.searchButton.click()
  }

  async clearSearch() {
    await this.clearSearchLink.click()
  }

  // Case Management search reads the case mock, not the Waste Obligations list.
  // The first visible list row may not produce any search hits (org name or year
  // may differ), so walk a bounded set of rows and try organisation ID as well.
  async searchForFirstListRowWithResults(
    organisationType,
    tab,
    { maxRows = 10, skipOpen = false } = {}
  ) {
    if (!skipOpen) {
      await this.openListTab(organisationType, tab)
    }

    const count = await this.listTabTableRows.count()
    const attempts = Math.min(count, maxRows)

    for (let i = 0; i < attempts; i++) {
      const row = this.listTabTableRows.nth(i)
      const name = (
        await row.locator(':is(td, th):first-child a').innerText()
      ).trim()
      const ref = (
        await row.locator(':is(td, th):nth-child(2)').innerText()
      ).trim()

      for (const term of [ref, name]) {
        if (!term) {
          continue
        }

        await this.search(term)
        await this.page.waitForURL(
          (url) => url.searchParams.get('search') === term
        )

        if (
          (await this.searchResultsTable.count()) > 0 &&
          (await this.searchResultRows.count()) > 0
        ) {
          return term
        }

        if (await this.clearSearchLink.isVisible()) {
          await this.clearSearch()
          await this.page.waitForURL((url) => !url.searchParams.get('search'))
        } else {
          await this.openListTab(organisationType, tab)
        }
      }
    }

    return null
  }

  get downloadCsvButton() {
    return this.page
      .getByRole('button', { name: 'Download list (CSV)' })
      .or(this.page.getByRole('link', { name: 'Download list (CSV)' }))
  }

  async downloadCsv() {
    const { download, body } = await this.downloadAttachment(
      this.downloadCsvButton
    )
    return { download, body: body.toString('utf8') }
  }

  // govukButton with an href renders <a role="button">.
  get downloadReportButton() {
    return this.page.getByRole('button', { name: 'Download report (Excel)' })
  }

  // The body is a Buffer: an .xlsx file is binary.
  async downloadReport() {
    return this.downloadAttachment(this.downloadReportButton)
  }

  async downloadAttachment(link) {
    // On BrowserStack the browser runs on a remote machine, and a native
    // download leaves a Playwright artifact there that hung context teardown
    // ("Tearing down "context" exceeded the test timeout"). Check the same
    // link from inside the real remote browser instead: same network path,
    // same session cookies, same attachment response — no artifact.
    if (process.env.REMOTE_BROWSER === 'browserstack') {
      return this.fetchAttachmentInBrowser(link)
    }

    const downloadPromise = this.page.waitForEvent('download')
    await link.click()
    const download = await downloadPromise

    const stream = await download.createReadStream()
    const chunks = []
    for await (const chunk of stream) {
      chunks.push(chunk)
    }

    return { download, body: Buffer.concat(chunks) }
  }

  // Returns the same shape as downloadAttachment(), with
  // download.suggestedFilename() read from the content-disposition header. The
  // bytes come back base64 encoded, so binary files survive page.evaluate.
  async fetchAttachmentInBrowser(link) {
    const href = await link.getAttribute('href')
    const result = await this.page.evaluate(async (url) => {
      const response = await fetch(url, { credentials: 'same-origin' })
      const bytes = new Uint8Array(await response.arrayBuffer())
      let binary = ''
      for (const byte of bytes) {
        binary += String.fromCharCode(byte)
      }
      return {
        status: response.status,
        disposition: response.headers.get('content-disposition') ?? '',
        base64: btoa(binary)
      }
    }, href)

    if (result.status !== 200 || !/^attachment/i.test(result.disposition)) {
      throw new Error(
        `Download link returned ${result.status} with content-disposition "${result.disposition}"`
      )
    }
    const filename =
      result.disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? ''

    return {
      download: { suggestedFilename: () => filename },
      body: Buffer.from(result.base64, 'base64')
    }
  }

  get paginationNav() {
    return this.page.getByRole('navigation', { name: 'Results pages' })
  }

  get paginationPreviousLink() {
    return this.paginationNav.getByRole('link', { name: 'Previous' })
  }

  get paginationNextLink() {
    return this.paginationNav.getByRole('link', { name: 'Next' })
  }

  // The current-page item is a link with aria-current="page", not a bare <li>.
  get paginationCurrentPageItem() {
    return this.paginationNav.locator('[aria-current="page"]')
  }

  get paginationEllipses() {
    return this.paginationNav.locator('.govuk-pagination__item--ellipsis')
  }

  // exact: true matters once totalPages reaches double digits (dev) — default
  // substring matching would let 'Page 3' match 'Page 30'.
  paginationPageLink(pageNumber) {
    return this.paginationNav.getByRole('link', {
      name: `Page ${pageNumber}`,
      exact: true
    })
  }

  async clickPaginationNext() {
    await this.paginationNextLink.click()
  }

  async clickPaginationPage(pageNumber) {
    await this.paginationPageLink(pageNumber).click()
  }

  // Bare page-number text (not aria-label), left to right, skipping ellipsis
  // <li>s — the exact visible window in DOM order.
  async getVisiblePageNumbers() {
    const links = this.paginationNav.locator(
      '.govuk-pagination__list > .govuk-pagination__item:not(.govuk-pagination__item--ellipsis) a'
    )
    const count = await links.count()
    const numbers = []
    for (let i = 0; i < count; i++) {
      numbers.push(Number((await links.nth(i).innerText()).trim()))
    }
    return numbers
  }

  async getLastVisiblePageNumber() {
    return Math.max(...(await this.getVisiblePageNumbers()))
  }

  // Parses "(N)" out of a status tab's text, e.g. "Not submitted (2015)" -> 2015.
  async getTabCount(tabLocator) {
    const text = await tabLocator.innerText()
    const match = text.match(/\((\d+)\)/)
    return match ? Number(match[1]) : null
  }

  async getVisibleOrganisationNames() {
    return this.page
      .locator('tbody.govuk-table__body tr :is(td, th):first-child a')
      .allTextContents()
  }

  // Navigates straight to a given page — used to set up "Given I am on page N"
  // preconditions without depending on which page numbers happen to be
  // directly clickable from wherever the test starts.
  async openListTabAtPage(organisationType, tab, pageNumber) {
    await super.open(
      `${process.env.dashboardBaseURL}/certificates-of-compliance?type=${organisationType}&tab=${tab}&page=${pageNumber}`
    )
  }

  async open() {
    await super.open('/')
  }

  async openDirect() {
    await super.open(
      process.env.dashboardBaseURL + '/certificates-of-compliance'
    )
  }

  async clickDirectProducers() {
    await this.directProducersTab.click()
  }

  async clickComplianceSchemes() {
    await this.complianceSchemesTab.click()
  }

  async clickPendingTab() {
    await this.pendingTab.click()
  }

  async clickAcceptedTab() {
    await this.acceptedTab.click()
  }

  async clickNotSubmittedTab() {
    await this.notSubmittedTab.click()
  }

  async openDetailForRowWithTag(tagText) {
    await this.tableRowLinkWithTag(tagText).click()
  }

  async openDetailForRecyclingTag(tagText) {
    await this.tableRowLinkWithRecyclingTag(tagText).click()
    await this.page.waitForURL(DETAIL_URL)
  }

  async openDetailForRegulation43Tag(tagText) {
    await this.tableRowLinkWithRegulation43Tag(tagText).click()
    await this.page.waitForURL(DETAIL_URL)
  }

  // Regulation 43 only applies to compliance schemes. Opens the first one
  // carrying the tag from the Pending or Accepted list, or returns false when
  // this environment has none — so the caller can skip instead of failing.
  async openDetailForRegulation43TagFromAnyList(tagText) {
    for (const tab of ['pending', 'accepted']) {
      await this.openListTab('compliance-schemes', tab)
      if ((await this.tableRowLinkWithRegulation43Tag(tagText).count()) > 0) {
        await this.openDetailForRegulation43Tag(tagText)
        return true
      }
    }
    return false
  }

  // Waits until the list URL carries the given query params (e.g. type, tab).
  // Reading the page straight after a tab click could otherwise pick up the
  // previous tab's counts and rows.
  async waitForListParams(params) {
    await this.page.waitForURL((url) =>
      Object.entries(params).every(
        ([key, value]) => url.searchParams.get(key) === value
      )
    )
  }

  async openListTab(organisationType, tab) {
    await this.openDirect()
    if (organisationType === 'compliance-schemes') {
      await this.clickComplianceSchemes()
    } else {
      await this.clickDirectProducers()
    }
    await this.waitForListParams({
      type:
        organisationType === 'compliance-schemes'
          ? 'compliance-schemes'
          : 'direct-producers'
    })
    // Case-insensitive: 'Accepted' used to fall through every branch and
    // silently leave the list on its default Pending tab.
    const tabName = tab?.toLowerCase()
    if (tabName === 'pending') {
      await this.clickPendingTab()
    } else if (tabName === 'accepted') {
      await this.clickAcceptedTab()
    } else if (tabName === 'not-submitted') {
      await this.clickNotSubmittedTab()
    }
    if (['pending', 'accepted', 'not-submitted'].includes(tabName)) {
      await this.waitForListParams({ tab: tabName })
    }
  }

  // Opens the first submission's detail page from a list tab, or returns
  // false when that tab is empty in this environment — so callers can skip
  // instead of failing on missing data.
  async openFirstDetailFromList(organisationType, tab) {
    if (!(await this.openListTabWithCount(organisationType, tab))) {
      return false
    }
    await this.firstTableRowLink.click()
    await this.page.waitForURL(DETAIL_URL)
    return true
  }

  async openPendingList(organisationType = 'compliance-schemes') {
    await this.openListTab(organisationType, 'pending')
  }

  tabLocatorFor(tab) {
    const tabName = tab?.toLowerCase()
    if (tabName === 'accepted') {
      return this.acceptedTab
    }
    if (tabName === 'not-submitted') {
      return this.notSubmittedTab
    }
    return this.pendingTab
  }

  // Opens a tab and reports how many records it holds, read from the tab label
  // e.g. "Pending (42)". Tests that need a real row to work with use this to
  // skip when a tab is legitimately empty, rather than timing out on a
  // locator that was never going to resolve.
  async openListTabWithCount(organisationType, tab) {
    await this.openListTab(organisationType, tab)
    return this.getTabCount(this.tabLocatorFor(tab))
  }

  recyclingObligationsDetailTag() {
    return this.page
      .locator('.govuk-summary-list')
      .first()
      .locator('.govuk-summary-list__row')
      .filter({
        has: this.page.locator('.govuk-summary-list__key', {
          hasText: 'Recycling obligations'
        })
      })
      .locator('.govuk-summary-list__value .govuk-tag')
  }

  async getRowIndexesWithRecyclingTag(tagText) {
    const rows = this.page.locator('tbody.govuk-table__body tr')
    const rowCount = await rows.count()
    const matchingIndexes = []

    for (let i = 0; i < rowCount; i++) {
      const listTag = rows.nth(i).locator('td:nth-child(3) .govuk-tag')

      if ((await listTag.count()) === 0) {
        continue
      }

      if ((await listTag.innerText()).trim() === tagText) {
        matchingIndexes.push(i)
      }
    }

    return matchingIndexes
  }

  async openDetailRowAtIndex(index) {
    const row = this.page.locator('tbody.govuk-table__body tr').nth(index)
    await row.locator(':is(td, th):first-child a').click()
    await this.page.waitForURL(DETAIL_URL)
  }

  async detailRecyclingTagMatches(tagText) {
    if (
      await this.page
        .getByText('Sorry, there is a problem with the service')
        .isVisible()
    ) {
      return false
    }

    const detailTag = this.recyclingObligationsDetailTag()

    if ((await detailTag.count()) === 0) {
      return false
    }

    return (await detailTag.innerText()).trim() === tagText
  }

  async tryOpenRecyclingDetailFromRow(organisationType, tab, index, tagText) {
    await this.openListTab(organisationType, tab)
    await this.openDetailRowAtIndex(index)
    return this.detailRecyclingTagMatches(tagText)
  }

  async openDetailForRecyclingTagFromAnyList(tagText) {
    const views = [
      ['compliance-schemes', 'pending'],
      ['compliance-schemes', 'accepted'],
      ['direct-producers', 'pending'],
      ['direct-producers', 'accepted']
    ]

    for (const [organisationType, tab] of views) {
      await this.openListTab(organisationType, tab)

      const matchingIndexes = await this.getRowIndexesWithRecyclingTag(tagText)

      for (const index of matchingIndexes) {
        if (
          await this.tryOpenRecyclingDetailFromRow(
            organisationType,
            tab,
            index,
            tagText
          )
        ) {
          return true
        }
      }
    }

    return false
  }

  async openNotSubmittedList(organisationType = 'compliance-schemes') {
    await this.openListTab(organisationType, 'not-submitted')
  }

  async openFirstNotSubmittedDetail(organisationType = 'compliance-schemes') {
    // openNotSubmittedList waits for the tab to load, so the "(N)" count is
    // the Not submitted tab's own — an empty tab skips, a slow one no longer
    // does.
    await this.openNotSubmittedList(organisationType)
    if (!(await this.getTabCount(this.notSubmittedTab))) {
      return false
    }

    await this.firstTableRowLink.click()
    await this.page.waitForURL(DETAIL_URL)

    return true
  }

  async getOrganisationNameForRowWithTag(tagText) {
    const name = await this.tableRowLinkWithTag(tagText).textContent()
    return name?.trim()
  }

  async getFirstRowOrganisationName() {
    const name = await this.firstTableRowLink.textContent()
    return name?.trim()
  }

  // The second column is Organisation ID (the reference number).
  async getFirstRowOrganisationReference() {
    const cell = this.page.locator(
      'tbody.govuk-table__body tr:first-child :is(td, th):nth-child(2)'
    )
    return (await cell.innerText()).trim()
  }
}

export { CertificatesPage }
