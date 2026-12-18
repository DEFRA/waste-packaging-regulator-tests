// Moves seeded cases on from Submitted, as a caseworker in the frontend would.
//
// Takes England's bulk cases from cases.mjs: all but the unassigned ones are
// assigned to Regulator Admin England, and then the accepted and cancelled ones
// are accepted or cancelled. Waits for intake to have created every one of
// those cases first. A case already assigned or completed is left as it is,
// so running again changes nothing. The four CSoCCancelledAfterAcceptance
// cases are opened here, already cancelled, because intake only creates CSoC.
/* eslint-disable no-console -- CLI output */

import { setTimeout as sleep } from 'node:timers/promises'
import {
  CANCELLED_AFTER_ACCEPTANCE,
  cases as seededCases,
  hour,
  regulator as assignee
} from './cases.mjs'

const baseUrl = 'http://waste-regulator-case-management:8085'
const waitMs = 300_000
const maxBulkAssign = 100

const seeded = seededCases()
const ordinary = seeded.filter((c) => c.caseType !== CANCELLED_AFTER_ACCEPTANCE)
const declarations = (...outcomes) =>
  ordinary.filter((c) => outcomes.includes(c.outcome))
const progress = {
  assign: declarations('assigned', 'accepted', 'cancelled').map(
    (c) => c.declarationId
  ),
  accept: declarations('accepted').map((c) => c.declarationId),
  cancel: declarations('cancelled')
}
const wanted = new Set([
  ...progress.assign,
  ...progress.accept,
  ...progress.cancel.map(({ declarationId }) => declarationId)
])

const headers = {
  'content-type': 'application/json',
  'x-cdp-client-id': 'frontend',
  'x-cdp-auth-key': 'local-case-management-frontend-key',
  'x-cdp-user-id': assignee.id,
  'x-cdp-user-nation': 'ENGLAND'
}

const intakeHeaders = {
  'content-type': 'application/json',
  'x-cdp-client-id': 'case-intake-processor',
  'x-cdp-auth-key': 'local-case-management-intake-key'
}

async function call(method, path, body, requestHeaders = headers) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: requestHeaders,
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
    const listing = await call('GET', `/cases?pageSize=100&page=${page}`)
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

const toAssign = progress.assign
  .map((id) => cases.get(id))
  .filter((c) => !c.isTerminal && !c.assignedToId)
  .map((c) => c.id)
for (let start = 0; start < toAssign.length; start += maxBulkAssign) {
  await call('POST', '/cases/assign', {
    caseIds: toAssign.slice(start, start + maxBulkAssign),
    assigneeId: assignee.id,
    assigneeName: assignee.name,
    actorName: assignee.name,
    onlyIfUnassigned: true
  })
}
console.log(`Assigned ${toAssign.length} cases to ${assignee.name}`)

const actor = { actorName: assignee.name, actorEmail: assignee.email }
let completed = 0
for (const id of progress.accept) {
  const c = cases.get(id)
  if (!c.isTerminal) {
    await call('POST', `/cases/${c.id}/actions/accept`, actor)
    completed++
  }
}
for (const { declarationId, reason } of progress.cancel) {
  const c = cases.get(declarationId)
  if (!c.isTerminal) {
    await call('POST', `/cases/${c.id}/actions/cancel`, {
      decision: { reason },
      ...actor
    })
    completed++
  }
}
console.log(`Completed ${completed} cases`)

// These start cancelled, so they are not created by the submission event.
// The two whose outcome is unassigned have no closer; the two completed
// (cancelled) ones record Regulator Admin England as who closed them.
const completionEvent = {
  eventType: 'csoc.case.concluded',
  payload: {
    status: '{{state.callbackStatus}}',
    reason: '{{decision.reason}}',
    user: {
      id: '{{actor.id}}',
      email: '{{actor.email}}',
      name: '{{actor.name}}'
    }
  }
}

function iso(time) {
  return new Date(time).toISOString().replace('.000Z', '+00:00')
}

let cancelledAfterAcceptance = 0
for (const seededCase of seeded.filter(
  (c) => c.caseType === CANCELLED_AFTER_ACCEPTANCE
)) {
  const closedAt = seededCase.submitted + 24 * hour
  await call(
    'POST',
    '/cases',
    {
      caseType: CANCELLED_AFTER_ACCEPTANCE,
      sourceSystemId: seededCase.declarationId,
      completionEvent,
      nation: 'ENGLAND',
      orgId: seededCase.organisationId,
      producerType:
        seededCase.type === 'producer'
          ? 'DIRECT_PRODUCER'
          : 'COMPLIANCE_SCHEME',
      displayData: {
        organisationName: {
          value: seededCase.organisationName,
          type: 'string'
        },
        organisationReference: {
          value: seededCase.reference,
          type: 'string'
        },
        obligationYear: { value: '2026', type: 'number' },
        dateSubmitted: {
          value: iso(seededCase.submitted),
          type: 'date'
        }
      },
      initialState: 'CANCELLED',
      createdAt: iso(seededCase.submitted),
      source: 'csoc-import',
      ...(seededCase.outcome !== 'unassigned' && {
        closedById: assignee.id,
        closedByName: assignee.name,
        closedAt: iso(closedAt)
      })
    },
    intakeHeaders
  )
  cancelledAfterAcceptance++
}
console.log(
  `Opened ${cancelledAfterAcceptance} ${CANCELLED_AFTER_ACCEPTANCE} cases`
)
