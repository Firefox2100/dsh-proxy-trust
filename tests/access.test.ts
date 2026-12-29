import { describe, expect, it, vi } from 'vitest'
import {
  headerOf,
  installAccess,
  type AuthenticationLike,
  type ConnectionLike,
  type PeerLike,
  type TrustRequestLike,
} from '../src/host/access.ts'
import type { AccessMode } from '../src/shared/access.ts'

function request(headers: unknown): TrustRequestLike {
  return { headers }
}

function peer(): PeerLike {
  return { dispose: vi.fn() }
}

function connection(factory: () => PeerLike = peer) {
  const createPeer = vi.fn(() => factory())
  return { service: { createPeer } as unknown as ConnectionLike, createPeer }
}

function authentication() {
  const providers: { authenticate(request: TrustRequestLike): PeerLike | undefined }[] = []
  const unregister = vi.fn()
  const register = vi.fn((provider: (typeof providers)[number]) => { providers.push(provider); return unregister })
  return { service: { register } as unknown as AuthenticationLike, register, unregister, providers }
}

function settings(mode: string, header = '', value = '') {
  return {
    settings: () => ({
      mode: () => mode as AccessMode,
      header: () => header,
      value: () => value,
    }),
    warn: vi.fn(),
  }
}

describe('headerOf', () => {
  it('reads a Headers instance, a plain record and an array-valued record', () => {
    expect(headerOf(new Headers({ 'x-trust': 'yes' }), 'X-Trust')).toBe('yes')
    expect(headerOf({ 'x-trust': 'yes' }, 'x-trust')).toBe('yes')
    expect(headerOf({ 'x-trust': ['yes', 'no'] }, 'x-trust')).toBe('yes')
  })

  it('returns undefined for shapes it does not understand', () => {
    expect(headerOf(undefined, 'x-trust')).toBeUndefined()
    expect(headerOf(null, 'x-trust')).toBeUndefined()
    expect(headerOf({}, 'x-trust')).toBeUndefined()
    expect(headerOf({ 'x-trust': 42 }, 'x-trust')).toBeUndefined()
    expect(headerOf({ 'x-trust': [] }, 'x-trust')).toBeUndefined()
  })
})

describe('installAccess', () => {
  it('stays out of the way in native mode and for a stored value that is not a mode', () => {
    for (const mode of ['native', 'unexpected']) {
      const conn = connection()
      const auth = authentication()
      const deps = settings(mode)
      const uninstall = installAccess(conn.service, auth.service, deps)
      expect(uninstall).toBeTypeOf('function')
      expect(auth.providers[0]?.authenticate(request({}))).toBeUndefined()
      expect(conn.createPeer).not.toHaveBeenCalled()
      uninstall?.()
    }
  })

  it('admits every request in open mode', () => {
    const conn = connection()
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('open'))
    const admitted = auth.providers[0]?.authenticate(request({}))
    expect(admitted).toBeDefined()
    expect(conn.createPeer).toHaveBeenCalledWith({ principal: { kind: 'owner' } })
    uninstall?.()
  })

  it('admits only requests carrying the configured proxy header', () => {
    const conn = connection()
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('proxy', 'x-proxy-trust', 'from-the-proxy'))
    const provider = auth.providers[0]
    expect(provider?.authenticate(request({}))).toBeUndefined()
    expect(provider?.authenticate(request({ 'x-proxy-trust': 'wrong' }))).toBeUndefined()
    expect(provider?.authenticate(request({ 'x-proxy-trust': 'from-the-proxy' }))).toBeDefined()
    uninstall?.()
  })

  it('accepts any value when no value is configured and normalizes the header name', () => {
    const conn = connection()
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('proxy', '  X-Proxy-Trust  '))
    expect(auth.providers[0]?.authenticate(request({ 'x-proxy-trust': 'anything' }))).toBeDefined()
    uninstall?.()
  })

  it('falls back to the plugin header when none is configured', () => {
    const conn = connection()
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('proxy'))
    expect(auth.providers[0]?.authenticate(request({ 'x-dsh-proxy-trust': '' }))).toBeDefined()
    uninstall?.()
  })

  it('reuses one owner peer and replaces it once it is aborted', () => {
    let aborted = false
    const conn = connection(() => ({ signal: { get aborted() { return aborted } }, dispose: vi.fn() }))
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('open'))
    const provider = auth.providers[0]
    provider?.authenticate(request({}))
    provider?.authenticate(request({}))
    expect(conn.createPeer).toHaveBeenCalledOnce()
    aborted = true
    provider?.authenticate(request({}))
    expect(conn.createPeer).toHaveBeenCalledTimes(2)
    uninstall?.()
  })

  it('reports a peer that cannot be created once and recovers afterwards', () => {
    let failing = true
    const conn = connection(() => {
      if (failing) throw new Error('no hosts')
      return peer()
    })
    const auth = authentication()
    const deps = settings('open')
    const uninstall = installAccess(conn.service, auth.service, deps)
    const provider = auth.providers[0]
    expect(provider?.authenticate(request({}))).toBeUndefined()
    expect(provider?.authenticate(request({}))).toBeUndefined()
    expect(deps.warn).toHaveBeenCalledOnce()
    expect(String(deps.warn.mock.calls[0]?.[0])).toContain('cannot create an owner Peer')
    failing = false
    expect(provider?.authenticate(request({}))).toBeDefined()
    uninstall?.()
  })

  it('reports a connection or authentication service of another shape', () => {
    const deps = settings('open')
    expect(installAccess({} as ConnectionLike, authentication().service, deps)).toBeUndefined()
    expect(String(deps.warn.mock.calls[0]?.[0])).toContain('createPeer')
    expect(installAccess(connection().service, {} as AuthenticationLike, deps)).toBeUndefined()
    expect(String(deps.warn.mock.calls[1]?.[0])).toContain('register')
  })

  it('reports a provider registration that throws', () => {
    const deps = settings('open')
    const service = { register: () => { throw new Error('read only') } } as unknown as AuthenticationLike
    expect(installAccess(connection().service, service, deps)).toBeUndefined()
    expect(String(deps.warn.mock.calls[0]?.[0])).toContain('cannot register the access provider')
  })

  it('removes the provider and disposes the peer when it is uninstalled', () => {
    const conn = connection()
    const auth = authentication()
    const uninstall = installAccess(conn.service, auth.service, settings('open'))
    const admitted = auth.providers[0]?.authenticate(request({}))
    uninstall?.()
    expect(auth.unregister).toHaveBeenCalledOnce()
    expect(admitted?.dispose).toHaveBeenCalledOnce()
  })
})
