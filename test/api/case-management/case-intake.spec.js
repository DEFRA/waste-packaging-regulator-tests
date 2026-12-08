import { randomBytes, randomUUID } from 'node:crypto'
import {
  test,
  expect,
  sharedEnvironment,
  CHANGES_SHARED_DATA
} from './fixtures.js'
import { CASE_INTAKE_CLIENT_ID, CSOC_COMPLETION_EVENT, randomOrgId } from './client.js'
import { publishSubmissionCreated } from '../../../utils/intake-events.js'

// End to end through case intake: publish a Waste Obligations
// submission.created event to SNS, and waste-case-intake-processor (reading
// the topic's queue) reads the declaration from Waste Obligations and creates
// the case here. Locally and on GitHub, compose.yml runs the processor, and a
// WireMock stub (docker/wiremock/case-intake) stands in for Waste Obligations,
// returning a Submitted declaration for any organisation and declaration id,
// with the organisation named "Regulator Tests Packaging Ltd <organisation id>".
const INTAKE_TIMEOUT = 60_000

test.describe('Case intake (SNS event → waste-case-intake-processor)', () => {
  test.skip(sharedEnvironment, CHANGES_SHARED_DATA)
  test.skip(
    !process.env.wasteObligationsAnalyticsTopicArn?.trim(),
    'wasteObligationsAnalyticsTopicArn is not set for this ENVIRONMENT'
  )

  test('creates a CSoC case from a submission.created event', async ({
    api
  }) => {
    // A fresh organisation, so listing its cases finds only this one, and a
    // declaration id in Waste Obligations' format (24 hex characters). The
    // organisation id must be a UUID: Waste Obligations' ids are, and the
    // processor drops an event whose organisation id isn't one
    // (missing-organisation-id).
    const organisationId = randomUUID()
    const declarationId = randomBytes(12).toString('hex')

    await publishSubmissionCreated({ organisationId, declarationId })

    let listed
    await expect
      .poll(
        async () => {
          const response = await api.listCases({ orgId: organisationId })
          listed = (await response.json()).items ?? []
          return listed.length
        },
        {
          message: `no case for organisation ${organisationId} — is waste-case-intake-processor running?`,
          timeout: INTAKE_TIMEOUT,
          intervals: [1_000]
        }
      )
      .toBe(1)
    const caseId = listed[0].id

    const response = await api.getCase(caseId)
    expect(response.status()).toBe(200)
    const created = await response.json()
    expect(created).toMatchObject({
      caseType: 'CSoC',
      stateId: 'SUBMITTED',
      isTerminal: false,
      submittedBy: CASE_INTAKE_CLIENT_ID,
      sourceSystemId: declarationId,
      orgId: organisationId,
      nation: 'ENGLAND',
      producerType: 'DIRECT_PRODUCER',
      completionEvent: CSOC_COMPLETION_EVENT,
      displayData: {
        organisationName: {
          // The stub names the organisation after its id.
          value: `Regulator Tests Packaging Ltd ${organisationId}`,
          type: 'string'
        },
        percentageMet: { value: '87.5', type: 'number' },
        dateSubmitted: {
          value: expect.stringMatching(/^2026-03-31T10:15:00/),
          type: 'date'
        }
      }
    })
    expect(created.timeline).toHaveLength(1)
    expect(created.timeline[0]).toMatchObject({
      action: 'case-created',
      performedById: `service:${CASE_INTAKE_CLIENT_ID}`,
      details: { source: 'waste-obligations' }
    })
  })
})
