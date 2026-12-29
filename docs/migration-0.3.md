# 迁移到 DSH 0.3.x：设计记录

本文件记录 `dsh-proxy-trust` 从 0.2.2 契约迁移到 DSH 0.3.0（rc.1）时做出的判断与取舍。面向维护者；使用者文档见 `README.md` / `README.zh.md`。

## 一、0.3.0 把哪些能力变成了原生能力

0.2.2 时代这个插件要补的洞，0.3.0 已经补了一部分，我们必须让位：

| 本插件 0.2.x 的做法 | 0.3.0 的原生做法 | 结论 |
| --- | --- | --- |
| `hosts` / `hostsAny` 改 `connection.trustedHosts` 放行任意 Host、忽略 `allowAuthorities` | `--trusted-host <authority...>`（web profile 的 `web-startup` 收集，Connection 读取）；且**绑定地址本身自动被 Host 栅栏接受** | **删除**。用 `--trusted-host`，或直接 `--host <具体网卡地址>` |
| `skipAuth` 换掉 `browserAuth` 五个方法，等于对所有人跳过登录 | 未提供「关掉认证」的开关；但提供了凭证验证器注册点，以及二维码/令牌登录 | **改为访问模式**（见第二节） |
| `peerAllow` 在 `webServer.server` 的 `connection` 事件上按对端 IP 拒绝 | 无公开等价物：`ConnectionTrustRequest.socket` 只有 `destroyed`，拿不到 `remoteAddress` | **删除**。IP 级限制交给防火墙，或本插件的 `listenAllow`（我们自己的转发器，公开 API） |
| `crossSiteNavigation` 包装 `connection.isTrusted` 去掉 `sec-fetch-site` 标记 | `connection` 不再暴露 `isTrusted`；Host/Origin 判定收进私有 `isTrustedApiRequest`，`webserver/authorize` 是 bail 事件、Connection 先注册，无法在外部改写 | **删除**。跨站顶层导航请走反代或直接在同站点内使用 |
| `listenEnabled` 额外 TCP 监听 | 仍拒绝通配绑定（`0.0.0.0`/`::`），但支持绑定**具体**网卡地址 | **保留**。它的价值变成：容器/Docker（容器内只有一个网卡地址，主机映射端口）、通配监听、以及按来源 IP 的 `listenAllow` |
| `ownsHost` 注入 `<head>` 脚本设置 `__DSH_TRANSPORT__.ownsHost` | 仍被读取（`dsh-client-connection/src/client/index.ts:117,275`）；DSH 自己的 desktop 载体就是这么设的 | **保留**。语义：这台机器上的 DSH 归页面使用者所有 |
| 用 `webserver/index-inject` 塞 `global` 暴露 CLI 的可信 host | 事件仍在（`(table, peer)`），但 `--trusted-host` 已由 DSH 自己处理 | **改为**只暴露最小只读事实（见第五节） |

## 二、访问模式（取代 `skipAuth`）

0.3.0 的认证入口是公开契约：

- `ctx.connection.admit(request)`：先做 Host/Origin 栅栏，再按注册顺序问每个凭证验证器要 Peer。
- `ctx['connection.authentication'].register(provider)`：追加一个 `AuthenticationProvider`，`authenticate(request): PeerScope | undefined`。
- `ctx.connection.createPeer({ principal: { kind: 'owner' } })`：建一个属于本插件的 owner Peer，随 Context 销毁。

本插件的做法：注册一个验证器，按配置决定是否交出一个 owner Peer。

```
accessMode:
  native  —— 不注册任何验证器。只有 DSH 自己的令牌/二维码登录有效（默认）
  proxy   —— 请求带指定请求头（可要求固定的值）时放行；供反向代理前置认证后注入
  open    —— 任何通过 Host/Origin 栅栏的请求都放行（局域网、VPN、容器）
```

要点：

- 我们**不**绕过 Host/Origin 栅栏，也**不**伪造 `Peer` 之外的东西；放行只是「这个请求算作这台机器的 owner」。
- 验证器排在已注册的验证器之后：DSH 令牌登录仍然先被尝试，令牌有效的请求不会走到我们这里。
- `proxy` 模式的请求头必须由反代注入并且反代负责剥掉客户端自带的同名头（与 `X-Forwarded-*` 的信任模型一致）。默认头名 `x-dsh-proxy-trust`。
- 所有模式都不改变「谁是 owner」：0.3.0 里没有第二类主体（唯一的非 owner 主体 `share-viewer` 属于 liveshare 实验包），所以放行 = 完整 owner 权限。

## 三、额外监听器（保留，理由变了）

0.3.0 允许 `--host <具体地址>`，所以「本机局域网直连」不再需要本插件。但以下情况仍需要：

- **容器**：容器内只有 `0.0.0.0` 能接收主机转发的连接，而 DSH 拒绝通配绑定；容器内可用 `--host $(hostname -i)`，但地址可能不稳定（DHCP、多网卡）。
- **按来源 IP 限制**：`listenAllow` 在我们自己的转发器上做，用公开 API；DSH 没有等价能力。
- **绑定 `/etc/hosts` 之外的地址**：不想改 DSH 启动参数时。

