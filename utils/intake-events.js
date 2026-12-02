import { randomUUID } from 'node:crypto'
import { publishJson } from './sns.js'

// waste-case-intake-processor reads Waste Obligations analytics events from
// its queue, which is subscribed to the waste_obligations_analytics_events
// topic with raw message delivery. It only processes an event when:
//   - eventId and entityId are strings
//   - entity is 'compliance_declaration' and eventType is a handled type
//     (submission.created by default)
//   - schemaVersion is compliance_declaration_v<major.minor>, 1.0 or later
// It then reads the declaration from Waste Obligations using
// after.organisation.id and the declaration id, and creates a case only if
// that declaration exists and is Submitted.
export const SUBMISSION_CREATED = 'submission.created'

export function submissionCreatedEvent({
  organisationId,
  declarationId,
  eventId = randomUUID(),
  schemaVersion = 'compliance_declaration_v1.3',
  correlationId = 'regulator-tests',
  version = 1
}) {
  if (!organisationId || !declarationId) {
    throw new Error('organisationId and declarationId are required')
  }
  return {
    eventId,
    entity: 'compliance_declaration',
    entityId: `cdec_${declarationId}`,
    eventType: SUBMISSION_CREATED,
    schemaVersion,
    version,
    correlationId,
    after: { organisation: { id: organisationId } }
  }
}

/**
 * Publishes a submission.created event for case intake.
 *
 * @returns {Promise<{ messageId: string, event: object }>}
 */
export async function publishSubmissionCreated({
  topicArn = process.env.wasteObligationsAnalyticsTopicArn,
  ...eventOptions
}) {
  const event = submissionCreatedEvent(eventOptions)
  const messageId = await publishJson({
    topicArn,
    message: event,
    attributes: { entity: event.entity, eventType: event.eventType }
  })
  return { messageId, event }
}
