# AGENTS.md

给在本仓库工作的 agent 的说明。人读 `README.md` / `README.zh.md`；这里写的是设计意图、结构、开发方式、以及容易踩的坑。

## 这个仓库是什么

`dsh-proxy-trust` 是一个 DSH（DeepSeek Harness）bundle/插件，让 DSH 的 Web UI 可以从另一台设备、反向代理、VPN 或容器网络访问，并由用户选择 DSH 接纳谁。

设计意图：

- **不替换 DSH 的任何服务**，只用公开扩展点回答一个问题：围栏之后，谁来当 owner。默认 `native` 时插件完全静默。
- **显式选择**：`proxy`（代理加的请求头）与 `open`（通过围栏即放行）都是「整机 owner」级别的放行，因此有独立开关、默认关闭，并在越出回环时同时向设置页与日志告警。
- **失败降级，不拖垮宿主**：注册前做运行时形状检查，形状不符就跳过并 `warn`；卸载时注销提供者、释放 peer。
- **补充 DSH 缺失的能力**：`listenEnabled` 用一个纯 TCP 转发器绕开 DSH 对通配绑定地址的拒绝，转发器不解析流量。
- **不绑定 DSH 版本**：`engines.dsh` 用范围，DSH 与本插件独立升级；升级后先验证再发版。

## 运行时是怎么挂到 DSH 上的

- **Host 侧**（`src/host/`）：
  - `src/host/access.ts`：`installAccess(connection, authentication, deps)` 通过公开的 `connection.authentication.register(provider)` 注册一个提供者；`native` 时返回 undefined，`proxy` 时校验 `proxyHeader`/`proxyValue`，其余模式放行。放行时复用（aborted 则重建）一个 `connection.createPeer({ principal: { kind: 'owner' } })`。
  - `src/host/index.ts`：`apply(ctx, config)` 里订阅 `loader/volatile-update`、注入 `connection` + `connection.authentication` 安装提供者、注入 `webServer` 计算 `offLoopback`、驱动 `Forwarder`、在 `webserver/index-inject` 上发布 `__DSH_PROXY_TRUST__` 全局与可选的 `ownsHost` 脚本。
  - `src/host/forwarder.ts`：额外 TCP 监听器（`net.BlockList` 允许清单、串行 reconcile、512 连接上限）。
  - `src/host/config.ts`：schemastery Config，8 个字段全部 `.volatile()`。
- **Client 侧**（`src/client/`）：注册 `settings.section` slot（`id: proxy-trust`），用 `configForms` 拿到同一份配置的实时状态，`whileServed([ENTRY_ID])` 保证只有 patch 里真的插入了该行时才渲染；`primitives.ts` 是唯一 import 宿主 UI 包的文件。

接触点全部是公开契约，除了 `webserver/index-inject`（宿主事件，未写入插件文档）——它是发布页面全局变量的唯一途径，改动时按「可能随版本变化」对待。

## 目录结构

```
src/
  host/                 只在 DSH 主进程跑（node，ESM）
    index.ts            apply()：注入、装配、offLoopback、index-inject
    access.ts           认证提供者：形状守卫 + 模式判定 + owner peer
    config.ts           schemastery Config，全部字段 .volatile()
    forwarder.ts        额外 TCP 监听器
  client/               只在浏览器跑（CJS 产物，React 与 UI 包由 web shell 提供）
    index.ts            inject slots/locale/configForms → registerSettings
    settings/           设置面板：controller、fields、Section.tsx(+css)、locales.ts
    settings/primitives.ts  唯一 import DSH 客户端 UI 包的地方
    settings/SectionBoundary.tsx  渲染异常兜底
    i18n.ts             8 语言词表类型，缺翻译＝编译错误
  shared/               host 与 client 共用，不得 import 任何 DSH 包
    access.ts           ACCESS_MODES、toAccessMode、DEFAULT_PROXY_HEADER、ENTRY_ID、EXPOSURE_GLOBAL
    net.ts              监听地址/CIDR 工具
locale/<lang>.json      插件清单用：meta.title / meta.description（8 种语言）
tests/                  vitest，按模块一对一（11 个文件 / 108 例）
tsdown.config.ts        host 与 client 两套产物（host: ESM/node；client: CJS/browser）
```

构建产物 `lib/` 被 gitignore。`main` 指向 `lib/index.js`，`exports["./client"]` 指向 `lib/client.js`，**未构建就安装等于装了个空包**。host 侧 tsconfig 不能碰 DOM，client 侧不能引 node 内置，`src/shared/` 两边都编译。

