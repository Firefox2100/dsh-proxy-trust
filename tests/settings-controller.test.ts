import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/client/settings/primitives.ts', () => ({
  SettingsFormModel: class {
    private readonly unsubscribe: () => void
    private project: (() => unknown) | undefined

    constructor(
      private readonly scope: { getSnapshot(): { status: string; writable: boolean } & { value?: Record<string, unknown> } },
      private readonly specs: { field: string; format(value: unknown): string }[],
    ) {
      this.unsubscribe = vi.fn()
    }

    bind(project: () => unknown) {
      this.project = project
      return { getSnapshot: () => this.project?.() }
    }

    field(name: string) {
      const value = this.scope.getSnapshot().value?.[name]
      const spec = this.specs.find(candidate => candidate.field === name)
      return { text: spec?.format(value) ?? '', overridden: value !== undefined, invalid: false }
    }

    shell() {
      const snapshot = this.scope.getSnapshot()
      return { available: snapshot.status === 'ready', writable: snapshot.writable, dirty: false, invalid: false, saving: false, failed: false }
    }

    actions() {
      return { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
    }

    dispose() {
      this.unsubscribe()
    }
  },
}))

import { ProxyTrustSettingsController } from '../src/client/settings/controller.ts'
import type { ProxyTrustSettings } from '../src/client/settings/fields.ts'
import { EXPOSURE_GLOBAL } from '../src/shared/access.ts'

function setup(value: ProxyTrustSettings = {}) {
  const unsubscribe = vi.fn()
  const snapshot = {
    status: 'ready',
    value,
    base: {},
    user: value,
    writable: true,
    revision: 1,
    subscribe: vi.fn(),
    getSnapshot: () => snapshot,
    mutate: vi.fn(async () => true),
  }
  const controller = new ProxyTrustSettingsController(snapshot as never)
  return { controller, face: controller.inject(), unsubscribe }
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>)[EXPOSURE_GLOBAL]
})

describe('ProxyTrustSettingsController', () => {
  it('projects every form field into the settings state', () => {
    const { controller, face } = setup({
      accessMode: 'proxy',
      proxyHeader: 'x-proxy-trust',
      proxyValue: 'secret',
      ownsHost: true,
      listenEnabled: true,
      listenAddress: '0.0.0.0',
      listenPort: 3081,
      listenAllow: ['192.0.2.0/24'],
    })
    const state = face.hooks.proxyTrustSettings.getSnapshot()

    expect(state.available).toBe(true)
    expect(state.accessMode.text).toBe('proxy')
    expect(state.proxyHeader.text).toBe('x-proxy-trust')
    expect(state.proxyValue.text).toBe('secret')
    expect(state.ownsHost.text).toBe('true')
    expect(state.listenEnabled.text).toBe('true')
    expect(state.listenAddress.text).toBe('0.0.0.0')
    expect(state.listenPort.text).toBe('3081')
    expect(state.listenAllow.text).toBe('192.0.2.0/24')
    expect(state.exposed).toBe(true)
    expect(state.offLoopback).toBe(false)

    controller.dispose()
  })

  it('shows omitted fields as empty and stays unexposed in native mode', () => {
    const { controller, face } = setup()
    const state = face.hooks.proxyTrustSettings.getSnapshot()

    expect(state.accessMode.text).toBe('native')
    expect(state.proxyHeader.text).toBe('')
    expect(state.listenPort.text).toBe('')
    expect(state.ownsHost.text).toBe('false')
    expect(state.exposed).toBe(false)
    controller.dispose()
  })

  it('takes the reachability fact from the page global the host filled', () => {
    ;(globalThis as Record<string, unknown>)[EXPOSURE_GLOBAL] = { offLoopback: true }
    const { controller, face } = setup()
    expect(face.hooks.proxyTrustSettings.getSnapshot().offLoopback).toBe(true)
    controller.dispose()
  })

  it('exposes the form actions and the bound store', () => {
    const { controller, face } = setup()
    expect(face.hooks.proxyTrustSettings).toBeDefined()
    expect(face.edit).toBeTypeOf('function')
    expect(face.resetField).toBeTypeOf('function')
    expect(face.save).toBeTypeOf('function')
    expect(face.discard).toBeTypeOf('function')
    controller.dispose()
  })
})
