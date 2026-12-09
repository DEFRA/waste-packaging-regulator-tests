#!/bin/bash
# Case intake: the Waste Obligations analytics topic, and the
# waste-case-intake-processor queue subscribed to it with raw message delivery
# (as in that service's own compose). Messages published with
# `npm run sns:publish` land on the queue, where you can read them back.
set -e

ENDPOINT="${LOCALSTACK_URL:-http://localhost:4566}"
# The env files use eu-west-2, so the topic ARN must be in that region too.
REGION=eu-west-2
TOPIC=waste_obligations_analytics_events
QUEUE=waste_case_intake_csoc_analytics_events_queue

topic_arn=$(awslocal --endpoint-url="$ENDPOINT" --region "$REGION" sns create-topic \
  --name "$TOPIC" --query TopicArn --output text)
queue_url=$(awslocal --endpoint-url="$ENDPOINT" --region "$REGION" sqs create-queue \
  --queue-name "$QUEUE" --query QueueUrl --output text)
queue_arn=$(awslocal --endpoint-url="$ENDPOINT" --region "$REGION" sqs get-queue-attributes \
  --queue-url "$queue_url" --attribute-names QueueArn --query Attributes.QueueArn --output text)

awslocal --endpoint-url="$ENDPOINT" --region "$REGION" sns subscribe \
  --topic-arn "$topic_arn" --protocol sqs --notification-endpoint "$queue_arn" \
  --attributes RawMessageDelivery=true >/dev/null

echo "case intake: $topic_arn -> $queue_arn (raw message delivery)"
