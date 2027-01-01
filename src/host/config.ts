import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { ACCESS_MODES, DEFAULT_PROXY_HEADER } from '../shared/access.ts'
import { DEFAULT_LISTEN_ADDRESS, DEFAULT_LISTEN_PORT } from '../shared/net.ts'

/**
 * Every field is live (volatile): the Settings section edits them and they
 * take effect on the next request without reloading the plugin. Remote access
 * is off by default: `accessMode` stays `native`.
 */
export interface Config {
  /** How a request becomes the owner: DSH's own login, a proxy header, or anyone who can reach the port. */
  accessMode: Volatile<string>
  /** Header a reverse proxy adds in `proxy` mode. */
  proxyHeader: Volatile<string>
  /** When non-empty, `proxy` mode requires this exact header value. */
  proxyValue: Volatile<string>
  /** Let DSH load the page when another site sent the browser here, such as a proxy's post-login redirect. */
  crossSiteNavigation: Volatile<boolean>
  /** Tell the browser this page runs on the machine that owns the instance, unlocking features meant for local use. */
  ownsHost: Volatile<boolean>
  /** Also listen on `listenAddress:listenPort` and forward every connection to DSH's own listener. */
  listenEnabled: Volatile<boolean>
  /** Address the extra listener binds; `0.0.0.0` (every IPv4 interface) when empty. */
  listenAddress: Volatile<string>
  /** Port the extra listener binds; `0` lets the system assign one. */
  listenPort: Volatile<number>
  /** Peers (addresses or CIDR ranges) allowed to use the extra listener; empty allows everyone. */
  listenAllow: Volatile<string[]>
}

export const Config = z.object({
  accessMode: z.union([...ACCESS_MODES]).default('native').volatile(),
  proxyHeader: z.string().default(DEFAULT_PROXY_HEADER).volatile(),
  proxyValue: z.string().default('').volatile(),
  crossSiteNavigation: z.boolean().default(false).volatile(),
  ownsHost: z.boolean().default(false).volatile(),
  listenEnabled: z.boolean().default(false).volatile(),
  listenAddress: z.string().default(DEFAULT_LISTEN_ADDRESS).volatile(),
  listenPort: z.natural().max(65535).default(DEFAULT_LISTEN_PORT).volatile(),
  listenAllow: z.array(String).default([]).volatile(),
})
