import { ACCESS_MODES, type AccessMode } from '../../shared/access.ts'
import type { SettingsFieldSpec } from './primitives.ts'
import { normalizeBindAddress, normalizeCidr } from '../../shared/net.ts'

/** The stored section; every field may be absent when the profile does not set it. */
export interface ProxyTrustSettings {
  accessMode?: string
  proxyHeader?: string
  proxyValue?: string
  crossSiteNavigation?: boolean
  ownsHost?: boolean
  listenEnabled?: boolean
  listenAddress?: string
  listenPort?: number
  listenAllow?: string[]
}

/**
 * A switch. Off clears the field so the profile stays clean and the default (off) applies.
 * @param field - field name inside the section.
 * @returns the field's conversion spec.
 */
export function switchField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => (value === true ? 'true' : 'false'),
    parse: text => (text === 'true' ? { kind: 'set', value: true } : { kind: 'clear' }),
  }
}

/**
 * The access mode. A value the schema does not offer is shown as `native`, the safe default.
 * @param field - field name inside the section.
 * @returns the field's conversion spec.
 */
export function accessModeField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => (typeof value === 'string' && (ACCESS_MODES as readonly string[]).includes(value) ? value : 'native'),
    parse: (text) => {
      const mode = text.trim() as AccessMode
      return (ACCESS_MODES as readonly string[]).includes(mode) ? { kind: 'set', value: mode } : undefined
    },
  }
}

/** Header names are tokens: no whitespace, no separators. */
const HEADER_TOKEN = /^[!#$%&'*+.^_`|~0-9a-z-]+$/

/**
 * The proxy header name. Empty clears it so the plugin's default applies; a
 * name that is not an HTTP token blocks the save.
 * @param field - field name inside the section.
 * @returns the field's conversion spec.
 */
export function proxyHeaderField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => (typeof value === 'string' ? value : ''),
    parse: (text) => {
      const trimmed = text.trim().toLowerCase()
      if (trimmed === '') return { kind: 'clear' }
      return HEADER_TOKEN.test(trimmed) ? { kind: 'set', value: trimmed } : undefined
    },
  }
}

/**
 * The expected proxy header value. Empty clears it, which accepts any value;
 * the stored value is compared exactly.
 * @param field - field name inside the section.
 * @returns the field's conversion spec.
 */
export function proxyValueField(field: string): SettingsFieldSpec {
  return {
    field,
    format: value => (typeof value === 'string' ? value : ''),
    parse: (text) => {
      const trimmed = text.trim()
      return trimmed === '' ? { kind: 'clear' } : { kind: 'set', value: trimmed }
    },
  }
}

/**
 * A list typed as comma-separated text. Empty clears the field; one invalid entry blocks the save.
 * @param field - field name inside the section.
 * @param normalize - validates and normalizes one entry.
 * @returns the field's conversion spec.
 */
export function listField(field: string, normalize: (entry: string) => string | undefined): SettingsFieldSpec {
  return {
    field,
    format: value => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string').join(', ') : ''),
    parse: (text) => {
      const entries = text.split(/[\s,]+/).filter(entry => entry !== '')
      if (entries.length === 0) return { kind: 'clear' }
      const normalized = entries.map(normalize)
      return normalized.every(entry => entry !== undefined) ? { kind: 'set', value: normalized } : undefined
    },
  }
}

/** The extra listener's address: an IP literal; empty clears it so the default (every IPv4 interface) applies. */
export const listenAddressField: SettingsFieldSpec = {
  field: 'listenAddress',
  format: value => (typeof value === 'string' ? value : ''),
  parse: (text) => {
    const trimmed = text.trim()
    if (trimmed === '') return { kind: 'clear' }
    const address = normalizeBindAddress(trimmed)
    return address === undefined ? undefined : { kind: 'set', value: address }
  },
}

/** The extra listener's port, 1 to 65535; empty clears it so the default applies. */
export const listenPortField: SettingsFieldSpec = {
  field: 'listenPort',
  format: value => (typeof value === 'number' ? String(value) : ''),
  parse: (text) => {
    const trimmed = text.trim()
    if (trimmed === '') return { kind: 'clear' }
    const port = Number(trimmed)
    return /^\d+$/.test(trimmed) && port >= 1 && port <= 65535 ? { kind: 'set', value: port } : undefined
  },
}

export const listenAllowField = listField('listenAllow', normalizeCidr)
