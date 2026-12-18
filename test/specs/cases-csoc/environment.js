// What the cases-csoc specs need to know about where they're running.

// MOCK_DATA (local / github): the frontend's mock case management doesn't keep
// assignments. Assigning or unassigning reports success, but counts and tabs
// don't change, so those checks only run against a real case management.
export const mockBackend = process.env.MOCK_DATA === 'true'

// dev/test share one live database. Tests that assign or unassign cases run
// there only with ALLOW_SHARED_ASSIGN=true, and then put back what they
// changed (each case keeps the history entries).
export const sharedEnvironment = !['local', 'github'].includes(
  process.env.ENVIRONMENT
)
export const allowSharedAssign = process.env.ALLOW_SHARED_ASSIGN === 'true'
export const CHANGES_SHARED_DATA =
  'Assigns or unassigns cases in shared dev/test data — set ALLOW_SHARED_ASSIGN=true to run them (they put the cases back afterwards)'

export const PAGE_SIZE = 20
