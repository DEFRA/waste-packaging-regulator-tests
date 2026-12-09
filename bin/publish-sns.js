#!/usr/bin/env node
// Publishes a JSON message to an SNS topic.
//
//   npm run sns:publish -- --file msg.json [--topic <arn>]
//   npm run sns:publish -- --submission-created --org <uuid> --declaration <id> [--topic <arn>]
//
// The topic defaults to wasteObligationsAnalyticsTopicArn, and the endpoint to
// snsEndpoint, from .env.<ENVIRONMENT> (local by default).
/* eslint-disable no-console -- CLI output */
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import dotenv from 'dotenv'

dotenv.config({
  path: `.env.${process.env.ENVIRONMENT || 'local'}`,
  quiet: true
})

const { publishJson } = await import('../utils/sns.js')
const { publishSubmissionCreated } = await import('../utils/intake-events.js')

const { values } = parseArgs({
  options: {
    file: { type: 'string' },
    topic: { type: 'string' },
    'submission-created': { type: 'boolean' },
    org: { type: 'string' },
    declaration: { type: 'string' }
  }
})

const topicArn = values.topic || process.env.wasteObligationsAnalyticsTopicArn

try {
  if (values['submission-created']) {
    const { messageId, event } = await publishSubmissionCreated({
      topicArn,
      organisationId: values.org,
      declarationId: values.declaration
    })
    console.log(`Published ${messageId} to ${topicArn}`)
    console.log(JSON.stringify(event, null, 2))
  } else if (values.file) {
    const message = await readFile(values.file, 'utf8')
    const messageId = await publishJson({ topicArn, message })
    console.log(`Published ${messageId} to ${topicArn}`)
    console.log(message.trim())
  } else {
    console.error(
      'Usage: npm run sns:publish -- --file <msg.json> [--topic <arn>]\n' +
        '       npm run sns:publish -- --submission-created --org <uuid> --declaration <id> [--topic <arn>]'
    )
    process.exitCode = 2
  }
} catch (error) {
  console.error(`Failed to publish: ${error.message}`)
  process.exitCode = 1
}
