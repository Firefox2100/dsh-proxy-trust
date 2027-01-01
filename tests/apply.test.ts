import net from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/host/index.ts'
import { EXPOSURE_GLOBAL } from '../src/shared/access.ts'

const volatile = <T>(value: T) => ({ get: () => value })

interface MountOptions {
  webServer?: Record<string, unknown>
  connection?: Record<string, unknown>
}

function mount(overrides: Record<string, unknown> = {}, options: MountOptions = {}) {
  const injected = new Map<string, (ctx: unknown) => void>()
  const indexListeners: ((table: unknown[]) => void)[] = []
  const cleanups: (() => unknown)[] = []
  const config = {
    accessMode: volatile('native'),
    proxyHeader: volatile(''),
    proxyValue: volatile(''),
    crossSiteNavigation: volatile(false),
    ownsHost: volatile(false),
    listenEnabled: volatile(false),
    listenAddress: volatile('0.0.0.0'),
    listenPort: volatile(3081),
    listenAllow: volatile<string[]>([]),
    ...overrides,
  }
  const effect = (setup: () => unknown): void => {
    const cleanup = setup()
    if (typeof cleanup === 'function') cleanups.push(cleanup as () => unknown)
  }
  const web = {
    on: (event: string, listener: (table: unknown[]) => void) => { if (event === 'webserver/index-inject') indexListeners.push(listener) },
    effect,
    logger: { warn: vi.fn() },
    webServer: { port: undefined, host: '127.0.0.1', ...options.webServer },
  }
  const volatileHandlers: (() => void)[] = []
  const ctx = {
    logger: { warn: vi.fn() },
    on: (event: string, handler: () => void) => { if (event === 'loader/volatile-update') volatileHandlers.push(handler) },
    inject: (names: string[], callback: (ctx: unknown) => void) => { injected.set(names[0] as string, callback) },
  }
  apply(ctx as never, config as never)
  injected.get('webServer')?.(web)

  const unregister = vi.fn()
  const register = vi.fn(() => unregister)
  const createPeer = vi.fn(() => ({ dispose: vi.fn() }))
  const service = {
    createPeer,
    ...options.connection,
  }
  const connection = {
    connection: service,
    'connection:authentication': { register, ...options.connection },
    effect,
    on: vi.fn(),
  }
  injected.get('connection')?.(connection)

  const configChanged = (): void => { for (const handler of volatileHandlers) handler() }
  const render = (): unknown[] => {
    const table: unknown[] = []
    for (const listener of indexListeners) listener(table)
    return table
  }
  const exposure = (): { offLoopback: boolean } | undefined => {
    const row = (render() as { kind: string; name?: string; value?: { offLoopback: boolean } }[])
      .find(candidate => candidate.kind === 'global' && candidate.name === EXPOSURE_GLOBAL)
    return row?.value
  }
  const dispose = async (): Promise<void> => {
    for (const cleanup of cleanups.reverse()) await cleanup()
    await new Promise((resolve) => { setTimeout(resolve, 50) })
  }
  return { render, exposure, configChanged, dispose, register, unregister, createPeer }
}

async function freePort(): Promise<number> {
  const server = net.createServer()
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', () => { resolve() }) })
  const port = (server.address() as net.AddressInfo).port
  await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  return port
}

async function connectTo(port: number): Promise<net.Socket> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const socket = await new Promise<net.Socket | undefined>((resolve) => {
      const client = net.connect(port, '127.0.0.1', () => { resolve(client) })
      client.once('error', () => { client.destroy(); resolve(undefined) })
    })
    if (socket !== undefined) return socket
    await new Promise((resolve) => { setTimeout(resolve, 25) })
  }
  throw new Error(`the forwarder never listened on ${port}`)
}

