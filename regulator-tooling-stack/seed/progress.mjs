// Moves seeded cases on from Submitted, as a caseworker in the frontend would.
//
// Takes England's bulk cases from cases.mjs: the assigned-to-colleague ones
// are assigned to Regulator Basic England, all but the unassigned ones of the
// rest to Regulator Admin England, and then the accepted and cancelled ones
// are accepted or cancelled. Waits for intake to have created every one of
// those cases first. A case already assigned or completed is left as it is,
// so running again changes nothing.
/* eslint-disable no-console -- CLI output */

import { setTimeout as sleep } from 'node:timers/promises'
import { cases as seededCases, colleague, regulator } from './cases.mjs'

const baseUrl = 'http://waste-regulator-case-management:8085'
const waitMs = 300_000
const maxBulkAssign = 100

const seeded = seededCases()
const declarations = (...outcomes) =>
  seeded.filter((c) => outcomes.includes(c.outcome))
const progress = {
  assign: declarations('assigned', 'accepted', 'cancelled').map(
    (c) => c.declarationId
  ),
  assignToColleague: declarations('assigned-to-colleague').map(
    (c) => c.declarationId
  ),
  accept: declarations('accepted').map((c) => c.declarationId),
  cancel: declarations('cancelled')
}
const wanted = new Set([
  ...progress.assign,
  ...progress.assignToColleague,
  ...progress.accept,
  ...progress.cancel.map(({ declarationId }) => declarationId)
])

async function call(user, method, path, body) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-cdp-client-id': 'frontend',
      'x-cdp-auth-key': 'local-case-management-frontend-key',
      'x-cdp-user-id': user.id,
      'x-cdp-user-nation': 'ENGLAND'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (!response.ok) {
    throw new Error(
      `${method} ${path} responded ${response.status}: ${await response.text()}`
    )
  }
  return response.json()
}

async function casesByDeclaration() {
  const found = new Map()
  for (let page = 1; ; page++) {
    const listing = await call(
      regulator,
      'GET',
      `/cases?pageSize=100&page=${page}`
    )
    for (const item of listing.items) {
      found.set(item.sourceSystemId, item)
    }
    if (page * listing.pageSize >= listing.totalCount) {
      return found
    }
  }
}

const deadline = Date.now() + waitMs
let cases
for (;;) {
  cases = await casesByDeclaration()
  const missing = [...wanted].filter((id) => !cases.has(id))
  if (missing.length === 0) {
    break
  }
  if (Date.now() > deadline) {
    throw new Error(
      `Intake hasn't created cases for ${missing.length} declarations, e.g. ${missing.slice(0, 3).join(', ')}`
    )
  }
  console.log(`Waiting for intake: ${missing.length} cases still to create`)
  await sleep(2000)
}

async function assignToSelf(assignee, declarationIds) {
  const toAssign = declarationIds
    .map((id) => cases.get(id))
    .filter((c) => !c.isTerminal && !c.assignedToId)
    .map((c) => c.id)
  for (let start = 0; start < toAssign.length; start += maxBulkAssign) {
    await call(assignee, 'POST', '/cases/assign', {
      caseIds: toAssign.slice(start, start + maxBulkAssign),
      assigneeId: assignee.id,
      assigneeName: assignee.name,
      actorName: assignee.name,
      onlyIfUnassigned: true
    })
  }
  console.log(`Assigned ${toAssign.length} cases to ${assignee.name}`)
}

await assignToSelf(regulator, progress.assign)
await assignToSelf(colleague, progress.assignToColleague)

const actor = { actorName: regulator.name, actorEmail: regulator.email }
let completed = 0
for (const id of progress.accept) {
  const c = cases.get(id)
  if (!c.isTerminal) {
    await call(regulator, 'POST', `/cases/${c.id}/actions/accept`, actor)
    completed++
  }
}
for (const { declarationId, reason } of progress.cancel) {
  const c = cases.get(declarationId)
  if (!c.isTerminal) {
    await call(regulator, 'POST', `/cases/${c.id}/actions/cancel`, {
      decision: { reason },
      ...actor
    })
    completed++
  }
}
console.log(`Completed ${completed} cases`)
