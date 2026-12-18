// Writes the WireMock stubs and seed events for England's bulk cases, listed
// in cases.mjs, that give every case-management tab a second page.
//
// The seed-generate service runs it on every `up`, before the WireMocks start,
// and writes into the stack's generated-* volumes, which are mounted over the
// `generated/` folders. Nothing it writes is committed.
//
// Each organisation is a copy of the hand-written England direct producer
// (100001) or compliance scheme (100002), so a change to their stubs carries
// over.
/* eslint-disable no-console -- CLI output */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CANCELLED_AFTER_ACCEPTANCE,
  cases,
  guid,
  hour,
  regulator
} from './cases.mjs'

// The callers' Basic credentials, which waste-obligations matches on.
const intakeAuth =
  'Basic d2FzdGUtY2FzZS1pbnRha2UtcHJvY2Vzc29yOndhc3RlLWNhc2UtaW50YWtlLXByb2Nlc3Nvci1wd2Q='
const frontendAuth =
  'Basic d2FzdGUtcGFja2FnaW5nLXJlZ3VsYXRvcnMtZmU6d2FzdGUtcGFja2FnaW5nLXJlZ3VsYXRvcnMtZmUtcHdk'

const stack = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const wiremock = path.join(stack, 'wiremock')
const obligations = path.join(wiremock, 'waste-obligations')
const organisations = path.join(wiremock, 'waste-organisations', 'mappings')
const accounts = path.join(wiremock, 'account-api', 'mappings')
const events = path.join(stack, 'seed', 'events')

const out = {
  obligations: path.join(obligations, 'mappings', 'generated'),
  organisations: path.join(organisations, 'generated'),
  accounts: path.join(accounts, 'generated'),
  events: path.join(events, 'generated')
}

async function load(file) {
  return JSON.parse(await readFile(file, 'utf8'))
}

async function template(declarationId, organisationId) {
  const declaration = `declaration-${declarationId}`
  const organisation = `organisation-${organisationId}`
  return {
    body: await load(path.join(obligations, '__files', `${declaration}.json`)),
    get: await load(path.join(obligations, 'mappings', `${declaration}.json`)),
    patch: await load(
      path.join(obligations, 'mappings', `${declaration}-update.json`)
    ),
    obligations: await load(
      path.join(obligations, 'mappings', `${organisation}-obligations.json`)
    ),
    declarations: await load(
      path.join(obligations, 'mappings', `${organisation}-declarations.json`)
    ),
    organisation: await load(path.join(organisations, `${organisation}.json`)),
    event: await load(path.join(events, `${declarationId}.json`))
  }
}

const templates = {
  producer: {
    ...(await template(
      '648f9017b20bf2614cda0c30',
      'b6ea1162-6a88-464d-b8b2-bbfe2ef6fb84'
    )),
    byExternalId: await load(
      path.join(
        accounts,
        'organisation-by-external-id-b6ea1162-6a88-464d-b8b2-bbfe2ef6fb84.json'
      )
    ),
    withPersons: await load(
      path.join(
        accounts,
        'organisation-with-persons-b6ea1162-6a88-464d-b8b2-bbfe2ef6fb84.json'
      )
    )
  },
  scheme: {
    ...(await template(
      'e4d436ee305151187162e41a',
      '159410b3-f28a-4b38-8902-2a7b057b1621'
    )),
    byCompaniesHouseNumber: await load(
      path.join(
        accounts,
        'organisation-by-companies-house-number-00000002.json'
      )
    ),
    withPersons: await load(
      path.join(
        accounts,
        'organisation-with-persons-4980cc78-75c7-41ad-8c10-919ec1fbb803.json'
      )
    )
  }
}

function iso(time) {
  return new Date(time).toISOString().replace('.000Z', '+00:00')
}

// A copy of a template mapping that answers with `body` inline.
function mapping(templateMapping, urlPath, body, authorization) {
  const copy = structuredClone(templateMapping)
  copy.request.urlPath = urlPath
  if (authorization) {
    copy.request.headers.Authorization = { equalTo: authorization }
  }
  delete copy.response.bodyFileName
  copy.response.jsonBody = body
  return copy
}

