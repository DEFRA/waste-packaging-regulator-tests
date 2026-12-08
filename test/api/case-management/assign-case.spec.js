import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import { caseworker, otherCaseworker } from './client.js'

const UNKNOWN_CASE_ID = '01JZZZZZZZZZZZZZZZZZZZZZZZ'
const MAX_BULK_ASSIGN_COUNT = 100
const MAX_ID_LENGTH = 128
const MAX_NAME_LENGTH = 256

const assignToCaseworker = {
  assigneeId: caseworker.id,
  assigneeName: caseworker.name
}

async function getCaseJson(api, id) {
  const response = await api.getCase(id)
  expect(response.status()).toBe(200)
  return response.json()
}

// assign-cases.yml, unassign-case.yml
test.describe('Assign and unassign cases', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)

  test.describe('POST /cases/assign', () => {
    test('assigns multiple cases to the caseworker', async ({ api }) => {
      const first = await api.createCase()
      const second = await api.createCase()

      const response = await api.assignCases({
        caseIds: [first.id, second.id],
        ...assignToCaseworker
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.failed).toEqual([])
      expect(body.assigned).toHaveLength(2)
      for (const item of body.assigned) {
        expect(item).toMatchObject({
          assignedToId: caseworker.id,
          assignedToName: caseworker.name,
          assignedBy: caseworker.id,
          assignedAt: expect.any(String)
        })
        expect(item).not.toHaveProperty('timeline')
      }
      expect(body.assigned.map((c) => c.id)).toEqual([first.id, second.id])

      for (const id of [first.id, second.id]) {
        const fetched = await getCaseJson(api, id)
        expect(fetched.timeline[0]).toMatchObject({
          action: 'assigned',
          performedById: caseworker.id,
          performedByName: caseworker.name,
          details: {
            assigneeId: caseworker.id,
            assigneeName: caseworker.name,
            previousAssigneeId: null
          }
        })
      }
    })

    test('deduplicates repeated caseIds in one request', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.assignCases({
        caseIds: [created.id, created.id],
        ...assignToCaseworker
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.failed).toEqual([])
      expect(body.assigned).toHaveLength(1)
      expect(body.assigned[0].id).toBe(created.id)

      const { timeline } = await getCaseJson(api, created.id)
      expect(timeline.filter((e) => e.action === 'assigned')).toHaveLength(1)
    })

    test('is a no-op when the case already has that assignee and onlyIfUnassigned is false', async ({
      api
    }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.assignCases({
        caseIds: [created.id],
        ...assignToCaseworker
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.failed).toEqual([])
      expect(body.assigned).toHaveLength(1)
      expect(body.assigned[0].id).toBe(created.id)

      const { timeline } = await getCaseJson(api, created.id)
      expect(timeline.filter((e) => e.action === 'assigned')).toHaveLength(1)
    })

    test('reassigns the case to another caseworker when onlyIfUnassigned is false', async ({
      api
    }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.assignCases({
        caseIds: [created.id],
        assigneeId: otherCaseworker.id,
        assigneeName: otherCaseworker.name
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.failed).toEqual([])
      expect(body.assigned).toHaveLength(1)
      expect(body.assigned[0].assignedToId).toBe(otherCaseworker.id)

      const reassigned = await getCaseJson(api, created.id)
      expect(reassigned.timeline[0].details).toMatchObject({
        assigneeId: otherCaseworker.id,
        previousAssigneeId: caseworker.id,
        previousAssigneeName: caseworker.name
      })
    })

    test('leaves already-assigned cases unchanged when onlyIfUnassigned is true', async ({
      api
    }) => {
      const unassigned = await api.createCase()
      const assignedToOther = await api.createCase()
      const assignedToSelf = await api.createCase()
      await api.assignCases({
        caseIds: [assignedToOther.id],
        assigneeId: otherCaseworker.id,
        assigneeName: otherCaseworker.name
      })
      await api.assignCases({
        caseIds: [assignedToSelf.id],
        ...assignToCaseworker
      })

      const response = await api.assignCases({
        caseIds: [unassigned.id, assignedToOther.id, assignedToSelf.id],
        ...assignToCaseworker,
        onlyIfUnassigned: true
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.assigned.map((c) => c.id)).toEqual([unassigned.id])
      expect(body.failed).toEqual([
        expect.objectContaining({
          caseId: assignedToOther.id,
          reason: 'already_assigned',
          message: expect.any(String)
        }),
        expect.objectContaining({
          caseId: assignedToSelf.id,
          reason: 'already_assigned',
          message: expect.any(String)
        })
      ])

      expect((await getCaseJson(api, assignedToOther.id)).assignedToId).toBe(
        otherCaseworker.id
      )
      expect((await getCaseJson(api, assignedToSelf.id)).assignedToId).toBe(
        caseworker.id
      )
    })

    test('reports missing, cross-nation and concluded cases in failed while assigning eligible ones', async ({
      api
    }) => {
      const eligible = await api.createCase()
      const otherNation = await api.createCase({ nation: 'WALES' })
      const concluded = await api.createCase({ initialState: 'CANCELLED' })

      const response = await api.assignCases({
        caseIds: [eligible.id, UNKNOWN_CASE_ID, otherNation.id, concluded.id],
        ...assignToCaseworker
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.assigned.map((c) => c.id)).toEqual([eligible.id])
      expect(body.failed).toEqual([
        expect.objectContaining({
          caseId: UNKNOWN_CASE_ID,
          reason: 'not_found',
          message: expect.any(String)
        }),
        expect.objectContaining({
          caseId: otherNation.id,
          reason: 'not_found',
          message: expect.any(String)
        }),
        expect.objectContaining({
          caseId: concluded.id,
          reason: 'terminal_state',
          message: expect.any(String)
        })
      ])
    })

    test('leaves valid cases unassigned when another caseId fails validation', async ({
      api
    }) => {
      const created = await api.createCase()

      const response = await api.assignCases({
        caseIds: [created.id, '   '],
        ...assignToCaseworker
      })

      expect(response.status()).toBe(400)
      expect((await getCaseJson(api, created.id)).assignedToId).toBeNull()
    })

    const invalidRequests = [
      {
        name: 'empty caseIds',
        payload: { caseIds: [], ...assignToCaseworker },
        detail: "'caseIds' must contain at least one case id."
      },
      {
        name: `more than ${MAX_BULK_ASSIGN_COUNT} caseIds`,
        payload: {
          caseIds: Array.from(
            { length: MAX_BULK_ASSIGN_COUNT + 1 },
            (_, i) => `01JZZZZZZZZZZZZZZZZZZZ${String(i).padStart(4, '0')}`
          ),
          ...assignToCaseworker
        },
        detail: `'caseIds' must contain at most ${MAX_BULK_ASSIGN_COUNT} case ids.`
      },
      {
        name: 'a blank caseId entry',
        payload: { caseIds: ['   '], ...assignToCaseworker },
        detail: "'caseIds' must not contain blank case ids."
      },
      {
        name: `a caseId entry over ${MAX_ID_LENGTH} characters`,
        payload: {
          caseIds: ['a'.repeat(MAX_ID_LENGTH + 1)],
          ...assignToCaseworker
        },
        detail: `'caseIds' entries must be ${MAX_ID_LENGTH} characters or fewer.`
      },
      {
        name: 'a missing assigneeId',
        payload: {
          caseIds: [UNKNOWN_CASE_ID],
          assigneeName: caseworker.name
        },
        detail: 'Assignee id is required.'
      },
      {
        name: `an assigneeId over ${MAX_ID_LENGTH} characters`,
        payload: {
          caseIds: [UNKNOWN_CASE_ID],
          assigneeId: 'a'.repeat(MAX_ID_LENGTH + 1)
        },
        detail: `Assignee id must be ${MAX_ID_LENGTH} characters or fewer.`
      },
      {
        name: `an assigneeName over ${MAX_NAME_LENGTH} characters`,
        payload: {
          caseIds: [UNKNOWN_CASE_ID],
          assigneeId: caseworker.id,
          assigneeName: 'a'.repeat(MAX_NAME_LENGTH + 1)
        },
        detail: `Assignee name must be ${MAX_NAME_LENGTH} characters or fewer.`
      },
      {
        name: `an actorName over ${MAX_NAME_LENGTH} characters`,
        payload: {
          caseIds: [UNKNOWN_CASE_ID],
          ...assignToCaseworker,
          actorName: 'a'.repeat(MAX_NAME_LENGTH + 1)
        },
        detail: `Actor name must be ${MAX_NAME_LENGTH} characters or fewer.`
      }
    ]

    for (const { name, payload, detail } of invalidRequests) {
      test(`rejects ${name} with 400`, async ({ api }) => {
        const response = await api.assignCases(payload)

        expect(response.status()).toBe(400)
        const problem = await response.json()
        expect(problem.title).toBe('Invalid action')
        expect(problem.detail).toBe(detail)
      })
    }
  })

  // Unassign is still per case.
  test.describe('POST /cases/{id}/unassign', () => {
    test('removes the assignee', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.unassignCase(created.id)

      expect(response.status()).toBe(200)
      const unassigned = await response.json()
      expect(unassigned.assignedToId).toBeNull()
      expect(unassigned.assignedToName).toBeNull()
      expect(unassigned.timeline[0]).toMatchObject({
        action: 'unassigned',
        performedById: caseworker.id,
        performedByName: caseworker.name,
        details: {
          previousAssigneeId: caseworker.id,
          previousAssigneeName: caseworker.name
        }
      })
    })

    test('is a no-op when the case has no assignee', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.unassignCase(created.id)

      expect(response.status()).toBe(200)
      expect(response.headers()['x-idempotent-replay']).toBe('true')
      expect((await response.json()).timeline).toHaveLength(1)
    })

    test('returns 404 for a case that does not exist', async ({ api }) => {
      const response = await api.unassignCase(UNKNOWN_CASE_ID)

      expect(response.status()).toBe(404)
    })

    test(`rejects an actorName over ${MAX_NAME_LENGTH} characters with 400`, async ({
      api
    }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.unassignCase(created.id, {
        body: { actorName: 'a'.repeat(MAX_NAME_LENGTH + 1) }
      })

      expect(response.status()).toBe(400)
      expect((await response.json()).detail).toBe(
        `Actor name must be ${MAX_NAME_LENGTH} characters or fewer.`
      )
    })

    test('records no name when actorName is blank', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.unassignCase(created.id, {
        body: { actorName: '   ' }
      })

      expect(response.status()).toBe(200)
      expect((await response.json()).timeline[0]).toMatchObject({
        action: 'unassigned',
        performedById: caseworker.id,
        performedByName: null
      })
    })

    test('refuses a request body over 10 KB with 413', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases({ caseIds: [created.id], ...assignToCaseworker })

      const response = await api.unassignCase(created.id, {
        body: { actorName: 'a'.repeat(11 * 1024) }
      })

      expect(response.status()).toBe(413)
      const after = await (await api.getCase(created.id)).json()
      expect(after.assignedToId).toBe(caseworker.id)
    })

    test('refuses a concluded case with 409', async ({ api }) => {
      const created = await api.createCase({ initialState: 'ACCEPTED' })

      const response = await api.unassignCase(created.id)

      expect(response.status()).toBe(409)
    })
  })
})
