# dsh-proxy-trust

[简体中文](README.zh.md)

`dsh-proxy-trust` makes the DeepSeek Harness (DSH) web UI reachable from another device, a reverse proxy, a VPN such as Tailscale, or a container network — and lets you choose exactly who DSH admits: its own login (`native`, the default), a header your proxy adds (`proxy`), or anyone who passes DSH's host and origin checks (`open`).

It never replaces DSH's services. It registers one authentication provider on the connection service, can mark the page as owning its host, and can open a second TCP listener when DSH's own wildcard bind is the obstacle. Every switch is read per request, so saving a setting applies to the next request without a reload.

## How DSH admits a browser request

DSH answers two separate questions:

1. **Is this request from a trusted page authority?** A `Host`/`Origin` fence accepts `localhost`, the address DSH itself is bound to, and hosts passed to `--trusted-host`. A page opened under any other name is refused here.
2. **Does this request belong to the owner?** Identity comes from an authentication provider: the launch token cookie, a QR login link, or a provider a plugin registered.

This plugin only answers the second question. The fence is untouched, so a page reached under a proxy name still needs `--trusted-host app.example` (or `trustedHosts` in the profile). What changes is who gets in after the fence.

| `accessMode` | Who the plugin admits |
|---|---|
| `native` (default) | Nobody by itself: DSH's token and QR login decide. The plugin is inert. |
| `proxy` | A request carrying the header named by `proxyHeader`, with the value set by `proxyValue` when that is non-empty. For a proxy that authenticates users before DSH sees them. |
| `open` | Every request that already passed the fence. For a trusted LAN, a VPN, or a container network where reachability is the boundary. |

`open` and `proxy` admit the request as the **owner** of the DSH process: full access to tools, files, and sessions. Use them where the network itself is trusted, and let the plugin's warning remind you when the instance is reachable beyond loopback.

## Requirements

- DSH `>=0.4.0-rc.1 <0.5.0`. DSH 0.3.x named the service `connection.authentication` and is no longer supported; neither is 0.2.x.
- Node.js 22 or later (DSH 0.4.0 itself asks for 24.22.3+).

## Install

```sh
dsh plugin --profile web add dsh-proxy-trust
```

For a local checkout, the Plugin Manager's **Add plugin → local directory** points at the repository, or:

```sh
dsh plugin --profile dev add link:D:/path/to/dsh-proxy-trust
```

Settings appear under **Settings → Proxy Trust**.

## Settings

| Setting | What it does |
|---|---|
| `accessMode` | `native`, `proxy`, or `open`, as described above. |
| `proxyHeader` | Header name for `proxy` mode. Default `x-dsh-proxy-trust`; lowercased before comparison. |
| `proxyValue` | Value the header must carry in `proxy` mode. Empty accepts any value, which suits a proxy that overwrites the header. |
| `crossSiteNavigation` | Loads the page when a browser arrives from another site (a proxy's post-login redirect, such as Cloudflare Access, is a cross-site navigation and gets 403 from DSH 0.4's fence otherwise). Only a top-level `GET` of `/` or `/index.html` is relaxed, and it still goes through DSH's own Host check and credential verification; API calls, scripts and WebSockets stay refused. Default off. |
| `ownsHost` | Sets `__DSH_TRANSPORT__.ownsHost` on the page. DSH then treats the page as local — the settings document, "open configuration file", and the file browse action become available — even when it was opened under another address. Affects the next page load. |
| `listenEnabled` | Opens a second TCP listener and forwards it to DSH's own listener, providing wildcard or network binding without changing DSH's bind address. |
| `listenAddress` | Address for the extra listener. Empty or `0.0.0.0` means every IPv4 interface; use `::` for IPv6. |
| `listenPort` | Port for the extra listener. Default `3081`; it must differ from DSH's port. |
| `listenAllow` | Addresses or CIDR ranges allowed to use the extra listener. Empty allows anyone who can reach the port; a non-empty list with no valid entry allows nobody. |

