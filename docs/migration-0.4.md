# 迁移到 DSH 0.4.x：设计记录

本文件记录 `dsh-proxy-trust` 从 DSH 0.3.0（rc.1）迁移到 0.4.0（rc.2，该系列最后一个 RC）时的判断。面向维护者；使用者文档见 `README.md` / `README.zh.md`。0.2.0 版本从未发布，所以版本号不变，只是支持范围从 0.3.x 换成 0.4.x。

## 一、比较范围

`git diff dsh-v0.3.0-rc.1 dsh-v0.4.0-rc.2`，只看本插件依赖的部分：`client/connection`、`host/webserver`、`bundle/web-app`、`host/authentication-token`、`client/ui-settings`、`client/ui-primitives`、`client/ui-slots`。另对照了 `dsh-v0.4.1-alpha.1`，其中 connection / webserver / web-app 的改动与本插件无关（`fiber.uid === null` 改为 `fiber.isDisposed`、默认 preset、通知插件）。

## 二、唯一的破坏性改动：子服务名

带点的子服务名全部改成冒号：

| 0.3.x | 0.4.x |
| --- | --- |
| `connection.authentication` | `connection:authentication` |
| `remote.settings` | `remote:settings` |

`0.4.0-alpha.1` 起生效（`0.3.0-rc.5` 仍是点号）。本插件注入的是旧名：插件照常加载，但 `ctx.inject` 永远等不到服务，访问模式悄悄不生效，DSH 自己的令牌登录照旧。这类失败没有任何报错，所以升级后一定要看启动日志里有没有那条 “access mode is …” 警告（它只在注入成功后才打印）。

- 旧名和新名无法在同一个注入里兼容（`inject` 列表要求服务存在），所以**直接放弃 0.3.x**，`engines.dsh` 与 peer 范围改为 `>=0.4.0-rc.1 <0.5.0`。
- 客户端半边没有用到带点服务名（`remote.settings` 由 `ui-settings` 自己注入），无需改动。

## 三、仍然需要本插件的原因（0.4.0-rc.2 核对）

| 能力 | 0.4.0-rc.2 | 结论 |
| --- | --- | --- |
| 跳过令牌/Cookie 登录 | 仍只有 `authentication-token` 一个默认验证器，无「信任代理」开关 | 保留访问模式 |
| 通配绑定 `0.0.0.0` / `::` | `--host` 解析器与 `WebServer.Config` 仍拒绝 | 保留额外监听器 |
| Host / 跨站栅栏 | `api-request-trust.ts` 逻辑未变，但 0.4.0 起也套用到首页（见第四节） | `--trusted-host` 仍是官方做法；跨站导航由 `crossSiteNavigation` 处理 |
| `ownsHost` | `client-connection/src/client/index.ts` 仍读取并用于 `isLoopback` | 保留 |
| 设置页扩展点 | `settings.section`、`configForms.whileServed`、`SettingsFormModel` 等均在 | 无变化 |

`/connect?token=` 路由现在完全属于 `authentication-token` 插件（README 第 55 行），我们的验证器不影响它：访问模式下带代理头访问 `/connect` 仍是 401，这是预期；浏览器走首页与 `/api`、WebSocket。

## 四、0.4.0 新出现的问题：首页也被跨站栅栏拦截，以及新增的 `crossSiteNavigation`

0.3 时期的实测是「首页没有 Host/跨站栅栏」；0.4.0 起 Connection 对**所有**带鉴权策略（`anonymous` 与 `required`）的路由统一做来源检查（`rpc-host.ts` 中 `webserver/authorize` 监听器，README「Browser authentication and request trust」一节）。实测：`Sec-Fetch-Site: cross-site` 的首页导航返回 403，其余取值（`none`/`same-origin`/`same-site`）返回 200。

这正是 Cloudflare Access 等代理「登录后重定向回来」的那一次导航（来源是 `*.cloudflareaccess.com`，属于 cross-site），之后的请求都是同源，所以只有第一次落地会 403。

0.3 迁移时删掉的 `crossSiteNavigation` 因为没有钩子而无法实现；0.4.0 下公开手段够用：

- `webserver/authorize` 是 bail 事件，先注册者先决定；cordis 的 `ctx.on(name, fn, { prepend: true })` 可以排在 Connection 自己的监听器前面。
- `ctx.connection.admit(request)` 是公开 API：先做来源检查，再问各凭证验证器要 Peer。

做法（`src/host/navigation.ts`）：只对 `GET`、`/` 或 `/index.html`、`Sec-Fetch-Site: cross-site`、`Sec-Fetch-Mode: navigate`、`Sec-Fetch-Dest: document` 的请求，把 `sec-fetch-site` 换成 `none` 后交给 `connection.admit`，再把结果原样映射为 `allow`/`deny`。其余请求一律返回 `undefined`，落到 Connection 自己的监听器。因此：

- Host 栅栏、Origin 检查、凭证验证都照常生效；被放宽的只有「另一个站点把浏览器带到这里」这一个标记。
- 脚本、API、WebSocket 升级、非 GET、非导航请求仍是 403。
- 默认关闭，设置页「允许从其它站点跳转进入」，实时生效（每次请求读取配置）。
- 仅放宽首页是有意的：首页之后的资源和 API 调用都是同源请求，不需要放宽。

实测（dsh 0.4.0-rc.2，回环）：关闭时该导航 403；开启后 200；`Host: evil.example`、带外站 `Origin`、POST、`/api` 导航、`Sec-Fetch-Mode: cors` 仍是 403。浏览器里首页无需令牌即可加载，设置页「Remote access」显示新开关。**尚未**用真实的 Cloudflare Access 验证。

## 五、改动清单

- `src/host/index.ts`、`src/host/access.ts`、`tests/apply.test.ts`：服务名 `connection:authentication`。
- `package.json`：`engines.dsh` 与 peer 范围；devDependencies 的 `@deepseek-ai/dsh-*` 固定到 `0.4.0-rc.2`。
- `pnpm-workspace.yaml`：`@deepseek-ai/dsh` override 改为 `0.4.0-rc.2`。
- 两份 README：要求、「公开扩展点」一节、`crossSiteNavigation` 设置项。
- 新增 `src/host/navigation.ts`、`tests/navigation.test.ts`，`config.ts`、设置页字段与八种语言文案。

## 六、验证（dsh 0.4.0-rc.2，`dsh-dev-home` 的 `proxy-trust-dev` 档案，仅回环）

- `pnpm typecheck`、`pnpm test`（113 项）、`pnpm build` 通过，类型取自 0.4.0-rc.2 的包。
- `--dump-config`：bundle 通过版本门槛，行 `proxy-trust` 出现在 `# == dsh-proxy-trust`。
- `accessMode: proxy`（头 `x-dsh-proxy-trust: s3cret`）启动，打印访问模式警告，说明注入成功。
- 无头 / 错误头：首页与 `/api` 401；正确头：首页 200，WebSocket 升级 101。
- 正确头但 `Host: evil.example`，或带 `Sec-Fetch-Site: cross-site`：`/api` 403（栅栏未被绕过）。
- 页面注入的 `__DSH_PROXY_TRUST__` 仍在。

- 额外监听器（`127.0.0.2:38082`，回环别名，未做通配绑定）：首页 200，伪造 `Host` 403。
- 浏览器：设置页「Remote access」渲染正常。

未验证：通配绑定（`0.0.0.0`）在 0.4.0 下的转发（代码路径未改动，只用 `webServer.host/port`）；真实的 Cloudflare Access。
