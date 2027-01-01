import type { Context } from '@deepseek-ai/cordis'
// Type-only: these declare the `connection` service and the `loader/volatile-update` and `webserver/index-inject` events.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { EXPOSURE_GLOBAL, toAccessMode, type ProxyTrustExposure } from '../shared/access.ts'
import { DEFAULT_LISTEN_ADDRESS, isLoopbackAddress, normalizeBindAddress } from '../shared/net.ts'
import { installAccess, type AuthenticationLike, type ConnectionLike } from './access.ts'
import { Config } from './config.ts'
import { Forwarder } from './forwarder.ts'
import { admitCrossSiteNavigation, type AdmitLike, type NavigationRequest } from './navigation.ts'

export const name = 'dsh-proxy-trust'

/**
 * Declares the page owns its host. The browser half of the connection reads
 * `__DSH_TRANSPORT__.ownsHost` once, and then treats the page as local whatever
 * address it was opened under; DSH's own desktop carrier sets the same flag.
 */
const OWNS_HOST_SCRIPT = 'globalThis.__DSH_TRANSPORT__=Object.assign({},globalThis.__DSH_TRANSPORT__,{ownsHost:true});'

export { Config }

/** One row of the index injection table; narrowed to what this plugin pushes. */
type IndexRow =
  | { kind: 'global'; name: string; value: unknown }
  | { kind: 'script'; placement: 'head'; text: string }

/**
 * Bring DSH to a reverse proxy, a VPN or a container network.
 *
 * Nothing here is required at load: the access provider attaches once
 * `connection:authentication` exists and reports, rather than throws, when the
 * installed DSH exposes a different shape. Every switch is read per request,
 * so edits made in Settings (or the profile patch) apply without a reload.
 * @param ctx - plugin context.
 * @param config - live settings.
 */
export function apply(ctx: Context, config: Config): void {
  // The loader delivers `loader/volatile-update` only to listeners on the plugin's own context, not to
  // those registered inside an `inject` callback, so the callbacks publish their handlers here.
  const onConfigChange = new Set<() => void>()
  ctx.on('loader/volatile-update', () => { for (const handler of [...onConfigChange]) handler() })
  const subscribe = (handler: () => void): (() => void) => {
    onConfigChange.add(handler)
    return () => { onConfigChange.delete(handler) }
  }
  // The web profile mounts no logger sink, so a warning would vanish; print it as well.
  const warn = (message: string): void => {
    ctx.logger.warn(`dsh-proxy-trust: ${message}`)
    console.warn(`dsh-proxy-trust: ${message}`)
  }
  const accessMode = () => toAccessMode(config.accessMode.get()) ?? 'native'

  ctx.inject(['connection', 'connection:authentication', 'webServer'], (c) => {
    const uninstall = installAccess(
      c.connection as unknown as ConnectionLike,
      c['connection:authentication'] as unknown as AuthenticationLike,
      {
        settings: () => ({ mode: accessMode, header: () => config.proxyHeader.get(), value: () => config.proxyValue.get() }),
        warn,
      },
    )
    if (uninstall !== undefined) c.effect(() => uninstall, 'dsh-proxy-trust: access provider')

    // Asked before Connection's own listener (prepend), but only ever relaxes one marker on one request shape;
    // everything else returns undefined and falls through to it.
    c.on('webserver/authorize', (request, _policy) => admitCrossSiteNavigation(
      c.connection as unknown as AdmitLike,
      request as unknown as NavigationRequest,
      config.crossSiteNavigation.get(),
    ) as never, { prepend: true })

    // Say once, per transition, that this instance now signs every visitor in.
    let warned = false
    const check = (): void => {
      const now = accessMode() !== 'native'
      if (now && !warned) {
        warn(`access mode is "${accessMode()}": every request that passes DSH's host and origin checks is admitted as the owner`)
      }
      warned = now
    }
    check()
    c.effect(() => subscribe(check), 'dsh-proxy-trust: access warning')
  })

  ctx.inject(['webServer'], (w) => {
    // Whether a request from another address can reach this instance: the
    // bound address itself, or an extra listener that is not loopback-only.
    const offLoopback = (): boolean => {
      const bound = normalizeBindAddress(w.webServer?.host ?? '')
      if (bound !== undefined && !isLoopbackAddress(bound)) return true
      if (!config.listenEnabled.get()) return false
      const address = normalizeBindAddress(config.listenAddress.get() || DEFAULT_LISTEN_ADDRESS)
      return address !== undefined && !isLoopbackAddress(address)
    }

    const forwarder = new Forwarder({
      settings: () => ({
        enabled: config.listenEnabled.get(),
        address: config.listenAddress.get(),
        port: config.listenPort.get(),
        allow: config.listenAllow.get(),
      }),
      upstream: () => {
        const port = w.webServer.port
        return port === undefined ? undefined : { host: w.webServer.host, port }
      },
      info: (message) => { console.info(`dsh-proxy-trust: ${message}`) },
      warn,
    })
    // The listener lives and dies with the web server it forwards to.
    w.effect(() => {
      void forwarder.sync()
      return () => forwarder.dispose()
    }, 'dsh-proxy-trust: extra listener')
    w.effect(() => subscribe(() => { void forwarder.sync() }), 'dsh-proxy-trust: extra listener updates')

    w.on('webserver/index-inject', (table) => {
      const rows = table as IndexRow[]
      const exposure: ProxyTrustExposure = { offLoopback: offLoopback() }
      rows.push({ kind: 'global', name: EXPOSURE_GLOBAL, value: exposure })
      // Read once when the page loads; merged into whatever transport declaration already exists.
      if (config.ownsHost.get()) rows.push({ kind: 'script', placement: 'head', text: OWNS_HOST_SCRIPT })
    })
  })
}
