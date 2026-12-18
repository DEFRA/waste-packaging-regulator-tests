import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import { caseworker, otherCaseworker } from './client.js'

const CANCEL_REASON = 'Test cancellation.'

// A concluded case: no longer assigned, closed by the caseworker.
const closedByCaseworker = {
  assignedToId: null,
  assignedToName: null,
  assignedAt: null,
  assignedBy: null,
  closedById: caseworker.id,
  closedByName: caseworker.name,
  closedAt: expect.any(String)
}

// cancel-case.yml. Concluding a case no longer calls the source system back:
// the service renders the case's completionEvent and publishes it to SNS
// asynchronously, so these tests check the case and its timeline, and that a
// completion event that can't be rendered refuses the action.
//
// Only the case's assignee can apply an action (AMCR-724), so the tests
// assign each case to the caseworker first. Concluding a case unassigns it
// and records who closed it and when.
test.describe('Apply action (POST /cases/{id}/actions/{actionId})', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)

  test.describe('cancel', () => {
    test('cancels the case and records the decision', async ({ api }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'cancel', {
        decision: { reason: CANCEL_REASON }
      })

      expect(response.status()).toBe(200)
      const cancelled = await response.json()
      expect(cancelled).toMatchObject({
        stateId: 'CANCELLED',
        isTerminal: true,
        availableActions: [],
        decision: { reason: CANCEL_REASON },
        ...closedByCaseworker
      })
      expect(Date.parse(cancelled.closedAt)).not.toBeNaN()
      expect(cancelled.timeline[0]).toMatchObject({
        action: 'state-changed',
        performedById: caseworker.id,
        performedByName: caseworker.name,
        performedAt: cancelled.closedAt,
        stateId: 'CANCELLED',
        details: {
          actionId: 'cancel',
          fromStateId: 'SUBMITTED',
          toStateId: 'CANCELLED',
          previousAssigneeId: caseworker.id,
          previousAssigneeName: caseworker.name,
          'decision.reason': CANCEL_REASON
        }
      })
    })

    test('rejects a cancel without a reason with 400', async ({ api }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'cancel', {
        decision: { reason: ' ' }
      })

      expect(response.status()).toBe(400)
      expect(await response.json()).toMatchObject({
        title: 'Invalid action',
        detail: "Action 'cancel' requires decision field 'reason'."
      })
      const after = await (await api.getCase(created.id)).json()
      expect(after).toMatchObject({
        stateId: 'SUBMITTED',
        assignedToId: caseworker.id,
        closedById: null,
        closedAt: null
      })
    })

    test('records the assignee as who closed it when no actorName is sent', async ({
      api
    }) => {
      const assigneeName = 'Assignee Name'
      const created = await api.createAssignedCase(
        // CSoC's own completion event needs {{actor.name}}, so this case's
        // event leaves it out.
        {
          completionEvent: {
            eventType: 'csoc.case.concluded',
            payload: { status: '{{state.callbackStatus}}' }
          }
        },
        { user: { ...caseworker, name: assigneeName } }
      )

      const response = await api.applyAction(created.id, 'cancel', {
        actorName: undefined,
        decision: { reason: CANCEL_REASON }
      })

      expect(response.status()).toBe(200)
      expect(await response.json()).toMatchObject({
        stateId: 'CANCELLED',
        closedById: caseworker.id,
        closedByName: assigneeName
      })
    })

    test('a cancelled case can no longer be assigned or unassigned', async ({
      api
    }) => {
      const created = await api.createAssignedCase()
      await api.applyAction(created.id, 'cancel', {
        decision: { reason: CANCEL_REASON }
      })

      const assign = await api.assignCases({
        caseIds: [created.id],
        assigneeId: caseworker.id,
        assigneeName: caseworker.name
      })
      expect(assign.status()).toBe(200)
      expect(await assign.json()).toEqual({
        assigned: [],
        failed: [
          {
            caseId: created.id,
            reason: 'terminal_state',
            message:
              'This case has been cancelled and can no longer be assigned.'
          }
        ]
      })

      const unassign = await api.unassignCase(created.id)
      expect(unassign.status()).toBe(409)
      expect(await unassign.json()).toMatchObject({
        title: 'Action not allowed',
        detail: 'This case has been cancelled and can no longer be unassigned.'
      })

      const after = await (await api.getCase(created.id)).json()
      expect(after).toMatchObject(closedByCaseworker)
      expect(after.timeline.map((entry) => entry.action)).toEqual([
        'state-changed',
        'assigned',
        'case-created'
      ])
    })
  })

  test.describe('accept', () => {
    test('accepts the case with no decision', async ({ api }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'accept', {})

      expect(response.status()).toBe(200)
      const accepted = await response.json()
      expect(accepted).toMatchObject({
        stateId: 'ACCEPTED',
        isTerminal: true,
        availableActions: [],
        ...closedByCaseworker
      })
      expect(accepted.timeline[0]).toMatchObject({
        action: 'state-changed',
        performedById: caseworker.id,
        performedByName: caseworker.name,
        details: {
          actionId: 'accept',
          fromStateId: 'SUBMITTED',
          toStateId: 'ACCEPTED',
          previousAssigneeId: caseworker.id,
          previousAssigneeName: caseworker.name
        }
      })
    })
  })

  test.describe('completing a case', () => {
    const actions = [
      { actionId: 'accept', body: {} },
      { actionId: 'cancel', body: { decision: { reason: CANCEL_REASON } } }
    ]
    for (const { actionId, body } of actions) {
      test(`${actionId} unassigns the case and records who closed it and when`, async ({
        api
      }) => {
        const created = await api.createAssignedCase()

        const response = await api.applyAction(created.id, actionId, body)

        expect(response.status()).toBe(200)
        const after = await (await api.getCase(created.id)).json()
        expect(after).toMatchObject({
          isTerminal: true,
          assignedToId: null,
          assignedToName: null,
          closedById: caseworker.id,
          closedByName: caseworker.name
        })
        expect(Date.parse(after.closedAt)).not.toBeNaN()
        expect(after.timeline[0]).toMatchObject({
          action: 'state-changed',
          details: {
            previousAssigneeId: caseworker.id,
            previousAssigneeName: caseworker.name
          }
        })
      })
    }
  })

  test.describe('when the completion event cannot be rendered', () => {
    // CSoC's completion event has {{actor.email}} and {{actor.name}}
    // placeholders, filled from the request's actorEmail and actorName. A
    // blank value counts as missing.
    const cases = ['actorEmail', 'actorName'].flatMap((field) => [
      { field, value: undefined, label: `without ${field}` },
      { field, value: '   ', label: `with a blank ${field}` }
    ])
    for (const { field, value, label } of cases) {
      const placeholder = field === 'actorEmail' ? 'actor.email' : 'actor.name'

      test(`refuses an action ${label} with 400 and leaves the case open`, async ({
        api
      }) => {
        const created = await api.createAssignedCase()

        const response = await api.applyAction(created.id, 'accept', {
          [field]: value
        })

        expect(response.status()).toBe(400)
        expect(await response.json()).toMatchObject({
          title: 'Invalid action',
          detail: `Event field '${placeholder}' has no value.`
        })
        const after = await (await api.getCase(created.id)).json()
        expect(after.stateId).toBe('SUBMITTED')
        expect(after.assignedToId).toBe(caseworker.id)
        expect(after.timeline.map((entry) => entry.action)).toEqual([
          'assigned',
          'case-created'
        ])
      })
    }
  })

  test.describe('actor fields', () => {
    test('rejects an actorName over 256 characters with 400', async ({
      api
    }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorName: 'a'.repeat(257)
      })

      expect(response.status()).toBe(400)
      expect((await response.json()).detail).toBe(
        'Actor name must be 256 characters or fewer.'
      )
    })

    test('rejects an actorEmail over 320 characters with 400', async ({
      api
    }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorEmail: `${'a'.repeat(310)}@example.com`
      })

      expect(response.status()).toBe(400)
      expect((await response.json()).detail).toBe(
        'Actor email must be 320 characters or fewer.'
      )
    })

    test('trims the actorName recorded on the timeline', async ({ api }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorName: `  ${caseworker.name}  `
      })

      expect(response.status()).toBe(200)
      expect((await response.json()).timeline[0].performedByName).toBe(
        caseworker.name
      )
    })

    // The actor's name used to travel in a header, which mangled characters
    // outside Latin-1. In the body it arrives intact.
    test('keeps a name outside Latin-1 intact', async ({ api }) => {
      const created = await api.createAssignedCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorName: '  Gwŷn Jones  ',
        actorEmail: '  gwyn@example.com  '
      })

      expect(response.status()).toBe(200)
      expect((await response.json()).timeline[0].performedByName).toBe(
        'Gwŷn Jones'
      )
    })
  })

  test('refuses a request body over 100 KB with 413', async ({ api }) => {
    const created = await api.createAssignedCase()

    const response = await api.applyAction(created.id, 'cancel', {
      decision: { reason: 'x'.repeat(101 * 1024) }
    })

    expect(response.status()).toBe(413)
    const after = await (await api.getCase(created.id)).json()
    expect(after.stateId).toBe('SUBMITTED')
  })

  test('rejects an action the case type does not declare with 400', async ({
    api
  }) => {
    const created = await api.createAssignedCase()

    const response = await api.applyAction(created.id, 'approve', {})

    expect(response.status()).toBe(400)
    expect((await response.json()).detail).toBe(
      "Action 'approve' is not declared by case type 'CSoC'."
    )
  })

  test('refuses an action on a concluded case with 409', async ({ api }) => {
    const created = await api.createCase({ initialState: 'ACCEPTED' })

    const response = await api.applyAction(created.id, 'cancel', {
      decision: { reason: CANCEL_REASON }
    })

    expect(response.status()).toBe(409)
    expect((await response.json()).title).toBe('Action not allowed')
  })

  test.describe('only the assignee can act', () => {
    test('refuses an action on an unassigned case with 409 and leaves it open', async ({
      api
    }) => {
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'accept', {})

      expect(response.status()).toBe(409)
      expect((await response.json()).title).toBe('Not assigned to caller')
      const after = await (await api.getCase(created.id)).json()
      expect(after).toMatchObject({ stateId: 'SUBMITTED', isTerminal: false })
      expect(after.timeline.map((entry) => entry.action)).toEqual([
        'case-created'
      ])
    })

    test('refuses an action on a case assigned to someone else with 409 and leaves it open', async ({
      api
    }) => {
      const created = await api.createAssignedCase(
        {},
        { user: otherCaseworker }
      )

      const response = await api.applyAction(created.id, 'cancel', {
        decision: { reason: CANCEL_REASON }
      })

      expect(response.status()).toBe(409)
      expect((await response.json()).title).toBe('Not assigned to caller')
      const after = await (await api.getCase(created.id)).json()
      expect(after).toMatchObject({
        stateId: 'SUBMITTED',
        isTerminal: false,
        assignedToId: otherCaseworker.id
      })
    })
  })

  test('returns 404 for a case that does not exist', async ({ api }) => {
    const response = await api.applyAction(
      '01JZZZZZZZZZZZZZZZZZZZZZZZ',
      'accept',
      {}
    )

    expect(response.status()).toBe(404)
  })

  test('returns 404 for a case in another nation', async ({ api }) => {
    const created = await api.createCase({ nation: 'WALES' })

    const response = await api.applyAction(created.id, 'accept', {})

    expect(response.status()).toBe(404)
  })
})
