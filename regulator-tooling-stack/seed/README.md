# seed

Cases for the stack, created the way CDP creates them. On every `up`, the `seed-submitted-declarations` service runs `publish.sh`, which publishes each file in `events/` to the `waste_obligations_analytics_events` SNS topic in floci. The intake processor picks each one up, reads the declaration from the waste-obligations stub, and creates the case in case management. A declaration that already has a case isn't duplicated.

Each event is the `submission.created` event Waste Obligations sends for a submitted declaration. The file is named after the declaration id.

## The dataset

The same ids run through the events here, the [WireMock stubs](../wiremock/README.md) and the users in [`../b2c-mock/users.json`](../b2c-mock/users.json). Change one and you'll need to change it everywhere.

| Type              | Nation           | Organisation id                        | Declaration id             | Reference | Companies House |
| ----------------- | ---------------- | -------------------------------------- | -------------------------- | --------- | --------------- |
| Direct producer   | England          | `b6ea1162-6a88-464d-b8b2-bbfe2ef6fb84` | `648f9017b20bf2614cda0c30` | 100001    | 00000001        |
| Compliance scheme | England          | `159410b3-f28a-4b38-8902-2a7b057b1621` | `e4d436ee305151187162e41a` | 100002    | 00000002        |
| Direct producer   | Wales            | `6e8b9799-ba94-41b5-803c-aadca91d716a` | `a12e31ff4695eaf348764dc4` | 100003    | 00000003        |
| Compliance scheme | Scotland         | `e6e054d7-46fe-499c-ac1d-114d852df7d5` | `d2033ba312a9d002c72cb7a0` | 100004    | 00000004        |
| Direct producer   | Northern Ireland | `839e70a3-f6e6-45ff-9460-6d7374d62381` | none: hasn't submitted     | 100005    | 00000005        |

Declaration ids are 24-character hex ObjectIds, as Waste Obligations issues them. Organisation ids are GUIDs.

## Adding a declaration

1. Add its declaration, organisation and list entries to the [waste-obligations stub](../wiremock/README.md), and its organisation to the Account API and waste-organisations stubs.
2. Copy an event in `events/`, name it after the new declaration id, and give it a new `eventId`, and set `entityId` to `cdec_<declaration id>` and `after.organisation.id` to the organisation id. Only declarations the stub returns as Submitted become cases.
3. `docker compose up -d --wait` publishes it.
