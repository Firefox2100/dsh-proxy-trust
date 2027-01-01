# dsh-proxy-trust

[English](README.md)

`dsh-proxy-trust` 让 DeepSeek Harness（DSH）的 Web UI 可以从另一台设备、反向代理、Tailscale 之类的 VPN 或容器网络访问，并且由你决定 DSH 接纳谁：DSH 自己的登录（`native`，默认）、代理添加的请求头（`proxy`），或任何通过了 DSH 主机与来源校验的请求（`open`）。

它不替换 DSH 的任何服务：在 connection 服务上注册一个身份提供者，可选地把页面标记为「拥有自己的 host」，在 DSH 拒绝通配绑定时再开一个 TCP 监听器转发过去。每个开关都在每次请求时读取，保存后下一次请求即生效，无需重载。

## DSH 如何决定是否放行一个浏览器请求

DSH 回答两个独立的问题：

1. **请求来自可信的页面地址吗？** 一道 `Host`/`Origin` 围栏接受 `localhost`、DSH 自己绑定的地址，以及 `--trusted-host` 列出的主机名。用其他名字打开的页面在这一步就被拒绝。
2. **请求属于 owner 吗？** 身份来自身份提供者：启动令牌 cookie、扫码登录链接，或插件注册的提供者。

本插件只回答第二个问题，不碰围栏：通过代理域名访问的页面仍然需要 `--trusted-host app.example`（或 profile 里的 `trustedHosts`）。改变的是围栏之后谁能进来。

| `accessMode` | 插件放行谁 |
|---|---|
| `native`（默认） | 谁都不由插件放行：DSH 的令牌与扫码登录说了算，插件处于静默状态。 |
| `proxy` | 携带 `proxyHeader` 指定请求头的请求；`proxyValue` 非空时值必须相等。用于「代理先鉴权，再把请求交给 DSH」的部署。 |
| `open` | 任何已经通过围栏的请求。用于可信局域网、VPN，或以可达性为边界的容器网络。 |

`open` 与 `proxy` 把请求当作 DSH 进程的 **owner** 放行：可调用工具、读写文件、开启会话。请只在「网络本身就是边界」的地方使用，并留意插件在可越出回环时给出的告警。

## 要求

- DSH `>=0.4.0-rc.1 <0.5.0`。DSH 0.3.x 的服务名为 `connection.authentication`，已不再支持；0.2.x 同样不支持。
- Node.js 22 或更新（DSH 0.4.0 本身要求 24.22.3+）。

## 安装

```sh
dsh plugin --profile web add dsh-proxy-trust
```

本地 checkout 可以用 Plugin Manager 的 **Add plugin → 本地目录**指向仓库，或：

```sh
dsh plugin --profile dev add link:D:/path/to/dsh-proxy-trust
```

设置位于 **Settings → Proxy Trust**（中文界面为「代理信任」）。

## 配置项

| 配置项 | 作用 |
|---|---|
| `accessMode` | `native`、`proxy`、`open`，含义见上表。 |
| `proxyHeader` | `proxy` 模式读取的请求头名，默认 `x-dsh-proxy-trust`；比较前统一转小写。 |
| `proxyValue` | `proxy` 模式要求的请求头值。留空表示接受任意值，适合由代理覆盖写入的场景。 |
| `crossSiteNavigation` | 浏览器从其它站点跳转而来（例如 Cloudflare Access 等代理的登录后重定向属于跨站导航，DSH 0.4 的栅栏默认返回 403）时仍加载页面。只放宽对 `/` 或 `/index.html` 的顶层 `GET`，并且仍经过 DSH 自己的 Host 检查和凭证验证；API 调用、脚本和 WebSocket 仍被拒绝。默认关闭。 |
| `ownsHost` | 在页面上设置 `__DSH_TRANSPORT__.ownsHost`，DSH 于是把页面当作本机页面：设置文档、「打开配置文件」、文件浏览等本机能力可用，即使页面是用其他地址打开的。下次加载页面时生效。 |
| `listenEnabled` | 额外开一个 TCP 监听器并转发到 DSH 自己的监听器，在 DSH 不支持通配绑定时提供网络绑定。 |
| `listenAddress` | 额外监听器的地址。留空或 `0.0.0.0` 表示所有 IPv4 接口；IPv6 用 `::`。 |
| `listenPort` | 额外监听器的端口，默认 `3081`，必须与 DSH 的端口不同。 |
| `listenAllow` | 允许使用额外监听器的地址或 CIDR 网段。留空表示不限制；非空但没有任何有效条目时谁都不放行。 |

