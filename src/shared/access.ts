/** Page global the host fills at index render time for the browser half. */
export const EXPOSURE_GLOBAL = '__DSH_PROXY_TRUST__'

/** Row id in the profile patch; also the settings namespace the Settings section edits. */
export const ENTRY_ID = 'proxy-trust'

/** What decides whether a request counts as the machine's owner. */
export type AccessMode = 'native' | 'proxy' | 'open'

/** Every access mode, in the order the settings control shows them. */
export const ACCESS_MODES: readonly AccessMode[] = ['native', 'proxy', 'open']

/** Request header a reverse proxy is expected to add in `proxy` mode. */
export const DEFAULT_PROXY_HEADER = 'x-dsh-proxy-trust'

/**
 * Facts only the host process knows, handed to the page when it loads.
 */
export interface ProxyTrustExposure {
  /** Whether this instance accepts connections from an address other than loopback. */
  readonly offLoopback: boolean
}

/**
 * Narrow a configured value to an access mode.
 * @param value - the configured string.
 * @returns the mode, or undefined when it is not one of them.
 */
export function toAccessMode(value: string): AccessMode | undefined {
  return value === 'native' || value === 'proxy' || value === 'open' ? value : undefined
}
