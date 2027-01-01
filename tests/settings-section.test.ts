import { Children, isValidElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/client/settings/primitives.ts', () => ({
  SegmentedControl: () => null,
  SettingsForm: (props: { children?: ReactNode }) => props.children,
  SettingsValueField: () => null,
  Switch: () => null,
}))

import { ProxyTrustSection } from '../src/client/settings/Section.tsx'
import { ProxyTrustSectionSlot, SectionBoundary } from '../src/client/settings/SectionBoundary.tsx'

const field = (text = '') => ({ text, overridden: false, invalid: false })

function state(overrides: Record<string, unknown> = {}) {
  return {
    available: true,
    writable: true,
    dirty: false,
    invalid: false,
    saving: false,
    failed: false,
    accessMode: field('native'),
    proxyHeader: field(),
    proxyValue: field(),
    crossSiteNavigation: field(),
    ownsHost: field(),
    listenEnabled: field(),
    listenAddress: field(),
    listenPort: field(),
    listenAllow: field(),
    offLoopback: false,
    exposed: false,
    ...overrides,
  }
}

/** Executes this small component tree without needing a browser DOM. */
function walk(node: ReactNode): void {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (!isValidElement(node)) {
    Children.forEach(node, walk)
    return
  }
  const props = node.props as Record<string, unknown>
  for (const callback of ['onChange', 'onEdit', 'onReset', 'onSave', 'onDiscard']) {
    if (typeof props[callback] === 'function') (props[callback] as (value?: unknown) => void)(callback === 'onChange' ? true : 'edited')
  }
  if (typeof node.type === 'function') {
    const Component = node.type as (componentProps: Record<string, unknown>) => ReactNode
    walk(Component(props))
    return
  }
  Children.forEach(props.children as ReactNode, walk)
}

function find(node: ReactNode, match: (props: Record<string, unknown>, type: unknown) => boolean): Record<string, unknown> | undefined {
  if (node === null || node === undefined || typeof node !== 'object') return undefined
  if (!isValidElement(node)) {
    let found: Record<string, unknown> | undefined
    Children.forEach(node, (child) => { found ??= find(child, match) })
    return found
  }
  const props = node.props as Record<string, unknown>
  if (match(props, node.type)) return props
  if (typeof node.type === 'function') return find((node.type as (p: Record<string, unknown>) => ReactNode)(props), match)
  let found: Record<string, unknown> | undefined
  Children.forEach(props.children as ReactNode, (child) => { found ??= find(child, match) })
  return found
}

function render(settings: ReturnType<typeof state>) {
  const edit = vi.fn()
  const resetField = vi.fn()
  const save = vi.fn()
  const discard = vi.fn()
  const tree = ProxyTrustSection({
    t: (key: string) => key,
    useProxyTrustSettings: (selector: (value: ReturnType<typeof state>) => unknown) => selector(settings),
    edit,
    resetField,
    save,
    discard,
  } as never)
  walk(tree)
  return { tree, edit, resetField, save, discard }
}