## 用法

面向使用者的说明在 `README.md` / `README.zh.md`：三种 `accessMode`、其余 7 个配置项、LAN/Tailscale、反向代理、容器、通配绑定、安全边界。改行为时同步两份；`locale/*.json` 只有插件清单文案，设置面板文案在 `src/client/settings/locales.ts`——加语言要同时改两处。

## 开发：直接装进 DSH 里本地开发

本机环境：profile `desktop`（`$DSH_HOME/profiles/desktop`），`dsh` **不在 PATH**，Node/pnpm 都来自 DSH 运行时：

```powershell
$node = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
$pnpm = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"
& $node $pnpm install --config.node-linker=hoisted --config.package-import-method=copy
```

**装依赖必须加 `--config.node-linker=hoisted --config.package-import-method=copy`**：默认的符号链接布局会让 pnpm 的 Rust 原生导入器在本仓库的依赖图（800+ 条目）上栈溢出（`thread 'tokio-rt-worker' has overflowed its stack`），沙盒内/外、换 pnpm 11/12、`--ignore-scripts` 都绕不过去；hoisted 走另一条代码路径。`node_modules` 因此是扁平布局且没有符号链接，这是有意为之，不要「修」回默认。只更新 lockfile 时用 `--lockfile-only`（不会触发崩溃）。

`pnpm-workspace.yaml` 里的 `autoInstallPeers: false` 是**必须**的（camelCase，写成 kebab-case 会被忽略）：否则会把 peer `@deepseek-ai/dsh` 整套拉进 devDeps。

日常流程：

```sh
pnpm typecheck     # tsc -p tsconfig.json && tsc -p tsconfig.client.json
pnpm test          # vitest run（108 例，部分用例开回环监听）
pnpm build         # tsdown → lib/index.js + lib/client.js
pnpm watch         # 增量重建
```

本机跑测试用 `& $node $pnpm exec vitest run`（hoisted 布局下 `node node_modules/vitest/vitest.mjs` 找不到入口）；`pnpm test -- --pool=threads` 这种传参不会到达 vitest。

装进 profile（官方路径，优先用这个）：

- `plugin_manager` 的 `install_bundle`，`target` 传本仓库绝对路径；
- 或在 Plugin Manager 里 **Add plugin → 本地目录**。

本地目录安装是**链接**（link），`files` 字段不会过滤链接目录：改 `src/` 之后必须重新 `pnpm build` 才生效。

**版本号变化时（0.1.x → 0.2.0 这类）`install_bundle` 会返回 `already-installed`**：先 `remove_bundle`（package 名 `dsh-proxy-trust`）再 `install_bundle`。版本不变只是重编产物时，用 `set_plugin` 的 `enabled: true` 让宿主重读文件。

生效时机：

- **Host 侧改动**：`pnpm build` 后 `remove_bundle` + `install_bundle`（或 `set_plugin`）；行为没变再重启 DSH 进程。
- **Client 侧改动**：`pnpm build` 后刷新页面。插件注册的是按包名索引的 lazy factory，页面不会自己重取新产物。

### 脚本化冒烟 profile（不碰 desktop）

`$DSH_HOME/profiles/dsh-smoke` 是一个一次性的 web profile，已经 `link:` 了本仓库，专门用来在没有浏览器的情况下做 host 侧实测。用法：

```powershell
# 1) 首次创建（已创建过就跳过）
& $exe $bin --profile dsh-smoke --from-default-profile web --no-open --port 3099

# 2) 写 $DSH_HOME/profiles/dsh-smoke/cordis.patch.yml 切换访问模式，例如：
#    - id: proxy-trust
#      config:
#        accessMode: proxy
#        proxyHeader: x-dsh-user

# 3) 启动（绑定到真实网卡地址，栅栏才认它）并探测
& $exe $bin --profile dsh-smoke --host <LAN-IP> --port 3099 --no-open
Invoke-WebRequest 'http://<LAN-IP>:3099/'                  # native → 401；open → 200
curl.exe -H 'Host: evil.example' 'http://<LAN-IP>:3099/'   # 仍应 403
```

`dsh web` 在前台 stdin 结束时会退出，用 `Start-Process -PassThru` 启动、探测完 `Stop-Process` 即可；不要用后台 job 包住长期进程。已知预期结果记在 `docs/migration-0.3.md` 第八节。

## 硬性规则

