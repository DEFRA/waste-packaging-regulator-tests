# wiremock

Stubs for the other teams' services that the regulator-tooling services call or link to. Each folder is mounted as the `/home/wiremock` of its own WireMock container in `compose.yml`, which also answers on the service's CDP hostname as a network alias (except epr-regulator-service, which only the browser visits), so the services are configured as they are in CDP.

| Folder                   | Stands in for                    | Hostname                           | Called by                                                                                 |
| ------------------------ | -------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| `account-api/`           | epr-backend-account-microservice | `epr-backend-account-microservice` | both frontends                                                                            |
| `waste-obligations/`     | waste-obligations                | `waste-obligations`                | packaging frontend; intake processor (HTTPS)                                              |
| `waste-organisations/`   | waste-organisations              | `waste-organisations`              | packaging frontend                                                                        |
| `epr-regulator-service/` | epr-regulator-service (Azure)    | `localhost:7154`, for the browser  | nobody: the dashboard only links to it; see [its README](epr-regulator-service/README.md) |

There's one WireMock per API rather than one shared, because waste-obligations and waste-organisations both serve `/organisations/{id}…` paths.

## How the stubs behave

- Each response is a fixed file: no templating and no state. A `PATCH` to a declaration answers 200 and changes nothing; case management holds the cases' state.
- waste-obligations and waste-organisations match the callers' Basic credentials as well as the path, as the APIs in CDP check them. Anything that doesn't match gets `unauthorised.json`'s 401, so a wrong path and wrong credentials look the same: check both.
- The Account API stub has no auth (`ACCOUNT_API_AUTH_MODE: none`). An unknown user gets WireMock's 404; the organisation lookups fall back to empty results.
- waste-obligations' lists are filtered by `country` only (`GB-ENG`, `GB-WLS`, `GB-SCT`, `GB-NIR`), from the signed-in regulator's nation. Every other query parameter is ignored, except on England's `GET /compliance-declarations` when the frontend sends `status` (`Submitted`, `Accepted`, or `Submitted,Accepted,Cancelled` for search). Those serve the hand-written cancel-and-resubmit stories for references **100001** and **100002**; see the [stack README](../README.md).
- Mapping files are named after what they match, with the id in the name, e.g. `declaration-<declaration id>.json`. Big bodies are in `__files/`; small ones are inline.
- `mappings/generated/` is where the stack mounts the bulk England organisations, which [`../seed/generate.mjs`](../seed/generate.mjs) writes on every `up`: the folder is in git only as the mount point. Each file there is one organisation's mappings, named after its reference, with every body inline. WireMock reads the subfolder and the `mappings` array in each file.
- A generated declaration whose case the seed accepts or cancels has two GET mappings, told apart by the caller's credentials. The intake processor gets the declaration as submitted, which is what intake needs to create its case, and the frontend gets it as it is now, Accepted or Cancelled.

The organisation, declaration and user ids are shared with the seed events and the B2C mock's users: see the dataset in [`../seed/README.md`](../seed/README.md).

## Changing a stub

The mappings are mounted read-only and loaded at startup, so after editing restart the container, e.g. `docker compose restart waste-obligations-wiremock`. To see what a stub received and whether it matched, look at its requests journal, e.g. `docker compose exec waste-obligations-wiremock curl -s localhost:8080/__admin/requests`.