describe('ProxyTrustSection', () => {
  it('renders and wires every editable control', () => {
    const result = render(state({
      accessMode: field('proxy'),
      proxyHeader: field('x-proxy-trust'),
      listenEnabled: field('true'),
      crossSiteNavigation: field('false'),
      ownsHost: field('true'),
      exposed: true,
    }))

    expect(result.tree).toBeTruthy()
    expect(result.edit).toHaveBeenCalled()
    expect(result.resetField).toHaveBeenCalled()
    expect(result.save).toHaveBeenCalled()
    expect(result.discard).toHaveBeenCalled()
  })

  it('warns that the instance is open to its network when a non-native mode is staged', () => {
    expect(find(render(state()).tree, props => props['data-testid'] === 'proxy-trust-warning')).toBeUndefined()
    const warning = find(render(state({ accessMode: field('open'), exposed: true })).tree, props => props['data-testid'] === 'proxy-trust-warning')
    expect(warning?.role).toBe('alert')
  })

  it('reports whether the host can be reached beyond loopback', () => {
    const local = render(state()).tree
    const remote = render(state({ offLoopback: true })).tree
    expect(find(local, props => props['data-testid'] === 'proxy-trust-reachable')?.children).toBe('loopbackOnly')
    expect(find(remote, props => props['data-testid'] === 'proxy-trust-reachable')?.children).toBe('reachable')
  })

  it('shows the proxy header fields only in proxy mode', () => {
    const native = render(state()).tree
    const proxy = render(state({ accessMode: field('proxy') })).tree
    expect(find(native, props => props.id === 'proxy-trust-proxyHeader')).toBeUndefined()
    expect(find(proxy, props => props.id === 'proxy-trust-proxyHeader')).toBeDefined()
    expect(find(proxy, props => props.id === 'proxy-trust-proxyValue')).toBeDefined()
  })

  it('shows the listener fields only while the extra listener is switched on', () => {
    const off = render(state()).tree
    const on = render(state({ listenEnabled: field('true') })).tree
    expect(find(off, props => props.id === 'proxy-trust-listenAddress')).toBeUndefined()
    expect(find(on, props => props.id === 'proxy-trust-listenAddress')).toBeDefined()
    expect(find(on, props => props.id === 'proxy-trust-listenPort')?.numeric).toBe(true)
  })

  it('stages a mode change and a cleared switch as the stored text', () => {
    const result = render(state())
    const control = find(result.tree, props => props.id === 'proxy-trust-access-mode')
    ;(control?.onChange as (next: string) => void)('open')
    expect(result.edit).toHaveBeenCalledWith('accessMode', 'open')

    const switchProps = find(result.tree, (props, type) => typeof type === 'function' && props.label === 'ownsHost')
    ;(switchProps?.onChange as (next: boolean) => void)(false)
    expect(result.edit).toHaveBeenCalledWith('ownsHost', 'false')
  })
})

describe('SectionBoundary', () => {
  const t = (key: string) => key
  const props = (settings: ReturnType<typeof state>) => ({
    t,
    useProxyTrustSettings: (selector: (value: ReturnType<typeof state>) => unknown) => selector(settings),
    edit: vi.fn(),
    resetField: vi.fn(),
    save: vi.fn(),
    discard: vi.fn(),
  } as never)

  it('passes the section through while nothing has failed', () => {
    const boundary = new SectionBoundary({ t, children: 'child-marker' })
    expect(boundary.render()).toBe('child-marker')
  })

  it('marks itself failed when a child throws', () => {
    expect(SectionBoundary.getDerivedStateFromError()).toEqual({ failed: true })
  })

  it('replaces the section with an alert once it has failed', () => {
    const boundary = new SectionBoundary({ t, children: null })
    boundary.state = { failed: true }
    const tree = boundary.render()
    expect(isValidElement(tree)).toBe(true)
    const alert = (tree as { props: { children: unknown } }).props.children
    expect(isValidElement(alert)).toBe(true)
    const alertProps = (alert as { props: Record<string, unknown> }).props
    expect(alertProps.role).toBe('alert')
    expect(alertProps['data-testid']).toBe('proxy-trust-crashed')
    expect(alertProps.children).toBe('crashed')
  })

  it('logs the failure instead of swallowing it', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const boundary = new SectionBoundary({ t, children: null })
    const error = new Error('boom')
    boundary.componentDidCatch(error, { componentStack: 'stack' } as never)
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('failed to render'), error, 'stack')
    spy.mockRestore()
  })

  it('registers the guarded slot rather than the bare section', () => {
    const tree = ProxyTrustSectionSlot(props(state()))
    expect(isValidElement(tree)).toBe(true)
    const slot = tree as { type: unknown; props: { children: unknown } }
    expect(slot.type).toBe(SectionBoundary)
    expect(isValidElement(slot.props.children)).toBe(true)
    expect((slot.props.children as { type: unknown }).type).toBe(ProxyTrustSection)
  })
})