同样的值也可以写进 profile 的 patch：

```yaml
# $DSH_HOME/profiles/<name>/cordis.patch.yml
- id: proxy-trust
  name: dsh-proxy-trust
  config:
    accessMode: proxy
    proxyValue: change-me
    ownsHost: true
```

不要改行 ID：`proxy-trust` 同时也是 UI 使用的设置命名空间。

## 使用场景

### 局域网里的另一台机器，或 Tailscale

```sh
# 绑定那台机器能访问到的地址；绑定地址本身就能通过围栏校验。
dsh --profile web --host 192.168.1.20 --port 3080
```

在另一台机器上打开 `http://192.168.1.20:3080`。对端页面不是回环地址，能否使用 DSH 的本机功能由 `ownsHost` 决定。登录方式由 `accessMode` 决定：保持 `native` 就在那台机器上打开 DSH 打印的带令牌 URL；设成 `open` 则无需令牌直接接纳。

### 带身份验证的反向代理之后

```sh
dsh --profile web --trusted-host app.example      # TLS 由代理终结
```

设置 `accessMode: proxy`，并让代理在每个请求上覆盖该请求头，同时剥离客户端自带的同名头：

```nginx
proxy_set_header X-DSH-Proxy-Trust "change-me";
```

Cloudflare Access、Authelia、oauth2-proxy 等网关同理。`--host` 可以保持 `127.0.0.1`，代理是通往 DSH 的唯一路径。

### 容器

把容器端口发布在回环上（`docker run -p 127.0.0.1:3080:3080`）不需要任何额外配置：浏览器仍然访问 `127.0.0.1`，转发后的 `Host` 仍是回环，DSH 自己的登录可用。发布到局域网地址（`-p 0.0.0.0:3080:3080`）后地址不再是回环：需要把它加进 `--trusted-host`（放行则由本插件的 `open`/`proxy` 模式负责），需要本机功能时再打开 `ownsHost`。容器内要用 `--host $(hostname -i)` 之类绑定具体地址：DSH 拒绝通配绑定，这正是额外监听器存在的场景。

### 通配绑定

DSH 拒绝 `0.0.0.0`/`::`，因为那会一次暴露所有接口。`listenEnabled` 用 DSH 进程内的纯 TCP 转发器绕开它：HTTP、WebSocket、TLS 原样透传，不解析流量，主机、来源、认证检查仍由 DSH 执行。

随之而来的几点：

- DSH 把转发的连接看作来自自己的监听器（通常是 `127.0.0.1`）。插件仍用真实客户端地址做 `listenAllow` 判断与拒绝日志。
- 远端客户端可以对着暴露在回环之外的监听器发送 `Host: localhost`。Host 头从来不是访问边界，请用 `listenAllow`、防火墙或带身份验证的代理。
- 监听器上限 512 个并发连接。
- 地址非法、端口被占用、缺少绑定权限时只告警，DSH 照常运行。
- 防火墙规则与容器端口映射仍由你负责。

## 安全

`proxy` 与 `open` 会把请求当作 DSH 进程的 owner 放行。任何能访问到被接纳地址的人都能调用工具、读取文件、开启会话。只在你愿意直接交出 shell 的边界内使用——局域网、VPN、或代理。

- 非 `native` 模式且实例可从回环之外访问时，设置页与 DSH 日志都会给出告警。
- `proxy` 模式下代理必须剥离客户端自带的 `proxyHeader` 并写入自己的值，否则客户端可以伪造请求头放行自己。
- 用额外监听器时务必限制 `listenAllow`；仅靠 `Host` 校验并不能限制谁能连上。

## 兼容性

插件只使用公开扩展点：用 `connection:authentication.register(provider)` 接纳请求，用页面契约 `__DSH_TRANSPORT__.ownsHost` 声明本机页面，用 `webServer.port`/`webServer.host` 定位转发目标。不包装任何私有成员。

如果安装的 DSH 不提供该认证注册接口（差异很大的构建），插件只告警一次并保持静默，而不是让 DSH 起不来。卸载时注销提供者并释放它创建的 peer。

## 开发

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` 包含会打开回环监听器的 socket 用例，需要允许本地网络绑定的环境。客户端产物由 `tsdown` 构建；React 由 DSH 的模块表提供，不要把另一份 React 打进 bundle。
