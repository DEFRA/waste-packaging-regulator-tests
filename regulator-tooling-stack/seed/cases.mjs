// England's bulk cases: which organisations there are, and how far each one's
// case goes. generate.mjs writes their stubs and events from this, and
// progress.mjs moves their cases on, so the two always agree.
import { createHash } from 'node:crypto'

// Oldest first, from reference 100006 and one submission every two hours, so
// completed cases were submitted before the open ones. 30 of each type per
// tab with the hand-written 100001 and 100002 (unassigned): a page and a half.
const groups = [
  { type: 'producer', outcome: 'accepted', count: 15 },
  { type: 'scheme', outcome: 'accepted', count: 15 },
  { type: 'producer', outcome: 'cancelled', count: 15 },
  { type: 'scheme', outcome: 'cancelled', count: 15 },
  { type: 'producer', outcome: 'assigned', count: 30 },
  { type: 'scheme', outcome: 'assigned', count: 30 },
  { type: 'producer', outcome: 'unassigned', count: 29 },
  { type: 'scheme', outcome: 'unassigned', count: 29 }
]
const firstReference = 100006
const firstSubmitted = Date.parse('2026-11-04T09:00:00Z')
export const hour = 3_600_000

// A declaration cancelled after it was accepted is its own case type, not a
// CSoC case. Two unassigned and two completed (cancelled) seed cases use it:
// one direct producer and one compliance scheme in each.
export const CANCELLED_AFTER_ACCEPTANCE = 'CSoCCancelledAfterAcceptance'

const cancelledAfterAcceptanceSlots = new Set([
  'unassigned:producer',
  'unassigned:scheme',
  'cancelled:producer',
  'cancelled:scheme'
])

// The B2C mock's Regulator Admin England, who is assigned the cases and
// accepts or cancels them.
export const regulator = {
  id: 'eb8d75a1-eca8-4433-aeb4-95b5d6df3afa',
  email: 'regulator-admin-england@epr-local.test',
  name: 'Regulator Admin England'
}

// The frontend's cancellation reasons that apply to each type, used in turn.
const cancelReasons = {
  producer: [
    'Not signed by correct person',
    'Recycling obligations changed',
    'Producer can meet recycling obligations',
    'Producer requested to cancel'
  ],
  scheme: [
    'Not signed by correct person',
    'Recycling obligations changed',
    'Compliance scheme can meet recycling obligations',
    'Compliance scheme requested to cancel'
  ]
}

function hash(reference, what) {
  return createHash('sha256')
    .update(`regulator-tooling-stack:${reference}:${what}`)
    .digest('hex')
}

// A version 4 GUID, from the reference rather than at random, so every run
// gives the same one.
export function guid(reference, what) {
  const h = hash(reference, what)
  const variant = (8 | (parseInt(h[16], 16) & 3)).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

// A 24-character hex ObjectId, as Waste Obligations issues them.
function objectId(reference, what) {
  return hash(reference, what).slice(0, 24)
}

// Each case: its organisation's reference, type and ids, when its declaration
// was submitted, and its outcome (accepted, cancelled, assigned or
// unassigned), with the reason if it's cancelled.
function organisationName(type, reference) {
  return type === 'producer'
    ? `Example Producer England ${reference} Ltd`
    : `Example Scheme Operator England ${reference} Ltd`
}

export function cases() {
  const all = []
  const cancelled = { producer: 0, scheme: 0 }
  const cancelledAfterAcceptance = new Set(cancelledAfterAcceptanceSlots)
  let reference = firstReference
  for (const { type, outcome, count } of groups) {
    for (let i = 0; i < count; i++, reference++) {
      const reasons = cancelReasons[type]
      const slot = `${outcome}:${type}`
      const isCancelledAfterAcceptance = cancelledAfterAcceptance.has(slot)
      if (isCancelledAfterAcceptance) {
        cancelledAfterAcceptance.delete(slot)
      }
      all.push({
        reference: String(reference),
        type,
        outcome,
        organisationId: guid(reference, 'organisation'),
        declarationId: objectId(reference, 'declaration'),
        organisationName: organisationName(type, reference),
        submitted: firstSubmitted + (reference - firstReference) * 2 * hour,
        // Accepted 100020 keeps an earlier cancelled declaration for the same
        // year, so case detail can link to that submission. It has no case.
        ...(reference === 100020 && {
          priorCancelledDeclarationId: objectId(reference, 'cancelled-declaration')
        }),
        ...(outcome === 'cancelled' && {
          reason: reasons[cancelled[type]++ % reasons.length]
        }),
        ...(isCancelledAfterAcceptance && {
          caseType: CANCELLED_AFTER_ACCEPTANCE
        })
      })
    }
  }
  return all
}
