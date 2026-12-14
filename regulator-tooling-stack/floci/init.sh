#!/bin/sh
set -eu

# A queue subscribed to a topic with raw delivery, a policy letting the topic send to it, and a dead-letter queue.
subscribe_queue() {
    topic_arn="$1"
    queue_name="$2"
    dead_letter_queue_name="$3"
    max_receive_count="$4"

    dead_letter_queue_url="$(aws sqs create-queue --queue-name "$dead_letter_queue_name" --query QueueUrl --output text)"
    dead_letter_queue_arn="$(aws sqs get-queue-attributes --queue-url "$dead_letter_queue_url" --attribute-names QueueArn --query Attributes.QueueArn --output text)"

    queue_url="$(aws sqs create-queue --queue-name "$queue_name" --query QueueUrl --output text)"
    queue_arn="$(aws sqs get-queue-attributes --queue-url "$queue_url" --attribute-names QueueArn --query Attributes.QueueArn --output text)"

    cat > /tmp/queue-attributes.json <<EOF
{
  "Policy": "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":\"*\",\"Action\":\"sqs:SendMessage\",\"Resource\":\"$queue_arn\",\"Condition\":{\"ArnEquals\":{\"aws:SourceArn\":\"$topic_arn\"}}}]}",
  "RedrivePolicy": "{\"deadLetterTargetArn\":\"$dead_letter_queue_arn\",\"maxReceiveCount\":\"$max_receive_count\"}"
}
EOF
    aws sqs set-queue-attributes --queue-url "$queue_url" --attributes file:///tmp/queue-attributes.json

    aws sns subscribe \
        --topic-arn "$topic_arn" \
        --protocol sqs \
        --notification-endpoint "$queue_arn" \
        --attributes RawMessageDelivery=true > /dev/null

    echo "Ready: $queue_name is subscribed to $topic_arn (dead-letter queue: $dead_letter_queue_name)"
}

# Published by Waste Obligations (another team); seed/publish.sh stands in for it here.
waste_obligations_topic_arn="$(aws sns create-topic --name waste_obligations_analytics_events --query TopicArn --output text)"
subscribe_queue "$waste_obligations_topic_arn" \
    waste_case_intake_csoc_analytics_events_queue \
    waste_case_intake_csoc_analytics_events_dlq \
    5

aws sns create-topic --name waste_regulator_case_management_analytics_events > /dev/null

completion_topic_arn="$(aws sns create-topic --name waste_regulator_case_management_completion_events --query TopicArn --output text)"
subscribe_queue "$completion_topic_arn" \
    waste_regulator_test_stub_completion_events_queue \
    waste_regulator_test_stub_completion_events_queue-deadletter \
    3
