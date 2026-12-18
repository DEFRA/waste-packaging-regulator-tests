# regulator-tooling-stack

The regulator-tooling team's CDP services, run together locally, with every service owned by another team, and Azure, mocked at the network edge.

It sits alongside two other stacks:

- [epr-local-environment](https://github.com/DEFRA/epr-local-environment) runs the whole EPR estate.
- This repo's root [`compose.yml`](../compose.yml) is what the journey-test workflows run. Its frontend runs with its in-process mocks (`MOCK_API`, `MOCK_AUTH`).

This stack checks that the team's services work with each other, with the edges stubbed. The stubs record what the services expect from the other teams' APIs. Nothing at the root of this repo uses this folder.

## What runs

| Service                         | Runs as         | Its other-team and Azure dependencies here                                      |
| ------------------------------- | --------------- | ------------------------------------------------------------------------------- |
| waste-packaging-regulators-fe   | published image | b2c-mock; WireMocks for the Account API, waste-obligations, waste-organisations |
| waste-regulator-dashboard-fe    | published image | b2c-mock; Account API WireMock; placeholder for epr-regulator-service           |
| regulators-waste-proxy          | published image | —                                                                               |
| waste-regulator-case-management | published image | floci (SNS)                                                                     |
| waste-case-intake-processor     | published image | waste-obligations WireMock (HTTPS); floci (SQS)                                 |
| waste-regulator-test-stub       | published image | floci (SQS)                                                                     |

The WireMocks answer on the services' CDP hostnames (`waste-obligations`, `waste-organisations`, `epr-backend-account-microservice`). Their mappings are in [`wiremock/`](wiremock/). The Account API stub answers WireMock's 404 to a request it has no mapping for. The waste-obligations and waste-organisations stubs answer 401 instead, whether the path or the Basic credentials didn't match.

## Start, stop, reset

From this folder:

```sh
docker compose up -d --wait
```

```sh
docker compose down                     # stop, keeping the data
docker compose down --volumes           # stop and delete the data; the next up seeds again
```

To reset the data and seed it again, for example after changing the [seed data](#seed-data) or the stubs:

```sh
docker compose down --volumes && docker compose up -d --wait
```

The host ports are 3000, 4566, 6379, 7154, 8005, 8020, 8022, 8024, 8080, 8443 and 27017. Most are the same as in epr-local-environment and the root `compose.yml`, so run one stack at a time.

With [`compose.host-npm-dev.yml`](compose.host-npm-dev.yml), WireMocks also publish **8003**, **8006** and **8007** (the epr-local-environment API ports). Do not run both stacks at once.

### Host `npm run dev` behind the proxy

To work on [waste-packaging-regulators-fe](https://github.com/DEFRA/waste-packaging-regulators-fe) from source while using this stack's WireMock seed data, B2C mock and case management — but still browse at **https://localhost:3000** like CDP:

```sh
docker compose -f compose.yml -f compose.host-npm-dev.yml up -d --wait
```

That skips the packaged `waste-packaging-regulators-fe` container and points `regulators-waste-proxy` at `http://host.docker.internal:3010/` (override with `TOOLING_STACK_HOST_FE_PORT`).

In the frontend clone, run `npm run dev:tooling-stack` (writes `.env` with API URLs and `TRUSTSTORE_EPR_LOCAL_ROOT_CA` for the mock B2C cert), or copy `.env.tooling-stack.example` to `.env` and run `npm run setup:tooling-stack-env` then `npm run dev`. Open <https://localhost:3000/certificates-of-compliance/> and sign in via the mock at <https://localhost:8443>.

After changing `b2c-mock/Program.cs`, rebuild the mock: `docker compose build b2c-mock && docker compose up -d b2c-mock`.

[Dozzle](https://dozzle.dev/) at <http://localhost:8080> shows the live logs of this stack's containers.

Each service image is pulled on every `up`. To pin a tag, set its variable in the environment or in a `.env` file here, for example `WASTE_PACKAGING_REGULATORS_FE=0.193.0`. The variables are named as in epr-local-environment: `WASTE_PACKAGING_REGULATORS_FE`, `WASTE_REGULATOR_DASHBOARD_FE`, `REGULATORS_WASTE_PROXY`, `WASTE_REGULATOR_CASE_MANAGEMENT`, `WASTE_CASE_INTAKE_PROCESSOR`, `WASTE_REGULATOR_TEST_STUB`.

## Signing in

Open <https://localhost:3000>. Your browser has to trust the local root CA in [`certs/`](certs/README.md). It's the same CA as epr-local-environment's, so if you already trust that one, nothing more is needed.

Sign-in goes to the [B2C mock](b2c-mock/README.md)'s picker at <https://localhost:8443>. The users are in [`b2c-mock/users.json`](b2c-mock/users.json):

| User                             | Account API role | Nation                             |
| -------------------------------- | ---------------- | ---------------------------------- |
| Regulator Admin England          | Regulator Admin  | England                            |
| Regulator Basic England          | Regulator Basic  | England                            |
| Regulator Admin Wales            | Regulator Admin  | Wales                              |
| Regulator Admin Scotland         | Regulator Admin  | Scotland                           |
| Regulator Admin Northern Ireland | Regulator Admin  | Northern Ireland                   |
| Producer Not A Regulator         | Approved Person  | — (the frontends refuse this user) |

To skip the picker, set `B2CMOCK_AUTO_SELECT_USER_ID` to one of the `userId`s.

## Seed data

Every `up` creates the cases through intake, as in CDP, then assigns, accepts and cancels some of England's through case management's API: see the [seed README](seed/README.md).

England has 30 cases on each case-management tab for each of direct producers and compliance schemes: Unassigned, Assigned to me (as Regulator Admin England) and Completed, so each tab has a second page. Wales has a direct producer's case and Scotland a compliance scheme's. Northern Ireland has one organisation that hasn't submitted.

The waste-obligations stub filters its lists by the `country` the signed-in regulator's nation, and ignores every other query parameter, except the England list and search requests that send a `status` query (Pending `Submitted`, Accepted `Accepted`, and search `Submitted,Accepted,Cancelled`). Those return the hand-written cancel-and-resubmit examples: **100001** direct producer (cancelled `c4e11ed0…`, resubmitted pending `648f9017…`) and **100002** compliance scheme (cancelled `d8e22af1…`, resubmitted accepted `e4d436ee…`). Intake still reads `648f9017…` and `e4d436ee…` as submitted. Accepting or cancelling a declaration there doesn't change what it returns. Case management keeps the cases' state.

## Checking the services directly

```sh
# Cases, as the frontend asks for them
curl -s http://localhost:8020/cases \
  -H 'x-cdp-client-id: frontend' \
  -H 'x-cdp-auth-key: local-case-management-frontend-key' \
  -H 'x-cdp-user-nation: ENGLAND'

# Completion events the test stub has received for a case
curl -s 'http://localhost:8024/completion-events?caseId=<case id>'
```

## Building a service from source

Each file in [`source-build/`](source-build/) builds one service from its sibling clone (`../../<repo>`) instead of pulling its image. Add one `-f` per service:

```sh
docker compose -f compose.yml -f source-build/waste-packaging-regulators-fe.yml up -d --wait --build
```