转发器仍是纯 TCP 管道（不解析 HTTP），因此：

- 它**不是**认证层；Host/Origin 栅栏、认证、CSP 都由 DSH 处理。
- 经它进来的连接，DSH 看到的上游是回环，所以 `--trusted-host` 要写浏览器实际使用的 authority（例如 `192.168.1.5:3081`），否则栅栏会拒绝。
- `listenAllow` 是唯一的来源限制。`listenPort` 是独立端口（默认 3081）；填 `0` 让系统分配随机端口，日志与设置页会显示实际端口。

## 四、页面能力（`ownsHost`）

0.3.0 客户端把「页面所在主机是否归属于使用者」表达为 `ctx.connection.isLoopback`：

```
isLoopback = __DSH_TRANSPORT__.ownsHost === true || pageLocation === undefined || isLoopbackHostname(pageLocation.hostname)
```

它决定若干特权面：设置文档的编辑（`dsh-client-ui-settings-general`）、api-gateway 的 host facts、目录选择器的 browse 模式。桌面端载体自己就设 `ownsHost: true`；通过 `dsh web --host <网卡地址>` 打开的非回环页面默认是 `false`。

`ownsHost` 开关维持原语义：打开后由本插件向 `<head>` 注入一行脚本，把 `__DSH_TRANSPORT__.ownsHost` 设为 `true`。只对「访问者就是这台机器的使用者」的部署打开。

## 五、暴露给客户端的事实

`webserver/index-inject` 的 `global` 行仍可用来给页面塞少量只读事实。本插件只暴露：

```ts
{ offLoopback: boolean }   // 服务是否可从非回环地址访问（绑定地址非回环，或额外监听器开启）
```

设置页据此在「非 native 模式 + 可被远程访问」时显示风险提示；语言文案在客户端。

## 六、不做的事

- 不重新实现 Host/Origin 栅栏（读私有 `isTrustedApiRequest` 或改 `sec-fetch-*`）。
- 不按来源 IP 过滤 DSH 自己的监听器（无公开 API）。
- 不实现 CSRF 特例放行（`webserver/authorize` 是 bail 事件，我们拿不到它之前的判定）。
- 不提供第二类主体或多用户：0.3.0 只有 owner。

## 七、升级验证清单（发版前）

1. `ctx.connection` 仍有 `admit` / `createPeer` / `authentication`；`AuthenticationProvider` 签名不变。
2. `webserver` 仍拒绝通配绑定，仍有 `port`/`host` getter。
3. `webserver/index-inject` 仍是 `(table, peer)`，`webserver/authorize` 仍是 bail。
4. `ownsHost` 仍被客户端读取，`settings.section` 注册契约不变。
5. `pnpm typecheck && pnpm test && pnpm build`。
6. 在 dev profile 里逐项实测：三种访问模式、额外监听器 + `listenAllow`、`ownsHost`、卸载还原。

## 八、当前状态

- 0.2.0 已在 DSH `0.3.0-rc.1` 上通过 `typecheck` / `test`（108 例）/ `build`，并以 `application: applied` 装进 `desktop` profile。
- 已用 scratch profile `dsh-smoke`（脚本化启动 + HTTP 探测）在 `0.3.0-rc.1` 上完成 host 侧运行时验证：
  - `native`：LAN 地址 `http://192.168.0.53:3099/` 返回 `401`，插件全程静默，登录仍归 DSH 的 token 认证。
  - `open`：同一地址返回 `200` 并下发带有 boot graph 的页面；boot graph 里出现 `{"id":"dsh-proxy-trust","url":"plugins/??dsh-proxy-trust/client.js&rev=…"}`。
  - `proxy`：带 `x-dsh-user: alice` 返回 `200`；缺头或值不匹配返回 `401`；stderr 出现一次性 `access mode is "proxy"` 告警。
  - 栅栏未被绕过：`Host: evil.example` 仍被 DSH 判 `403`。
  - 客户端产物可被服务：`plugins/??dsh-proxy-trust/client.js` 与 `plugins/??@deepseek-ai/dsh-client-ui-primitives/client.js` 均返回 `200`（后者 1.6 MB），说明 primitives 的 `/client` specifier 在 web shell 的模块表里可解析。
  - 额外监听器：`listenAllow: ['10.0.0.0/8']` 时经 `192.168.0.53:3081` 的连接被拒，日志为 `extra listener: refused 1 connection(s) not on the allowlist, latest from 192.168.0.53`；同一次启动里 `3099` 仍正常。
- **仍需人工在浏览器里确认**的只剩视觉层：设置面板在 GUI 里渲染、`ownsHost` 注入脚本对本地设置可见性的影响。功能层已验证。
- 0.2.x 的 `hosts`/`skipAuth`/`crossSiteNavigation`/`peerAllow` 代码已删除，旧配置层不会报错但也不再有效果。
