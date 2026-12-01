import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import { caseworker } from './client.js'

const CANCEL_REASON = 'Test cancellation.'

// cancel-case.yml. Concluding a case no longer calls the source system back:
// the service renders the case's completionEvent and publishes it to SNS
// asynchronously, so these tests check the case and its timeline, and that a
// completion event that can't be rendered refuses the action.
test.describe('Apply action (POST /cases/{id}/actions/{actionId})', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)

  test.describe('cancel', () => {
    test('cancels the case and records the decision', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'cancel', {
        decision: { reason: CANCEL_REASON }
      })

      expect(response.status()).toBe(200)
      const cancelled = await response.json()
      expect(cancelled).toMatchObject({
        stateId: 'CANCELLED',
        isTerminal: true,
        availableActions: [],
        decision: { reason: CANCEL_REASON }
      })
      expect(cancelled.timeline[0]).toMatchObject({
        action: 'state-changed',
        performedById: caseworker.id,
        performedByName: caseworker.name,
        stateId: 'CANCELLED',
        details: {
          actionId: 'cancel',
          fromStateId: 'SUBMITTED',
          toStateId: 'CANCELLED',
          'decision.reason': CANCEL_REASON
        }
      })
    })

    test('rejects a cancel without a reason with 400', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'cancel', {
        decision: { reason: ' ' }
      })

      expect(response.status()).toBe(400)
      expect(await response.json()).toMatchObject({
        title: 'Invalid action',
        detail: "Action 'cancel' requires decision field 'reason'."
      })
    })
  })

  test.describe('accept', () => {
    test('accepts the case with no decision', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'accept', {})

      expect(response.status()).toBe(200)
      const accepted = await response.json()
      expect(accepted).toMatchObject({
        stateId: 'ACCEPTED',
        isTerminal: true,
        availableActions: []
      })
      expect(accepted.timeline[0]).toMatchObject({
        action: 'state-changed',
        performedById: caseworker.id,
        performedByName: caseworker.name,
        details: {
          actionId: 'accept',
          fromStateId: 'SUBMITTED',
          toStateId: 'ACCEPTED'
        }
      })
    })
  })

  test.describe('when the completion event cannot be rendered', () => {
    // CSoC's completion event has {{actor.email}} and {{actor.name}}
    // placeholders, filled from the request's actorEmail and actorName.
    for (const field of ['actorEmail', 'actorName']) {
      const placeholder = field === 'actorEmail' ? 'actor.email' : 'actor.name'

      test(`refuses an action without ${field} with 400 and leaves the case open`, async ({
        api
      }) => {
        const created = await api.createCase()

        const response = await api.applyAction(created.id, 'accept', {
          [field]: undefined
        })

        expect(response.status()).toBe(400)
        expect(await response.json()).toMatchObject({
          title: 'Invalid action',
          detail: `Event field '${placeholder}' has no value.`
        })
        const after = await (await api.getCase(created.id)).json()
        expect(after.stateId).toBe('SUBMITTED')
        expect(after.timeline.map((entry) => entry.action)).toEqual([
          'case-created'
        ])
      })
    }
  })

  test.describe('actor fields', () => {
    test('rejects an actorName over 256 characters with 400', async ({
      api
    }) => {
      const created = await api.createCase()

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
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorEmail: `${'a'.repeat(310)}@example.com`
      })

      expect(response.status()).toBe(400)
      expect((await response.json()).detail).toBe(
        'Actor email must be 320 characters or fewer.'
      )
    })

    test('trims the actorName recorded on the timeline', async ({ api }) => {
      const created = await api.createCase()

      const response = await api.applyAction(created.id, 'accept', {
        actorName: `  ${caseworker.name}  `
      })

      expect(response.status()).toBe(200)
      expect((await response.json()).timeline[0].performedByName).toBe(
        caseworker.name
      )
    })
  })

  test('rejects an action the case type does not declare with 400', async ({
    api
  }) => {
    const created = await api.createCase()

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
