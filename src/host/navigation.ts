import { headerOf } from './access.ts'

/** The request fields read here; mirrors DSH's `WebAuthRequest`. */
export interface NavigationRequest {
  readonly headers: unknown
  readonly method?: string | undefined
  readonly url: URL
  readonly transport?: string | undefined
  readonly signal?: AbortSignal | undefined
  readonly socket?: { readonly destroyed: boolean } | undefined
}

/** What `connection.admit` takes and answers; mirrors `ConnectionTrustRequest` and `PeerAdmission`. */
export interface AdmitLike {
  admit(request: {
    headers: Headers
    method?: string | undefined
    url?: string | undefined
    signal?: AbortSignal | undefined
    socket?: { readonly destroyed: boolean } | undefined
  }): { peer: unknown } | { rejection: 401 | 403 | 503 }
}

/** The decision handed back to the web server's `webserver/authorize` event. */
export type Decision = { kind: 'allow'; peer: unknown } | { kind: 'deny'; status: 401 | 403 | 503 }

/** Document entry points a cross-site navigation may load; nothing else is relaxed. */
const ENTRY_PATHS = new Set(['/', '/index.html'])

/**
 * Whether this request is a browser following a link, a redirect or a bookmark to the page
 * from another site: the only request shape the cross-site fence refuses that a login redirect produces.
 */
export function isCrossSiteEntryNavigation(request: NavigationRequest): boolean {
  return request.transport === 'http'
    && request.method?.toUpperCase() === 'GET'
    && ENTRY_PATHS.has(request.url.pathname)
    && headerOf(request.headers, 'sec-fetch-site') === 'cross-site'
    && headerOf(request.headers, 'sec-fetch-mode') === 'navigate'
    && headerOf(request.headers, 'sec-fetch-dest') === 'document'
}

/** Copy the headers, whichever shape the carrier passes, with the fetch-site marker replaced. */
function withSiteNone(headers: unknown): Headers {
  const copy = new Headers()
  if (headers instanceof Headers) {
    headers.forEach((value, key) => { copy.append(key, value) })
  } else if (typeof headers === 'object' && headers !== null) {
    for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
      if (typeof value === 'string') copy.set(key, value)
      else if (Array.isArray(value)) for (const item of value) if (typeof item === 'string') copy.append(key, item)
    }
  }
  copy.set('sec-fetch-site', 'none')
  return copy
}

/**
 * Admit a cross-site entry navigation as if it had been typed into the address bar.
 *
 * The request still goes through DSH's own `connection.admit`: the Host fence, the Origin check and every
 * registered credential verifier apply unchanged. Only the one marker that says "another site sent this
 * browser here" is dropped, and only for a top-level GET of the entry document. Scripts, API calls and
 * WebSocket upgrades keep the refusal.
 *
 * @param connection - the `connection` service.
 * @param request - the request the web server asks about.
 * @param enabled - whether the switch is on.
 * @returns a decision, or undefined to leave the request to the listeners that follow.
 */
export function admitCrossSiteNavigation(connection: AdmitLike, request: NavigationRequest, enabled: boolean): Decision | undefined {
  if (!enabled || !isCrossSiteEntryNavigation(request)) return undefined
  const admission = connection.admit({
    headers: withSiteNone(request.headers),
    method: request.method,
    url: request.url.href,
    signal: request.signal,
    socket: request.socket,
  })
  return 'rejection' in admission
    ? { kind: 'deny', status: admission.rejection }
    : { kind: 'allow', peer: admission.peer }
}
