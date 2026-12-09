import { SNSClient, PublishCommand } from '@aws-sdk/client-sns'
import { NodeHttpHandler } from '@smithy/node-http-handler'
import { HttpsProxyAgent } from 'https-proxy-agent'

// SNS rejects messages over 256 KB (the case management service checks the
// same limit before it publishes).
const MAX_MESSAGE_BYTES = 256 * 1024

const envValue = (name) => process.env[name]?.trim() || undefined

// Locally (and on GitHub) snsEndpoint points at localstack, which accepts any
// credentials. In the CDP test container it's blank: the SDK uses the task
// role, and every outbound request has to go through the egress proxy, which
// the AWS SDK doesn't pick up from HTTPS_PROXY by itself.
export function snsClient() {
  const endpoint = envValue('snsEndpoint')
  const proxy = envValue('HTTPS_PROXY') || envValue('HTTP_PROXY')
  const agent = !endpoint && proxy ? new HttpsProxyAgent(proxy) : undefined

  return new SNSClient({
    region: envValue('AWS_REGION') || 'eu-west-2',
    ...(endpoint
      ? {
          endpoint,
          credentials: { accessKeyId: 'test', secretAccessKey: 'test' }
        }
      : {}),
    ...(agent
      ? {
          requestHandler: new NodeHttpHandler({
            httpAgent: agent,
            httpsAgent: agent
          })
        }
      : {})
  })
}

/**
 * Publishes a JSON message to an SNS topic.
 *
 * @param {object} options
 * @param {string} options.topicArn - the topic to publish to
 * @param {object|string} options.message - an object, or a string of JSON
 * @param {Record<string, string>} [options.attributes] - extra String message attributes
 * @param {SNSClient} [options.client] - defaults to snsClient()
 * @returns {Promise<string>} the MessageId SNS assigned
 */
export async function publishJson({
  topicArn,
  message,
  attributes = {},
  client = snsClient()
}) {
  if (!topicArn?.trim()) {
    throw new Error(
      'No SNS topic ARN: pass one, or set it in .env.<ENVIRONMENT>'
    )
  }

  let body
  if (typeof message === 'string') {
    try {
      JSON.parse(message)
    } catch (error) {
      throw new Error(`Message is not valid JSON: ${error.message}`)
    }
    body = message
  } else {
    body = JSON.stringify(message)
  }

  const size = Buffer.byteLength(body, 'utf8')
  if (size > MAX_MESSAGE_BYTES) {
    throw new Error(
      `Message is ${size} bytes; SNS allows at most ${MAX_MESSAGE_BYTES}`
    )
  }

  const messageAttributes = Object.fromEntries(
    Object.entries({ 'Content-Type': 'application/json', ...attributes }).map(
      ([name, value]) => [name, { DataType: 'String', StringValue: value }]
    )
  )

  const { MessageId } = await client.send(
    new PublishCommand({
      TopicArn: topicArn.trim(),
      Message: body,
      MessageAttributes: messageAttributes
    })
  )
  return MessageId
}
