import { DEFAULT_PROXY_HEADER, toAccessMode, type AccessMode } from '../shared/access.ts'

/** Read the first value of a request header, whichever shape the carrier passes. */
export function headerOf(headers: unknown, name: string): string | undefined {
  const lower = name.toLowerCase()
  if (headers instanceof Headers) return headers.get(lower) ?? undefined
  if (typeof headers !== 'object' || headers === null) return undefined
  const record = headers as Record<string, unknown>
  const value = record[lower] ?? record[name]
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    const first: unknown = value[0]
    return typeof first === 'string' ? first : undefined
  }
  return undefined
}

/** The request fields this plugin reads; mirrors DSH's `ConnectionTrustRequest`. */
export interface TrustRequestLike {
  readonly headers: unknown
  readonly method?: string | undefined
  readonly url?: string | undefined
}

/** What one admitted request is answered with; mirrors the `PeerScope` fields used here. */
export interface PeerLike {
  readonly signal?: { readonly aborted: boolean } | undefined
  dispose(): unknown
}

/** The `connection` members this plugin uses. */
export interface ConnectionLike {
  createPeer(options: { principal: { kind: 'owner' } }): PeerLike
}

/** The `connection.authentication` members this plugin uses. */
export interface AuthenticationLike {
  register(provider: { authenticate(request: TrustRequestLike): PeerLike | undefined }): () => unknown
}

/** Live access settings. */
export interface AccessSettings {
  mode(): AccessMode
  /** Configured header name; may be empty. */
  header(): string
  /** Configured header value; empty accepts any value. */
  value(): string
}

export interface AccessDeps {
  settings(): AccessSettings
  warn(message: string): void
}

export type Uninstall = () => void

/**
 * Admit requests as the machine's owner without touching DSH's Host/Origin
 * fence: the provider is asked only after that fence has already passed, and
 * only its own `Peer` is handed back.
 *
 * A non-native mode opens the instance to anyone who can reach it, which is
 * the point when a proxy, a VPN or a container network is the boundary. The
 * `proxy` mode narrows that to requests carrying the header the proxy adds.
 *
 * @param connection - the `connection` service.
 * @param authentication - the `connection.authentication` service.
 * @param deps - live settings and a warning sink.
 * @returns the disposer, or undefined when the installed DSH exposes a different shape.
 */
export function installAccess(
  connection: ConnectionLike,
  authentication: AuthenticationLike,
  deps: AccessDeps,
): Uninstall | undefined {
  if (typeof connection?.createPeer !== 'function') {
    deps.warn('connection has no createPeer(); remote access stays off')
    return undefined
  }
  if (typeof authentication?.register !== 'function') {
    deps.warn('connection.authentication has no register(); remote access stays off')
    return undefined
  }

  let peer: PeerLike | undefined
  let failing = false

  const alive = (candidate: PeerLike): boolean => candidate.signal?.aborted !== true

  /** One owner Peer shared by every admitted request, created on first use. */
  const ownerPeer = (): PeerLike | undefined => {
    if (peer !== undefined) {
      if (alive(peer)) return peer
      peer = undefined
    }
    try {
      peer = connection.createPeer({ principal: { kind: 'owner' } })
    } catch (error) {
      if (!failing) {
        failing = true
        deps.warn(`cannot create an owner Peer (${error instanceof Error ? error.message : String(error)}); remote access stays off`)
      }
      return undefined
    }
    failing = false
    return peer
  }

  const provider = {
    authenticate(request: TrustRequestLike): PeerLike | undefined {
      const mode = toAccessMode(deps.settings().mode())
      if (mode === undefined || mode === 'native') return undefined
      if (mode === 'proxy') {
        const name = deps.settings().header().trim().toLowerCase() || DEFAULT_PROXY_HEADER
        const given = headerOf(request.headers, name)
        if (given === undefined) return undefined
        const expected = deps.settings().value()
        if (expected !== '' && given !== expected) return undefined
      }
      return ownerPeer()
    },
  }

  let dispose: (() => unknown) | undefined
  try {
    dispose = authentication.register(provider)
  } catch (error) {
    deps.warn(`cannot register the access provider (${error instanceof Error ? error.message : String(error)}); remote access stays off`)
    return undefined
  }

  return () => {
    const current = peer
    peer = undefined
    void dispose?.()
    void current?.dispose()
  }
}
