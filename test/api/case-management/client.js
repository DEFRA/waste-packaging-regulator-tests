import { randomInt, randomUUID } from 'node:crypto'

// Callers and headers mirror the Bruno collection in
// waste-regulator-case-management/bruno (opencollection.yml): POST /cases is
// sent as the Case Intake Processor, every other request as the regulator
// frontend acting for a caseworker.
export const CASE_INTAKE_CLIENT_ID = 'case-intake-processor'
export const FRONTEND_CLIENT_ID = 'frontend'

export const caseworker = {
  id: 'f42cb9a0-8365-4624-a788-e856735dcaaa',
  name: 'Test Caseworker',
  email: 'test.caseworker@regulator.example',
  nation: 'ENGLAND'
}

export const otherCaseworker = {
  id: '3b7d1c55-2f4e-4c8a-9a61-0e2d6f8b4a17',
  name: 'Other Caseworker',
  email: 'other.caseworker@regulator.example',
  nation: 'ENGLAND'
}

// The completion event a CSoC case is submitted with, as in the Bruno
// collection's submit-case.yml. When the case concludes, the service renders
// the payload's placeholders and publishes it to SNS.
export const CSOC_COMPLETION_EVENT = {
  eventType: 'csoc.case.concluded',
  payload: {
    status: '{{state.callbackStatus}}',
    reason: '{{decision.reason}}',
    user: {
      id: '{{actor.id}}',
      email: '{{actor.email}}',
      name: '{{actor.name}}'
    }
  }
}

// Each caller's API key, sent in x-cdp-auth-key (the service's "caller API
// keys" in docs/cdp-deployment.md). They're only set for deployed
// environments: locally the service runs in Development and trusts the
// caller headers without a key.
const callerApiKeys = {
  [CASE_INTAKE_CLIENT_ID]: process.env.AUTH_SHARED_SECRET__CASE_INTAKE,
  [FRONTEND_CLIENT_ID]: process.env.AUTH_SHARED_SECRET__MANAGEMENT_FE
}

function callerHeaders(clientId) {
  const apiKey = callerApiKeys[clientId]
  return {
    'x-cdp-client-id': clientId,
    ...(apiKey ? { 'x-cdp-auth-key': apiKey } : {})
  }
}

function apiKeyHeader() {
  return process.env.CDP_API_KEY ? { 'x-api-key': process.env.CDP_API_KEY } : {}
}

export function intakeHeaders() {
  return { ...apiKeyHeader(), ...callerHeaders(CASE_INTAKE_CLIENT_ID) }
}

// The caseworker's id and nation are headers; their name and email go in the
// body of each request that changes a case (see actor below). A user property
// left null is not sent, e.g. { ...caseworker, nation: null } for a caller
// with no nation.
export function caseworkerHeaders(user = caseworker) {
  const userHeaders = {
    'x-cdp-user-id': user.id,
    'x-cdp-user-nation': user.nation
  }
  return {
    ...apiKeyHeader(),
    ...callerHeaders(FRONTEND_CLIENT_ID),
    ...Object.fromEntries(
      Object.entries(userHeaders).filter(([, value]) => value != null)
    )
  }
}

// The actorName (and, for actions, actorEmail) fields the regulator frontend
// adds to a request body. A field the body sets wins, so a test can send its
// own value or leave one out with undefined.
function withActor(body, user, { email = false } = {}) {
  return {
    actorName: user.name,
    ...(email ? { actorEmail: user.email } : {}),
    ...body
  }
}

// A random 6-digit organisation id, e.g. '482913'. Case Management accepts
// any non-empty string. Tests that need cases no other test can share an
// orgId with (the list filters) set their own UUID instead.
export function randomOrgId() {
  return String(randomInt(100000, 1000000))
}

// The display fields waste-case-intake-processor always sends (see
// BuildDisplayData in CsocCaseIntakeMapper.cs), so the regulator frontend can
// show the organisation's name. Intake sends obligationYear as a string typed
// 'number', and so does this.
export function caseDisplayData(orgId) {
  return {
    organisationName: { value: `Packaging Ltd ${orgId}`, type: 'string' },
    obligationYear: { value: '2026', type: 'number' }
  }
}

// A submission as intake sends it. A test that passes its own displayData
// replaces the default one whole.
export function caseSubmission(overrides = {}) {
  const orgId = overrides.orgId ?? randomOrgId()
  return {
    caseType: 'CSoC',
    sourceSystemId: randomUUID(),
    completionEvent: CSOC_COMPLETION_EVENT,
    nation: caseworker.nation,
    orgId,
    producerType: 'DIRECT_PRODUCER',
    displayData: caseDisplayData(orgId),
    ...overrides
  }
}

// Thin wrappers over each endpoint in the Bruno collection. Each returns the
// raw APIResponse so specs can assert on status and headers as well as body.
export class CaseManagementApi {
  constructor(request) {
    this.request = request
  }

  health() {
    return this.request.get('health', { headers: apiKeyHeader() })
  }

  ready() {
    return this.request.get('health/ready', { headers: apiKeyHeader() })
  }

  openApi() {
    return this.request.get('openapi/v1.json', { headers: apiKeyHeader() })
  }

  submitCase(body, { headers = intakeHeaders() } = {}) {
    return this.request.post('cases', { headers, data: body })
  }

  // Submits a case and returns its body, failing the test if it wasn't created.
  async createCase(overrides = {}) {
    const response = await this.submitCase(caseSubmission(overrides))
    if (response.status() !== 201) {
      throw new Error(
        `Creating a case returned ${response.status()}: ${await response.text()}`
      )
    }
    return response.json()
  }

  // Submits a case and assigns it to the user, who is then the only one
  // allowed to apply an action to it.
  async createAssignedCase(overrides = {}, { user = caseworker } = {}) {
    const created = await this.createCase(overrides)
    const response = await this.assignCases(
      { caseIds: [created.id], assigneeId: user.id, assigneeName: user.name },
      { user }
    )
    const text = await response.text()
    if (!response.ok() || JSON.parse(text).assigned?.length !== 1) {
      throw new Error(
        `Assigning case ${created.id} returned ${response.status()}: ${text}`
      )
    }
    return created
  }

  getCase(id, { user = caseworker, headers = caseworkerHeaders(user) } = {}) {
    return this.request.get(`cases/${encodeURIComponent(id)}`, { headers })
  }

  listCases(
    params = {},
    { user = caseworker, headers = caseworkerHeaders(user) } = {}
  ) {
    return this.request.get('cases', { headers, params })
  }

  assignCases(body, { user = caseworker } = {}) {
    return this.request.post('cases/assign', {
      headers: caseworkerHeaders(user),
      data: withActor(body, user)
    })
  }

  unassignCase(id, { user = caseworker, body = {} } = {}) {
    return this.request.post(`cases/${encodeURIComponent(id)}/unassign`, {
      headers: caseworkerHeaders(user),
      data: withActor(body, user)
    })
  }

  addNote(id, body, { user = caseworker } = {}) {
    return this.request.post(`cases/${encodeURIComponent(id)}/notes`, {
      headers: caseworkerHeaders(user),
      data: withActor(body, user)
    })
  }

  // Concluding a case renders its completion event, which needs the actor's
  // name and email, so both are sent.
  applyAction(id, actionId, body, { user = caseworker } = {}) {
    return this.request.post(
      `cases/${encodeURIComponent(id)}/actions/${encodeURIComponent(actionId)}`,
      {
        headers: caseworkerHeaders(user),
        data: withActor(body, user, { email: true })
      }
    )
  }
}
