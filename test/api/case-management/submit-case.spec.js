import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import {
  CASE_INTAKE_CLIENT_ID,
  CSOC_COMPLETION_EVENT,
  caseSubmission,
  caseworker,
  randomOrgId
} from './client.js'

// submit-case.yml
test.describe('Submit case (POST /cases)', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)

  test('creates a CSoC case in the SUBMITTED state', async ({ api }) => {
    const submission = caseSubmission()
    const response = await api.submitCase(submission)

    expect(response.status()).toBe(201)
    const created = await response.json()
    expect(response.headers().location).toMatch(
      new RegExp(`/cases/${created.id}$`)
    )
    expect(created).toMatchObject({
      id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
      caseType: 'CSoC',
      stateId: 'SUBMITTED',
      isTerminal: false,
      submittedBy: CASE_INTAKE_CLIENT_ID,
      templateVersion: 'v1',
      sourceSystemId: submission.sourceSystemId,
      completionEvent: CSOC_COMPLETION_EVENT,
      nation: submission.nation,
      orgId: submission.orgId,
      producerType: submission.producerType,
      decision: null,
      assignedToId: null
    })
    expect(created.availableActions.map((a) => a.actionId)).toEqual([
      'accept',
      'cancel'
    ])
    expect(created.timeline).toHaveLength(1)
    expect(created.timeline[0]).toMatchObject({
      action: 'case-created',
      performedById: `service:${CASE_INTAKE_CLIENT_ID}`,
      stateId: 'SUBMITTED'
    })
  })

  test('returns the existing case with 200 when the submission is resent', async ({
    api
  }) => {
    const submission = caseSubmission()
    const first = await api.submitCase(submission)
    expect(first.status()).toBe(201)

    const replay = await api.submitCase(submission)

    expect(replay.status()).toBe(200)
    expect(replay.headers()['x-idempotent-replay']).toBe('true')
    expect((await replay.json()).id).toBe((await first.json()).id)
  })

  test('keeps displayData and source as submitted', async ({ api }) => {
    const displayData = {
      organisationName: { value: 'Test Producer Ltd', type: 'string' },
      obligationYear: { value: '2026', type: 'number' }
    }

    const response = await api.submitCase(
      caseSubmission({ displayData, source: 'api-tests' })
    )

    expect(response.status()).toBe(201)
    const created = await response.json()
    expect(created.displayData).toEqual(displayData)
    expect(created.timeline[0].details.source).toBe('api-tests')
  })

  test('creates a case with every optional field set', async ({ api }) => {
    // Required fields from caseSubmission(), plus every optional one, with the
    // kind of data waste-case-intake-processor sends for a compliance
    // declaration.
    // A different organisation each run, named after its id so the case is
    // easy to find, e.g. 'Packaging Ltd 482913'.
    const orgId = randomOrgId()
    const submission = caseSubmission({
      orgId,
      producerType: 'DIRECT_PRODUCER',
      initialState: 'SUBMITTED',
      createdAt: '2026-03-31T10:15:00Z',
      source: 'waste-obligations',
      displayData: {
        organisationName: { value: `Packaging Ltd ${orgId}`, type: 'string' },
        percentageMet: { value: '87.5', type: 'number' },
        dateSubmitted: { value: '2026-03-31T10:15:00Z', type: 'date' }
      }
    })
    const response = await api.submitCase(submission)

    expect(response.status()).toBe(201)
    const created = await response.json()
    const expected = {
      caseType: 'CSoC',
      stateId: 'SUBMITTED',
      isTerminal: false,
      sourceSystemId: submission.sourceSystemId,
      completionEvent: CSOC_COMPLETION_EVENT,
      nation: submission.nation,
      orgId: submission.orgId,
      producerType: 'DIRECT_PRODUCER',
      submittedAt: '2026-03-31T10:15:00Z',
      displayData: submission.displayData
    }
    expect(created).toMatchObject(expected)
    expect(created.timeline).toHaveLength(1)
    expect(created.timeline[0]).toMatchObject({
      action: 'case-created',
      stateId: 'SUBMITTED',
      details: { source: 'waste-obligations' }
    })

    // And it reads back the same.
    const read = await api.getCase(created.id)
    expect(read.status()).toBe(200)
    expect(await read.json()).toMatchObject(expected)
  })

  test('starts a bulk-loaded case in the given initialState', async ({
    api
  }) => {
    const createdAt = '2025-01-15T09:30:00Z'

    const response = await api.submitCase(
      caseSubmission({ initialState: 'ACCEPTED', createdAt })
    )

    expect(response.status()).toBe(201)
    const created = await response.json()
    expect(created).toMatchObject({ stateId: 'ACCEPTED', isTerminal: true })
    expect(created.submittedAt).toBe('2025-01-15T09:30:00Z')
    expect(created.availableActions).toEqual([])
    expect(created).toMatchObject({
      closedById: null,
      closedByName: null,
      closedAt: null
    })
  })

  // submit-closed-case.yml (AMCR-757): a bulk-loaded closed case keeps who
  // closed it and when in the source system.
  test('keeps who closed a bulk-loaded cancelled case and when', async ({
    api
  }) => {
    const closure = {
      closedById: caseworker.id,
      closedByName: caseworker.name,
      closedAt: '2025-03-10T09:15:00Z'
    }

    const response = await api.submitCase(
      caseSubmission({
        initialState: 'CANCELLED',
        createdAt: '2025-01-20T09:00:00Z',
        ...closure
      })
    )

    expect(response.status()).toBe(201)
    const created = await response.json()
    const expected = {
      stateId: 'CANCELLED',
      isTerminal: true,
      submittedAt: '2025-01-20T09:00:00Z',
      assignedToId: null,
      ...closure
    }
    expect(created).toMatchObject(expected)
    expect(await (await api.getCase(created.id)).json()).toMatchObject(expected)
  })

  test('treats a blank closedById as missing', async ({ api }) => {
    const response = await api.submitCase(
      caseSubmission({
        initialState: 'CANCELLED',
        closedById: '   ',
        closedByName: caseworker.name
      })
    )

    expect(response.status()).toBe(201)
    expect(await response.json()).toMatchObject({
      closedById: null,
      closedByName: caseworker.name,
      closedAt: null
    })
  })

  const invalidSubmissions = [
    {
      name: 'missing caseType',
      overrides: { caseType: '' },
      title: 'Invalid request',
      detail: "'caseType' is required and must be a non-empty string."
    },
    {
      name: 'unknown caseType',
      overrides: { caseType: 'NotACaseType' },
      title: 'Unknown case type',
      detail: "No case type is registered with id 'NotACaseType'."
    },
    {
      name: 'missing sourceSystemId',
      overrides: { sourceSystemId: ' ' },
      detail: "'sourceSystemId' is required and must be a non-empty string."
    },
    {
      name: 'missing completionEvent',
      overrides: { completionEvent: undefined },
      detail: "'completionEvent' is required."
    },
    {
      name: 'blank completionEvent.eventType',
      overrides: {
        completionEvent: { ...CSOC_COMPLETION_EVENT, eventType: ' ' }
      },
      detail:
        "'completionEvent.eventType' is required and must be a non-empty string."
    },
    {
      name: 'completionEvent.payload that is not an object',
      overrides: {
        completionEvent: { ...CSOC_COMPLETION_EVENT, payload: 'Accepted' }
      },
      detail: "'completionEvent.payload' must be a JSON object."
    },
    {
      name: 'unknown nation',
      overrides: { nation: 'FRANCE' },
      detail: /^'nation' must be one of /
    },
    {
      name: 'missing orgId',
      overrides: { orgId: '' },
      detail: "'orgId' is required and must be a non-empty string."
    },
    {
      name: 'initialState not in the case type',
      overrides: { initialState: 'NOT_A_STATE' },
      detail: "'initialState' must be a state of case type 'CSoC'."
    },
    {
      name: 'closure fields on a case that starts open',
      overrides: {
        closedById: caseworker.id,
        closedByName: caseworker.name,
        closedAt: '2025-03-10T09:15:00Z'
      },
      detail:
        "'closedById', 'closedByName' and 'closedAt' are only accepted for a case that starts in a terminal state."
    },
    {
      name: 'a closedByName over 256 characters',
      overrides: { initialState: 'CANCELLED', closedByName: 'a'.repeat(257) },
      detail: "'closedByName' must be 256 characters or fewer."
    },
    {
      // Rejected while the body is read, so there is no detail.
      name: 'a closedAt that is not a date-time',
      overrides: { initialState: 'CANCELLED', closedAt: 'not a date' },
      title: 'Bad Request',
      detail: undefined
    },
    {
      name: 'malformed displayData',
      overrides: { displayData: { organisationName: { value: 'x' } } },
      detail: /^'displayData\.organisationName' must be /
    }
  ]

  for (const { name, overrides, title, detail } of invalidSubmissions) {
    test(`rejects a submission with ${name} with 400`, async ({ api }) => {
      const response = await api.submitCase(caseSubmission(overrides))

      expect(response.status()).toBe(400)
      const problem = await response.json()
      expect(problem.title).toBe(title ?? 'Invalid request')
      if (detail === undefined) {
        expect(problem).not.toHaveProperty('detail')
      } else {
        expect(problem.detail).toMatch(detail)
      }
    })
  }
})