function organisationFiles({
  reference: ref,
  type,
  outcome,
  caseType,
  organisationId,
  declarationId,
  priorCancelledDeclarationId,
  submitted,
  reason
}) {
  const t = templates[type]
  const companiesHouseNumber = String(ref - 100000).padStart(8, '0')
  const when = iso(submitted)
  const names =
    type === 'producer'
      ? { name: `Example Producer England ${ref} Ltd` }
      : {
          scheme: `Example Compliance Scheme England ${ref}`,
          operator: `Example Scheme Operator England ${ref} Ltd`
        }

  const asSubmitted = structuredClone(t.body)
  Object.assign(asSubmitted, {
    id: declarationId,
    created: when,
    updated: when
  })
  Object.assign(asSubmitted.organisation, {
    id: organisationId,
    referenceNumber: ref,
    companiesHouseNumber
  })
  if (type === 'producer') {
    asSubmitted.organisation.name = names.name
  } else {
    asSubmitted.organisation.complianceSchemeName = names.scheme
    asSubmitted.organisation.schemeOperatorName = names.operator
  }
  asSubmitted.submitterName = `Submitter ${ref}`
  asSubmitted.audit = [
    {
      action: 'Submitted',
      timestamp: when,
      user: {
        id: guid(ref, 'submitter'),
        email: `submitter-${ref}@example.test`,
        name: `Submitter ${ref}`
      }
    }
  ]

  // A completed declaration says so to the frontend, but intake only creates
  // a case for a submitted one, so intake still gets it as submitted.
  // A cancelled-after-acceptance declaration is Cancelled, with Accepted in
  // its audit, for every caller. Intake skips it; progress.mjs opens the
  // CSoCCancelledAfterAcceptance case.
  const declarationPath = `/organisations/${organisationId}/compliance-declarations/${declarationId}`
  let current = asSubmitted
  let declarationGets = [mapping(t.get, declarationPath, asSubmitted)]
  if (caseType === CANCELLED_AFTER_ACCEPTANCE) {
    const acceptedAt = iso(submitted + 12 * hour)
    const cancelledAt = iso(submitted + 24 * hour)
    current = {
      ...structuredClone(asSubmitted),
      version: 3,
      updated: cancelledAt,
      status: 'Cancelled',
      audit: [
        ...asSubmitted.audit,
        {
          action: 'Accepted',
          timestamp: acceptedAt,
          user: { ...regulator }
        },
        {
          action: 'Cancelled',
          timestamp: cancelledAt,
          reason: reason ?? 'Recycling obligations changed',
          user: { ...regulator }
        }
      ]
    }
    declarationGets = [mapping(t.get, declarationPath, current)]
  } else if (outcome === 'accepted' || outcome === 'cancelled') {
    const decided = iso(submitted + 24 * hour)
    const status = outcome === 'accepted' ? 'Accepted' : 'Cancelled'
    current = {
      ...structuredClone(asSubmitted),
      version: 2,
      updated: decided,
      status,
      audit: [
        ...asSubmitted.audit,
        {
          action: status,
          timestamp: decided,
          user: { ...regulator },
          ...(reason && { reason })
        }
      ]
    }
    declarationGets = [
      mapping(t.get, declarationPath, asSubmitted, intakeAuth),
      mapping(t.get, declarationPath, current, frontendAuth)
    ]
  }

  const obligationsMapping = structuredClone(t.obligations)
  obligationsMapping.request.urlPath = `/organisations/${organisationId}/obligations`
  obligationsMapping.response.jsonBody.organisationId = organisationId

  // An accepted resubmit can also expose the cancelled declaration it replaced.
  // That declaration is history only: no seed event, so intake does not open a case.
  let historyGets = []
  const declarationsForList = [current]
  if (outcome === 'accepted' && priorCancelledDeclarationId) {
    const cancelledCreated = iso(submitted - 14 * 24 * hour)
    const cancelledAt = iso(submitted - 24 * hour)
    const cancelled = {
      ...structuredClone(asSubmitted),
      id: priorCancelledDeclarationId,
      version: 2,
      created: cancelledCreated,
      updated: cancelledAt,
      status: 'Cancelled',
      audit: [
        {
          action: 'Submitted',
          timestamp: cancelledCreated,
          user: { ...asSubmitted.audit[0].user }
        },
        {
          action: 'Cancelled',
          timestamp: cancelledAt,
          reason: 'Recycling obligations changed',
          user: { ...regulator }
        }
      ]
    }
    const cancelledPath = `/organisations/${organisationId}/compliance-declarations/${priorCancelledDeclarationId}`
    historyGets = [mapping(t.get, cancelledPath, cancelled, frontendAuth)]
    declarationsForList.unshift(cancelled)
  }

  const declarationsMapping = structuredClone(t.declarations)
  declarationsMapping.request.urlPath = `/organisations/${organisationId}/compliance-declarations`
  delete declarationsMapping.response.bodyFileName
  declarationsMapping.response.jsonBody = {
    complianceDeclarations: declarationsForList
  }

  const organisation = structuredClone(t.organisation)
  organisation.request.urlPath = `/organisations/${organisationId}`
  Object.assign(organisation.response.jsonBody, {
    id: organisationId,
    companiesHouseNumber,
    ...(type === 'producer'
      ? { name: names.name }
      : { name: names.scheme, tradingName: names.operator })
  })
  organisation.response.jsonBody.address.addressLine1 = `${ref} Example Street`

  // The Account API knows a producer by its organisation id, and a scheme by
  // its operator's Companies House number.
  let lookup, personsId, personsName
  if (type === 'producer') {
    lookup = structuredClone(t.byExternalId)
    lookup.request.bodyPatterns[0].matchesJsonPath = `$.externalIds[?(@ == '${organisationId}')]`
    Object.assign(lookup.response.jsonBody.organisations[0], {
      externalId: organisationId,
      name: names.name,
      referenceNumber: ref,
      companiesHouseNumber
    })
    personsId = organisationId
    personsName = names.name
  } else {
    personsId = guid(ref, 'operator')
    personsName = names.operator
    lookup = structuredClone(t.byCompaniesHouseNumber)
    lookup.request.bodyPatterns[0].matchesJsonPath = `$.companiesHouseNumbers[?(@ == '${companiesHouseNumber}')]`
    Object.assign(lookup.response.jsonBody[0], {
      externalId: personsId,
      name: personsName,
      referenceNumber: ref,
      companiesHouseNumber
    })
  }
  const persons = structuredClone(t.withPersons)
  persons.request.urlPath = `/api/organisations/organisation-with-persons/${personsId}`
  Object.assign(persons.response.jsonBody, {
    externalId: personsId,
    name: personsName,
    referenceNumber: ref
  })
  Object.assign(persons.response.jsonBody.persons[0], {
    email: `approved-person-${ref}@example.test`,
    lastName: ref
  })

  const event = structuredClone(t.event)
  event.eventId = guid(ref, 'event')
  event.entityId = `cdec_${declarationId}`
  event.after.organisation.id = organisationId

  const files = {
    [path.join(out.obligations, `${ref}.json`)]: {
      mappings: [
        ...declarationGets,
        ...historyGets,
        mapping(t.patch, declarationPath, current),
        obligationsMapping,
        declarationsMapping
      ]
    },
    [path.join(out.organisations, `${ref}.json`)]: { mappings: [organisation] },
    [path.join(out.accounts, `${ref}.json`)]: { mappings: [lookup, persons] }
  }
  // No submission event: intake would skip a non-Submitted declaration, and
  // the case is opened directly as CSoCCancelledAfterAcceptance.
  if (caseType !== CANCELLED_AFTER_ACCEPTANCE) {
    files[path.join(out.events, `${ref}.json`)] = event
  }
  return files
}

const all = cases()
const files = Object.assign({}, ...all.map(organisationFiles))

// Empty each folder rather than remove it: in the stack it's a mount point.
// Its .gitignore is what keeps the folder in git.
for (const folder of Object.values(out)) {
  await mkdir(folder, { recursive: true })
  for (const entry of await readdir(folder)) {
    if (entry !== '.gitignore') {
      await rm(path.join(folder, entry), { recursive: true, force: true })
    }
  }
}
for (const [file, data] of Object.entries(files)) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(data, null, 2) + '\n')
}
console.log(
  `Wrote ${Object.keys(files).length} files for references ${all[0].reference} to ${all.at(-1).reference}`
)
