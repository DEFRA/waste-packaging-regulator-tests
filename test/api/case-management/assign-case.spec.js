import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import { caseworker, otherCaseworker } from './client.js'

const assignToCaseworker = {
  assigneeId: caseworker.id,
  assigneeName: caseworker.name
}

const MISSING_CASE_ID = '01JZZZZZZZZZZZZZZZZZZZZZZZ'

// Bulk assign returns { assigned, failed }; these pull out what each test
// checks.
const assignedIds = (body) => body.assigned.map((c) => c.id)
const failures = (body) =>
  body.failed.map(({ caseId, reason }) => ({ caseId, reason }))

// assign-case.yml, unassign-case.yml
test.describe('Assign and unassign case', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)

  // POST /cases/assign assigns up to 100 cases, each in its own transaction.
  // The request is 200 even when some cases can't be assigned: those are
  // listed in `failed` with a reason.
  test.describe('POST /cases/assign', () => {
    test('assigns several cases to the caseworker', async ({ api }) => {
      const first = await api.createCase()
      const second = await api.createCase()

      const response = await api.assignCases(
        [first.id, second.id],
        assignToCaseworker
      )

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(body.failed).toEqual([])
      expect(assignedIds(body).sort()).toEqual([first.id, second.id].sort())
      for (const assigned of body.assigned) {
        expect(assigned).toMatchObject({
          assignedToId: caseworker.id,
          assignedToName: caseworker.name,
          assignedBy: caseworker.id,
          assignedAt: expect.any(String)
        })
      }

      // Each case records the assignment on its own timeline.
      for (const { id } of [first, second]) {
        const { timeline } = await (await api.getCase(id)).json()
        expect(timeline[0]).toMatchObject({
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

    test('assigns a case listed twice once', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.assignCases(
        [created.id, created.id],
        assignToCaseworker
      )

      expect(response.status()).toBe(200)
      expect(assignedIds(await response.json())).toEqual([created.id])
      const { timeline } = await (await api.getCase(created.id)).json()
      expect(timeline.filter((e) => e.action === 'assigned')).toHaveLength(1)
    })

    test('lists a case that already has that assignee without changing it', async ({
      api
    }) => {
      const created = await api.createCase()
      await api.assignCases([created.id], assignToCaseworker)

      const response = await api.assignCases([created.id], assignToCaseworker)

      expect(response.status()).toBe(200)
      expect(assignedIds(await response.json())).toEqual([created.id])
      const { timeline } = await (await api.getCase(created.id)).json()
      expect(timeline.filter((e) => e.action === 'assigned')).toHaveLength(1)
    })

    test('reassigns a case to another caseworker', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases([created.id], assignToCaseworker)

      const response = await api.assignCases([created.id], {
        assigneeId: otherCaseworker.id,
        assigneeName: otherCaseworker.name
      })

      expect(response.status()).toBe(200)
      const [reassigned] = (await response.json()).assigned
      expect(reassigned).toMatchObject({
        id: created.id,
        assignedToId: otherCaseworker.id,
        assignedToName: otherCaseworker.name
      })
      const { timeline } = await (await api.getCase(created.id)).json()
      expect(timeline[0].details).toMatchObject({
        assigneeId: otherCaseworker.id,
        previousAssigneeId: caseworker.id,
        previousAssigneeName: caseworker.name
      })
    })

    test('with onlyIfUnassigned, leaves assigned cases alone and assigns the rest', async ({
      api
    }) => {
      const taken = await api.createCase()
      const free = await api.createCase()
      await api.assignCases([taken.id], assignToCaseworker)

      const response = await api.assignCases([taken.id, free.id], {
        assigneeId: otherCaseworker.id,
        assigneeName: otherCaseworker.name,
        onlyIfUnassigned: true
      })

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(assignedIds(body)).toEqual([free.id])
      expect(failures(body)).toEqual([
        { caseId: taken.id, reason: 'already_assigned' }
      ])
      const after = await (await api.getCase(taken.id)).json()
      expect(after.assignedToId).toBe(caseworker.id)
    })

    test('reports each case it cannot assign and assigns the rest', async ({
      api
    }) => {
      const open = await api.createCase()
      const otherNation = await api.createCase({ nation: 'WALES' })
      const concluded = await api.createCase({ initialState: 'ACCEPTED' })

      const response = await api.assignCases(
        [MISSING_CASE_ID, otherNation.id, concluded.id, open.id],
        assignToCaseworker
      )

      expect(response.status()).toBe(200)
      const body = await response.json()
      expect(assignedIds(body)).toEqual([open.id])
      // A case in another nation is reported as not found, as if it
      // didn't exist.
      expect(failures(body)).toEqual([
        { caseId: MISSING_CASE_ID, reason: 'not_found' },
        { caseId: otherNation.id, reason: 'not_found' },
        { caseId: concluded.id, reason: 'terminal_state' }
      ])
      expect(body.failed.map((f) => f.message)).toEqual([
        `No case exists with id '${MISSING_CASE_ID}'.`,
        `No case exists with id '${otherNation.id}'.`,
        'This case has been accepted and can no longer be assigned.'
      ])
    })

    test('trims the names, keeping characters outside Latin-1', async ({
      api
    }) => {
      const created = await api.createCase()

      const response = await api.assignCases([created.id], {
        assigneeId: caseworker.id,
        assigneeName: '  Gwŷn  ',
        actorName: '  Gwŷn Jones  '
      })

      expect(response.status()).toBe(200)
      expect((await response.json()).assigned[0].assignedToName).toBe('Gwŷn')
      const { timeline } = await (await api.getCase(created.id)).json()
      expect(timeline[0].performedByName).toBe('Gwŷn Jones')
    })

    const invalidRequests = [
      {
        name: 'no caseIds',
        caseIds: undefined,
        detail: "'caseIds' must contain at least one case id."
      },
      {
        name: 'an empty caseIds',
        caseIds: [],
        detail: "'caseIds' must contain at least one case id."
      },
      {
        name: 'more than 100 caseIds',
        caseIds: Array.from({ length: 101 }, (_, i) => `case-${i}`),
        detail: "'caseIds' must contain at most 100 case ids."
      },
      {
        name: 'a blank case id',
        caseIds: [' '],
        detail: "'caseIds' must not contain blank case ids."
      },
      {
        name: 'a case id over 128 characters',
        caseIds: ['a'.repeat(129)],
        detail: "'caseIds' entries must be 128 characters or fewer."
      },
      {
        name: 'no assigneeId',
        body: { assigneeId: undefined },
        detail: 'Assignee id is required.'
      },
      {
        name: 'an assigneeId over 128 characters',
        body: { assigneeId: 'a'.repeat(129) },
        detail: 'Assignee id must be 128 characters or fewer.'
      },
      {
        name: 'an assigneeName over 256 characters',
        body: { assigneeName: 'a'.repeat(257) },
        detail: 'Assignee name must be 256 characters or fewer.'
      },
      {
        name: 'an actorName over 256 characters',
        body: { actorName: 'a'.repeat(257) },
        detail: 'Actor name must be 256 characters or fewer.'
      }
    ]
    for (const { name, caseIds, body = {}, detail } of invalidRequests) {
      test(`rejects ${name} with 400`, async ({ api }) => {
        // An undefined caseIds or assigneeId is left out of the JSON body.
        const response = await api.assignCases(caseIds, {
          ...assignToCaseworker,
          ...body
        })

        expect(response.status()).toBe(400)
        expect((await response.json()).detail).toBe(detail)
      })
    }
  })

  // Unassign is still per case.
  test.describe('POST /cases/{id}/unassign', () => {
    test('removes the assignee', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases([created.id], assignToCaseworker)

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
      const response = await api.unassignCase('01JZZZZZZZZZZZZZZZZZZZZZZZ')

      expect(response.status()).toBe(404)
    })

    test('rejects an actorName over 256 characters with 400', async ({
      api
    }) => {
      const created = await api.createCase()
      await api.assignCases([created.id], assignToCaseworker)

      const response = await api.unassignCase(created.id, {
        body: { actorName: 'a'.repeat(257) }
      })

      expect(response.status()).toBe(400)
      expect((await response.json()).detail).toBe(
        'Actor name must be 256 characters or fewer.'
      )
    })

    test('records no name when actorName is blank', async ({ api }) => {
      const created = await api.createCase()
      await api.assignCases([created.id], assignToCaseworker)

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
      await api.assignCases([created.id], assignToCaseworker)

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