1. **不得 `git commit` / `git push` / 改历史**，除非用户在当次对话里明确提出。提交由用户自己完成。
2. **遵守 DSH 官方插件开发指南**（`dsh-doc` 技能的 `references/`：`plugin-development.md`、`host-plugin.md`、`practices.md`、`ui-plugin.md`、`upgrading.md`）。要点：
   - Host 导出只能是 `apply(ctx, config)` + 可选 `inject`/`Config`，或默认导出 service class，两者不混用。
   - 一切注册都是 `ctx.effect`/`ctx.on` 拥有的 effect，并在 apply 内返回清理。
   - 可调值进 `Config`（用户能在 `cordis.patch.yml` 覆盖，且该层能跨升级存活），可选服务进 `inject`，用能奏效的最弱扩展点。
   - 清单完整：`locale/en.json` 的 `meta.title`/`meta.description`（英文句首大写）、其余语言同字段、图标原创或许可且 ≤256 KiB、导出 `./locale/*.json` 与 `./icon`、`files` 覆盖运行文件。
   - 不新增 session 事件 `type`；不写 `document.body`；不替换 app root；UI 只用 `--dsw-alias-*` 主题变量。
3. **最小化 DSH 依赖**：除非功能确实必要，不 import `@deepseek-ai/*`，不碰非公开内部接口。当前实现只用公开契约（`connection.authentication`、`connection.createPeer`、`webServer.port/host`、`__DSH_TRANSPORT__.ownsHost`），加新的接触点前先确认文档里有：
   - `src/shared/` 不许 import 任何 DSH 包。
   - client 侧只能 import `tsdown.config.ts` 里 `SHELL_MODULES` 列出的模块，且对宿主 UI 包的引用**只允许出现在 `src/client/settings/primitives.ts`**。
4. **不固定 DSH 版本号**：`engines.dsh` 与 `peerDependencies` 用范围（当前 `>=0.3.0-rc.1 <0.4.0`），不用精确版本；`pnpm-workspace.yaml` 的 overrides 与 `devDependencies` 钉 `0.3.0-rc.1` 只服务于本地可复现开发，**不得**变成发布侧约束。升级 DSH 之后先过下面的兼容性清单。

## 版本与升级兼容性（发版前必做）

本机装的 DSH 是 `0.3.0-rc.1`，仓库 devDeps/overrides 也钉在 `0.3.0-rc.1`；`typecheck`/`test`(108 例)/`build` 均已在该版本通过。DSH 0.2.x 不再支持：认证结构截然不同，**不要**为了兼容旧版加回 `trustedHosts`/`browserAuth`/`isTrusted` 的包装。

升级 DSH 后按顺序验证：

1. 读安装目录的 `docs/upgrade-guide/README.md` 索引，按版本逐级读与本插件相关的 `guide.md`（关注 `connection.authentication`、`webserver/index-inject`、`webserver/authorize`、client slot 与 `configForms`）。
2. 对照 `src/host/` 用到的契约是否还在、签名是否变化（`register(provider)` 与 `authenticate(request)`、`createPeer`、`webServer.port/host`、`__DSH_TRANSPORT__.ownsHost`）。
3. `pnpm typecheck && pnpm test && pnpm build`。
4. 装进一个 dev profile 实测：`native` 时登录照旧、`proxy` 头正确/缺失/错误、`open` 直通、`ownsHost` 生效、额外监听器可连通且 `listenAllow` 能拒绝、卸载后行为还原。
5. 上述都过再改版本号、打 tag 发布；没过就收紧 `engines.dsh` 的上界，不要为了「能跑」改降级逻辑。

## 注意事项（踩过的坑）

