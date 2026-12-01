const VALID = [
  'functional',
  'accessibility',
  'security',
  'compatibility',
  'api'
]

const value = (process.env.PROFILE ?? 'functional').toLowerCase()

if (!VALID.includes(value)) {
  throw new Error(
    `Invalid PROFILE "${value}". Must be one of: ${VALID.join(', ')}`
  )
}

export const profile = value
export const isFunctional = value === 'functional'
export const isAccessibility = value === 'accessibility'
export const isSecurity = value === 'security'
export const isCompatibility = value === 'compatibility'
// The API tests run from playwright.api.config.js, not the browser config.
export const isApi = value === 'api'