The same values can be written in the profile patch:

```yaml
# $DSH_HOME/profiles/<name>/cordis.patch.yml
- id: proxy-trust
  name: dsh-proxy-trust
  config:
    accessMode: proxy
    proxyValue: change-me
    ownsHost: true
```

Do not rename the row ID: `proxy-trust` is also the settings namespace the UI uses.

## Scenarios

### Another machine on the LAN or a Tailscale network

```sh
# Bind the address that machine can reach; the bind address itself passes the fence.
dsh --profile web --host 192.168.1.20 --port 3080
```

Open `http://192.168.1.20:3080` from the other machine. The page is not loopback there, so `ownsHost` decides whether DSH's local-only features work. Login is whatever `accessMode` says: keep `native` and open the printed token URL, or set `open` to admit the machine without a token.

### Behind an authenticating reverse proxy

```sh
dsh --profile web --trusted-host app.example      # proxy terminates TLS itself
```

Set `accessMode: proxy` and configure the proxy to overwrite the header on every request, and to strip it from client-supplied input:

```nginx
proxy_set_header X-DSH-Proxy-Trust "change-me";
```

Cloudflare Access, Authelia, oauth2-proxy, and similar gateways work the same way. `--host` may stay `127.0.0.1`; the proxy is the only path to DSH.

### Containers

A container port published on loopback (`docker run -p 127.0.0.1:3080:3080`) needs nothing else: the browser still talks to `127.0.0.1`, the forwarded `Host` stays loopback, and DSH's own login works. Publishing on a LAN address (`-p 0.0.0.0:3080:3080`) makes the authority non-loopback: add it to `--trusted-host` (or the plugin's `open`/`proxy` mode for admission) and set `ownsHost` if the local-only features matter. Inside the container, bind a concrete address such as `--host $(hostname -i)`: DSH refuses wildcard binds, and the extra listener exists for exactly that case.

### Wildcard bind

DSH rejects `0.0.0.0`/`::` because they would expose every interface at once. `listenEnabled` works around it with a plain TCP forwarder inside the DSH process. It passes HTTP, WebSocket, and TLS traffic through without interpreting it, so DSH still performs its own host, origin, and authentication checks.

Consequences:

- DSH sees forwarded connections as coming from its own listener, usually `127.0.0.1`. The plugin uses the real client address for `listenAllow` and refusal logs.
- A remote client can send `Host: localhost` through a listener exposed beyond loopback. The host header is not an access boundary; use `listenAllow`, a firewall, or an authenticating proxy.
- The listener accepts up to 512 simultaneous connections.
- An invalid address, a port already in use, or a missing bind permission produces a warning. DSH keeps running.
- Firewall rules and container port mappings remain your responsibility.

## Security

`proxy` and `open` admit requests as the owner of the DSH process. Anyone who can reach an accepted address can run tools, read files, and start sessions. Use them when the boundary is the LAN, the VPN, or the proxy — not on a network you would not hand a shell.

- The plugin warns in Settings and in the DSH log when a non-native mode is active and the instance is reachable beyond loopback.
- In `proxy` mode the proxy must strip incoming copies of `proxyHeader` and set its own. Otherwise a client can forge the header and admit itself.
- With the extra listener, restrict `listenAllow`; `Host` checks alone do not limit who connects.

## Compatibility

The plugin uses public extension points: `connection:authentication.register(provider)` for admission, `__DSH_TRANSPORT__.ownsHost` for the page contract, and `webServer.port`/`webServer.host` for the forwarder target. It wraps no private members.

If the installed DSH does not expose the authentication registration (a very different build), the plugin warns once and stays out of the way instead of stopping DSH. Unloading it unregisters the provider and disposes the peer it created.

## Development

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` includes socket tests that open loopback listeners and need an environment that permits local network binding. The client bundle is built by `tsdown`; DSH provides React from its own module table, so never add a second copy to the bundle.
