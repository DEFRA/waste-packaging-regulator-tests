# seed

Cases for the stack, created the way CDP creates them. On every `up`, the `seed-submitted-declarations` service runs `publish.sh`, which publishes each file in `events/`, and in its `generated/` folder, to the `waste_obligations_analytics_events` SNS topic in floci. The intake processor picks each one up, reads the declaration from the waste-obligations stub, and creates the case in case management. A declaration that already has a case isn't duplicated.

Each event is the `submission.created` event Waste Obligations sends for a submitted declaration. A hand-written one is named after the declaration id, and a generated one after the organisation's reference.

Once those are published, the `seed-case-progress` service runs `progress.mjs`. It waits for intake to create England's bulk cases, listed in [`cases.mjs`](cases.mjs), then, through case management's API as Regulator Admin England, assigns them to that user, except the ones meant to stay unassigned, and accepts or cancels the ones meant to be completed. A case that's already assigned or completed is left alone.

## The dataset

The same ids run through the events here, the [WireMock stubs](../wiremock/README.md) and the users in [`../b2c-mock/users.json`](../b2c-mock/users.json). Change one and you'll need to change it everywhere.

| Type              | Nation           | Organisation id                        | Declaration id                                                                             | Reference | Companies House |
| ----------------- | ---------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ | --------- | --------------- |
| Direct producer   | England          | `b6ea1162-6a88-464d-b8b2-bbfe2ef6fb84` | `648f9017b20bf2614cda0c30` (and cancelled `c4e11ed0b20bf2614cda0c29` for resubmit history) | 100001    | 00000001        |
| Compliance scheme | England          | `159410b3-f28a-4b38-8902-2a7b057b1621` | `e4d436ee305151187162e41a` (and cancelled `d8e22af1b20bf2614cda0c31` for resubmit history) | 100002    | 00000002        |
| Direct producer   | Wales            | `6e8b9799-ba94-41b5-803c-aadca91d716a` | `a12e31ff4695eaf348764dc4`                                                                 | 100003    | 00000003        |
| Compliance scheme | Scotland         | `e6e054d7-46fe-499c-ac1d-114d852df7d5` | `d2033ba312a9d002c72cb7a0`                                                                 | 100004    | 00000004        |
| Direct producer   | Northern Ireland | `839e70a3-f6e6-45ff-9460-6d7374d62381` | none: hasn't submitted                                                                     | 100005    | 00000005        |

England also has 178 organisations that each submitted one declaration, named after their reference, such as `Example Producer England 100006 Ltd` and `Example Compliance Scheme England 100021`. The Companies House number is the reference's last digits, padded to eight. Their cases are:

| References      | Type              | Case                                                                      |
| --------------- | ----------------- | ------------------------------------------------------------------------- |
| 100006 – 100020 | Direct producer   | Accepted                                                                  |
| 100021 – 100035 | Compliance scheme | Accepted                                                                  |
| 100036 – 100050 | Direct producer   | Cancelled. **100036** is `CSoCCancelledAfterAcceptance`                   |
| 100051 – 100065 | Compliance scheme | Cancelled. **100051** is `CSoCCancelledAfterAcceptance`                   |
| 100066 – 100095 | Direct producer   | Assigned to Regulator Admin England                                       |
| 100096 – 100125 | Compliance scheme | Assigned to Regulator Admin England                                       |
| 100126 – 100154 | Direct producer   | Unassigned, as are 100001's. **100126** is `CSoCCancelledAfterAcceptance` |
| 100155 – 100183 | Compliance scheme | Unassigned, as are 100002's. **100155** is `CSoCCancelledAfterAcceptance` |

The accepted and cancelled cases were also assigned to Regulator Admin England first, so the Completed tab shows who actioned them.

**100036**, **100051**, **100126** and **100155** are not CSoC cases. Their declarations are Cancelled with an Accepted audit entry, and no submission event is published, so intake does not open a CSoC case. `progress.mjs` opens a `CSoCCancelledAfterAcceptance` case instead, already in `CANCELLED`. That type has no open state, so all four are terminal: **100036** and **100051** record Regulator Admin England as who closed them, and **100126** and **100155** stay unassigned.

**Example Producer England 100020 Ltd** is one of those accepted cases, and its organisation list also returns an earlier **Cancelled** declaration for 2026 (`priorCancelledDeclarationId` in `cases.mjs`, reason "Recycling obligations changed"). That declaration has no case. On the accepted case detail, Current year includes a **View submission** link to it.

Case management records them as accepted or cancelled when the seed ran, but the waste-obligations stubs say it happened a day after submission, so the two dates don't match.

These organisations aren't in the waste-obligations list stubs, which ignore paging, so the frontend's certificates-of-compliance tabs list only the original declarations.

Declaration ids are 24-character hex ObjectIds, as Waste Obligations issues them. Organisation ids are GUIDs.

## The generated organisations

The 178 organisations are listed in [`cases.mjs`](cases.mjs), with how far each case goes, but their stubs and events aren't committed. On every `up`, before the WireMocks start, the `seed-generate` service runs [`generate.mjs`](generate.mjs), which writes them into the stack's `generated-*` volumes: their stubs, mounted as each WireMock's `mappings/generated/`, and their events, mounted as `events/generated/` here. Those folders are in git only as mount points, each with just a `.gitignore`. `progress.mjs` reads `cases.mjs` too, so the two always agree.

Each organisation is a copy of the hand-written England direct producer or compliance scheme (100001 and 100002), so a change to those stubs carries over. Ids come from the reference, so every run writes the same ids.

To change how many cases each tab has, or which tab a range of references lands on, change `groups` at the top of `cases.mjs`. After changing either script or the stubs they copy, reset the stack from this folder's parent: `docker compose down --volumes && docker compose up -d --wait`. The running WireMocks only read their mappings at startup, and the cases already made would otherwise keep their old state.

The files are only in those volumes, not in your checkout, where the `generated/` folders stay empty. To see them, look in a container, e.g. `docker compose exec waste-obligations-wiremock ls /home/wiremock/mappings/generated`.

## Adding a declaration

1. Add its declaration, organisation and list entries to the [waste-obligations stub](../wiremock/README.md), and its organisation to the Account API and waste-organisations stubs.
2. Copy an event in `events/`, name it after the new declaration id, and give it a new `eventId`, and set `entityId` to `cdec_<declaration id>` and `after.organisation.id` to the organisation id. Only declarations the stub returns as Submitted become cases.
3. `docker compose up -d --wait` publishes it.