- **配置全部 `volatile`**：字段用 `.volatile()`，保存即生效。副作用是 `loader/volatile-update` 只发给插件**自身 context**，不会发到 `ctx.inject` 回调内注册的监听器；`src/host/index.ts` 因此自己维护 `Set<() => void>` 转发，改这块时别拆掉。
- **web profile 没有 logger sink**：告警要 `ctx.logger.warn` 与 `console.warn` 同时打。
- **`proxy-trust` 不能改名**：它同时是 patch 行 id 与设置命名空间（`ENTRY_ID`）。
- **Host 头不是访问边界**：围栏只决定「页面地址是否可信」，`open`/`proxy` 决定「之后是否算 owner」。别在文案里暗示相反的东西。
- **额外监听器后面看到的是转发器**：DSH 把转发连接当作来自回环，访问控制要用 `listenAllow`。
- **owner 是整机级别**：`open`/`proxy` 放行的是 `principal: { kind: 'owner' }`，能调用全部工具；任何关于模式的文案都要说清这一点。
- **形状守卫要有用例**：`installAccess` 在 `createPeer`/`register` 缺失时只 `warn` 不抛错，这条承诺由 `tests/access.test.ts` 与 `tests/apply.test.ts` 守。
- **client bundle 边界**：`tsdown.config.ts` 的 `shell-module-boundary` 插件会对非 `SHELL_MODULES` 的 `@deepseek-ai/*` 直接报错（`... is not provided by the web shell; use a type-only import`）。React 由浏览器模块表提供，不要另装一份。运行时 `lib/client.js` 只 require `react`、`react/jsx-runtime`、`@deepseek-ai/dsh-client-ui-primitives/client`——后者能否被 web shell 解析取决于 primitives 作为动态插件是否被加载，属于**每次升级都要实测**的点。
- **仍依赖宿主 UI 包（已知取舍）**：设置表单用 `dsh-client-ui-primitives` 的 `SegmentedControl`/`SettingsForm`/`SettingsValueField`/`Switch`/`SettingsFormModel`，引用收敛在 `src/client/settings/primitives.ts`。官方 `practices.md` 不建议把 Client 包当模块用，所以有两道兜底：`SectionBoundary` 捕获渲染异常、`index.ts` 捕获 controller 构造失败。要脱离宿主需分两步：先换视图（复制 markup/CSS/行为、类名改插件自己的前缀、只留 `--dsw-alias-*` token），再换状态机（`SettingsFormModel` 是暂存/脏值/覆盖检测/reset/保存失败态的逻辑层）。
- **测试要覆盖降级路径**：形状不符时「跳过 + warn + 不崩」是核心承诺，改 host 代码时同时改 `tests/access.test.ts`、`tests/apply.test.ts`。
- **先 clone 后建工作区会让子树不可写**：DSH 只给被点名的目录做 workspace 授权且幂等，clone 时已存在的子对象拿不到 Low 标签与能力 SID 授权（表现为 `Access to the path ... is denied`）。修法是在沙盒外：`icacls <root> /grant "<user>:(OI)(CI)F" /T`、`icacls <root> /setintegritylevel Low /T`，最后**再对每个目录单独** `icacls <dir> /setintegritylevel '(OI)(CI)Low'`——`/T` 那次会把根目录标签写成不可继承的。
- **`.gitignore` 忽略 `lib/`**：任何「直接跑起来」的验证都要先 `pnpm build`。
- **发布流水线**：`v*.*.*` tag 或手动触发；要求 HEAD 在 `main` 上且 tag 等于 `v${version}`，跑 typecheck/test/build 后 `npm publish --access public` 并建 release。CI 的 SonarQube 任务在 push main 与 PR 上跑，projectKey 是 `Firefox2100_dsh-proxy-trust`。
- **SonarQube 质量门只看新代码**，要求 `new_coverage ≥ 80`；本地用 `pnpm exec vitest run --coverage` 产出 `coverage/lcov.info`。补覆盖率先补行为没被覆盖的地方（形状降级、卸载还原、对端拒绝、URL/端口解析失败、状态机失败路径），不要为数字加空断言。
- **测试用例数量变化时要同步本文件**（当前 108 例 / 11 个文件），否则下个 agent 会按旧数字判断基线。
- **发版前的两个细节**：①版本号只存在 `package.json` 一处；②`pnpm pack --dry-run` 应恰好列出 `package.json`、`lib/*.js(+.map)`、`locale/*.json`、`icon.svg`、`cordis.patch.yml`、两份 README、LICENSE，不含 `src/`、`tests/`、`AGENTS.md`。`prepack` 会执行 `pnpm run build`，本地跑 `npm publish`/`pnpm pack` 要求 `pnpm` 在 PATH 上（本机 pnpm 不在 PATH，需临时垫片）；CI 里由 `pnpm/action-setup` 提供。

## 常用命令速查

```sh
pnpm typecheck && pnpm test && pnpm build   # 提交前的最小验证
pnpm watch                                  # 开发时增量构建
```

```powershell
# 启动/重启 DSH（本机 CLI 形式）
$env:ELECTRON_RUN_AS_NODE = '1'
$exe = 'C:\Users\wangy\AppData\Local\Programs\DeepSeek Harness\DeepSeek Harness.exe'
$bin = 'C:\Users\wangy\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'
& $exe $bin --profile desktop
# 打印合成后的 profile 配置
& $exe $bin --profile desktop --dump-config
```