describe('index injection', () => {
  it('always publishes the exposure global and no transport script by default', () => {
    const { render } = mount()
    const rows = render() as { kind: string; name?: string }[]
    expect(rows.some(row => row.kind === 'global' && row.name === EXPOSURE_GLOBAL)).toBe(true)
    expect(rows.some(row => row.kind === 'script')).toBe(false)
  })

  it('reports a loopback instance as reachable only from this machine', () => {
    expect(mount().exposure()?.offLoopback).toBe(false)
    expect(mount({}, { webServer: { host: '127.0.0.2' } }).exposure()?.offLoopback).toBe(false)
  })

  it('reports an instance bound to another interface as off loopback', () => {
    expect(mount({}, { webServer: { host: '192.168.1.20' } }).exposure()?.offLoopback).toBe(true)
  })

  it('reports an extra listener beyond loopback, including the wildcard default', () => {
    expect(mount({ listenEnabled: volatile(true) }).exposure()?.offLoopback).toBe(true)
    expect(mount({ listenEnabled: volatile(true), listenAddress: volatile('') }).exposure()?.offLoopback).toBe(true)
    expect(mount({ listenEnabled: volatile(true), listenAddress: volatile('127.0.0.2') }).exposure()?.offLoopback).toBe(false)
  })

  it('adds the ownsHost declaration only while switched on, read at render time', () => {
    let on = false
    const { render } = mount({ ownsHost: { get: () => on } })
    expect(render().some(row => (row as { kind: string }).kind === 'script')).toBe(false)
    on = true
    const script = render().find(row => (row as { kind: string }).kind === 'script') as { text: string; placement: string }
    expect(script.placement).toBe('head')
    expect(script.text).toContain('ownsHost:true')
    expect(script.text).toContain('Object.assign({},globalThis.__DSH_TRANSPORT__')
  })
})

describe('access provider', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('registers a provider with the authentication service and removes it on teardown', async () => {
    const { register, unregister, dispose } = mount()
    expect(register).toHaveBeenCalledOnce()
    await dispose()
    expect(unregister).toHaveBeenCalledOnce()
  })

  it('reports once when the installed shape has no authentication service', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const injected: ((ctx: unknown) => void)[] = []
    const ctx = {
      logger: { warn: vi.fn() },
      on: vi.fn(),
      inject: (_names: string[], callback: (ctx: unknown) => void) => { injected.push(callback) },
    }
    apply(ctx as never, { accessMode: volatile('native') } as never)
    injected[0]?.({ connection: { createPeer: vi.fn() }, effect: vi.fn(), on: vi.fn() })
    expect(warn.mock.calls.some(call => String(call[0]).includes('connection:authentication'))).toBe(true)
    warn.mockRestore()
  })

  it('warns once when a non-native mode admits every visitor, and again after switching back', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let mode = 'proxy'
    const { configChanged } = mount({ accessMode: { get: () => mode } })
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain('admitted as the owner')
    configChanged()
    expect(warn).toHaveBeenCalledOnce()
    mode = 'native'
    configChanged()
    expect(warn).toHaveBeenCalledOnce()
    mode = 'open'
    configChanged()
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('keeps quiet in native mode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    mount({ accessMode: volatile('native') })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('extra listener', () => {
  it('warns when the configured address is not an IP address', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { dispose } = mount({ listenEnabled: volatile(true), listenAddress: volatile('not-an-ip') })
    await vi.waitFor(() => {
      expect(warn.mock.calls.some(call => String(call[0]).includes('is not an IP address'))).toBe(true)
    })
    await dispose()
    warn.mockRestore()
  })

  it('refuses a connection when DSH has no listener port to forward to', async () => {
    const port = await freePort()
    const { dispose } = mount({ listenEnabled: volatile(true), listenAddress: volatile('127.0.0.1'), listenPort: volatile(port) })
    const socket = await connectTo(port)
    await new Promise<void>((resolve) => { socket.once('close', () => { resolve() }) })
    expect(socket.destroyed).toBe(true)
    await dispose()
  })

  it('forwards to the port the web server listens on', async () => {
    const upstream = net.createServer((socket) => { socket.pipe(socket) })
    await new Promise<void>((resolve) => { upstream.listen(0, '127.0.0.1', () => { resolve() }) })
    const upstreamPort = (upstream.address() as net.AddressInfo).port
    const port = await freePort()
    const { dispose } = mount(
      { listenEnabled: volatile(true), listenAddress: volatile('127.0.0.1'), listenPort: volatile(port) },
      { webServer: { port: upstreamPort } },
    )
    const socket = await connectTo(port)
    const reply = await new Promise<string>((resolve) => {
      socket.once('data', (chunk) => { resolve(String(chunk)) })
      socket.write('ping')
    })
    expect(reply).toBe('ping')
    socket.destroy()
    await dispose()
    await new Promise<void>((resolve) => { upstream.close(() => { resolve() }) })
  })
})
