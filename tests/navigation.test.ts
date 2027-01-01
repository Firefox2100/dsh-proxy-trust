import { describe, expect, it, vi } from 'vitest'
import { admitCrossSiteNavigation, isCrossSiteEntryNavigation, type AdmitLike, type NavigationRequest } from '../src/host/navigation.ts'

function request(overrides: Partial<NavigationRequest> & { headers?: Record<string, string> } = {}): NavigationRequest {
  return {
    transport: 'http',
    method: 'GET',
    url: new URL('http://127.0.0.1:3080/'),
    ...overrides,
    headers: {
      host: '127.0.0.1:3080',
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
      ...overrides.headers,
    },
  }
}

function connection(answer: ReturnType<AdmitLike['admit']> = { peer: { id: 'owner' } }) {
  const admit = vi.fn(() => answer)
  return { service: { admit } as AdmitLike, admit }
}

describe('cross-site entry navigation', () => {
  it('recognizes only a top-level GET of the entry document', () => {
    expect(isCrossSiteEntryNavigation(request())).toBe(true)
    expect(isCrossSiteEntryNavigation(request({ url: new URL('http://h/index.html') }))).toBe(true)
    expect(isCrossSiteEntryNavigation(request({ method: 'POST' }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ url: new URL('http://h/api/remote.mux') }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ url: new URL('http://h/assets/app.js') }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ transport: 'upgrade' }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ headers: { 'sec-fetch-mode': 'cors' } }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ headers: { 'sec-fetch-dest': 'script' } }))).toBe(false)
    expect(isCrossSiteEntryNavigation(request({ headers: { 'sec-fetch-site': 'same-origin' } }))).toBe(false)
  })

  it('does nothing while the switch is off or the request is another shape', () => {
    const { service, admit } = connection()
    expect(admitCrossSiteNavigation(service, request(), false)).toBeUndefined()
    expect(admitCrossSiteNavigation(service, request({ method: 'POST' }), true)).toBeUndefined()
    expect(admit).not.toHaveBeenCalled()
  })

  it('asks DSH to admit the request with the fetch-site marker replaced, leaving the rest untouched', () => {
    const { service, admit } = connection()
    const decision = admitCrossSiteNavigation(service, request({ headers: { cookie: 'a=b', origin: 'https://other.example' } }), true)
    expect(decision).toEqual({ kind: 'allow', peer: { id: 'owner' } })
    const sent = (admit.mock.calls[0] as unknown as [{ headers: Headers; url: string }])[0]
    expect(sent.headers.get('sec-fetch-site')).toBe('none')
    expect(sent.headers.get('host')).toBe('127.0.0.1:3080')
    expect(sent.headers.get('cookie')).toBe('a=b')
    // An Origin that names another site is still refused by DSH's own check.
    expect(sent.headers.get('origin')).toBe('https://other.example')
    expect(sent.url).toBe('http://127.0.0.1:3080/')
  })

  it('passes DSH refusals through, so an untrusted Host or a missing login still fails', () => {
    expect(admitCrossSiteNavigation(connection({ rejection: 403 }).service, request(), true)).toEqual({ kind: 'deny', status: 403 })
    expect(admitCrossSiteNavigation(connection({ rejection: 401 }).service, request(), true)).toEqual({ kind: 'deny', status: 401 })
  })

  it('reads Fetch Headers carriers as well as node header records', () => {
    const { service } = connection()
    const headers = new Headers({ host: 'h', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' })
    expect(admitCrossSiteNavigation(service, { ...request(), headers }, true)).toMatchObject({ kind: 'allow' })
  })
})
