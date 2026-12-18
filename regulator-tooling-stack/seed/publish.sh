#!/bin/sh
set -eu

# Publishes each event as Waste Obligations would when a declaration is submitted. The intake processor reads the
# declaration from the waste-obligations stub and creates its case; a case already created is replayed, not duplicated.
for event in /seed/events/*.json /seed/events/*/*.json; do
    aws sns publish \
        --topic-arn arn:aws:sns:eu-west-2:000000000000:waste_obligations_analytics_events \
        --message "file://$event" > /dev/null
    echo "Published $(basename "$event")"
done
