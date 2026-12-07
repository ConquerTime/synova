# ADR-0004：CLI 分发与运行时安装

- **编号**：ADR-0004
- **状态**：Accepted
- **日期**：2026-12-07
- **决策者**：Owner + AI
- **关联文件**：
  - [ADR-0003](./0003-open-source-split-and-brand.md)
  - [`cli/`](../../cli/)
  - [`scripts/build-runtime.mjs`](../../scripts/build-runtime.mjs)
  - [`kb-skills/manifest.json`](../../kb-skills/manifest.json)
  - [README.md](../../README.md)

---

## 一、背景

ADR-0003 的模型 A（`bootstrap.sh` 把公开仓 clone 到 `<kb>/app`）与模型 B（独立 checkout + `KB_ROOT`）都要求用户接触源码或 Git：知识库里会出现 `app/`、`node_modules/`、`.next/`，升级依赖 `git pull` + `npm ci`。这与「知识库是纯数据、工具可独立升级」的目标冲突。

本 ADR 定义 v1 的分发方式：用户只安装一个 CLI，KB 保持纯 Markdown，App 运行时作为独立 npm 产物按版本下载。

## 二、决策

### D1 两个 npm 包

- `synova-cli`：命令 `synova`，纯 Node ESM，无 shell 脚本。
- `synova-runtime`：预构建的 Next.js standalone 产物，与 CLI 同版本发布。
- CLI 默认下载与自身版本一致的运行时；可用 `--runtime-version` / `SYNOVA_RUNTIME_VERSION` 覆盖。

### D2 运行时形态

- `next.config.ts` 设置 `output: 'standalone'`。
- `scripts/build-runtime.mjs` 组装运行时包：
  - `.next/standalone/*` → 包根；
  - `.next/static` → `.next/static`；
  - `public/`（如存在）→ `public/`；
  - 生成 `package.json`（`name: synova-runtime`、版本、`engines.node >= 24`）。
- 组装时会移除源码、测试、文档、source map 与平台专属二进制（如 `sharp` / `@img`），展开符号链接，并清理构建机绝对路径，保证产物自包含、跨平台且不泄漏本机路径。
- `kb-template/` 不依赖 Next 文件追踪的残缺副本，而是从仓库完整复制，保证 App 端新建 KB 时四层、`.gitkeep` 与 `.gitignore` 齐全。
- 用 `tar` 直接打包而不是 `npm pack`：`npm pack` 默认排除 `node_modules`，而 standalone 需要保留被跟踪的运行时依赖。产物仍保持 `package/` 前缀，可被 `npm publish <tarball>` 发布，也可被 `npm pack` 从 registry 拉取。
- 运行时包的 `package.json` 只保留运行所需元数据（`name`、`version`、`type: module`、`engines`），不声明 App 依赖，避免安装时重复拉取。
- 贡献者源码流程不变：`npm ci && npm run dev`。

### D3 安装布局与原子性

- 安装目录：`~/.synova/runtime/<version>/`；`SYNOVA_HOME` 可覆盖根目录。
- 下载/解压到同文件系统的临时目录，校验后 `rename` 到目标版本目录。
- 跨进程锁：`runtime/.install.lock`（`wx` 创建，超时重试，5 分钟后视为陈旧锁）。
- 失败清理临时目录与锁；安装期间捕获 SIGINT/SIGTERM 清理，启动时清掉崩溃残留的 `.tmp-*`；重装时先把旧目录改名为备份，成功后删除，失败回滚。
- 旧版本目录保留，便于回滚与离线启动。
- `update` 成功后原子写入 `runtime/current.json` 作为激活版本指针；`start` 在未显式指定版本时使用该指针，缺省回落到 CLI 自身版本。

### D4 下载与完整性

- 使用 `npm pack synova-runtime@<version>`，因此自动遵循用户的 npm registry / 镜像配置。
- 校验 `npm pack --json` 返回的 `integrity`（SRI）；不匹配即删除并报错。npm 来源缺少 integrity 时 fail-closed 拒绝安装；仅本地 tarball 测试 seam 允许跳过。
- 不依赖 GitHub Releases，不在仓库中保存 token。

### D5 Node 版本

- CLI 要求 Node.js >= 24；`bin/synova.js` 在加载命令前检查并输出明确错误。
- `cli/package.json` 与运行时包均声明 `engines.node >= 24`。

### D6 KB 解析与纯度

解析优先级：

1. `--kb`
2. `KB_ROOT`
3. 当前目录（含 `sources/`、`wiki/`、`self/`、`spaces/` 之一）
4. 用户配置 `~/.config/synova/config.json`（Windows 为 `%APPDATA%\synova\config.json`）

启动时 CLI 把解析出的绝对路径显式写入子进程的 `KB_ROOT`，避免运行时再次推断。`start` 与 `doctor` 都要求四层目录完整，缺层时给出 `synova init . --force` 补齐建议。

KB 内只允许 Markdown、`AGENTS.md`、`.agents/skills/` 与 `.kb/` 状态；运行时、缓存和配置全部放在 `~/.synova` 或系统配置目录。

### D7 skills 分发

- 新增 `kb-skills/`：`manifest.json` + 每个 skill 一个目录（至少含 `SKILL.md`）。
- `synova init` 把 manifest 中的 skill 写入 `<kb>/.agents/skills/<name>/`，与 `kb-template/` 一起生成 KB。
- `synova sync` 对 `AGENTS.md` 与 skills 做内容对比：
  - 默认只展示 diff，不写入，存在差异时退出码为 1；
  - `--write` 才应用；
  - 不删除 manifest 之外的本地 skill；
  - 逐级校验目标父目录：拒绝符号链接/非目录，并用 realpath 确认父目录仍在 KB 根内；写入前再次校验父目录并原子 rename，缩小 TOCTOU 窗口。
- manifest 允许空数组，机制不依赖具体收录内容。

### D8 命令语义

| 命令 | 语义 |
|---|---|
| `synova init [dir]` | 创建/补齐 KB；默认不覆盖非空文件；默认 `git init`，`--no-git` 关闭；`--force` 只补齐缺失/空文件 |
| `synova` / `synova start` | 解析 KB、确保运行时、启动服务、默认打开浏览器 |
| `synova update` | 安装/重装运行时并更新激活版本指针，不解析、不改动 KB |
| `synova sync` | diff 同步 `AGENTS.md` 与 skills |
| `synova doctor` | 检查 Node、KB、配置、运行时、端口与 legacy 残留 |

### D9 网络与端口

- 默认监听 `127.0.0.1`；`--host` 才对外开放，并打印安全警告。
- 默认端口从 3210 起自动顺延；显式 `--port` 被占用时报错。
- 默认自动打开浏览器，`--no-open` 关闭；打开失败只提示 URL，不影响服务。

### D10 跨平台外部打开

- macOS：`open` / `open -R` / `open -a`。
- Windows：`explorer.exe`（文件与定位，detached 启动、不等待退出码）；编辑器通过已编码的 `cursor://` / `vscode://` / `orca://` scheme URI 交给 `rundll32.exe url.dll,FileProtocolHandler`，全程不经过 `cmd.exe`，文件名中的 `&` 等元字符不会触发命令注入。
- Linux：`xdg-open`（文件/定位）、直接执行 `cursor|code|orca`（编辑器）。
- Windows 外部打开使用 detached spawn，不等退出码（`explorer.exe` 成功时也可能返回 1）；macOS/Linux 等待退出码以保留“编辑器不存在”的错误；命令缺失/无法启动时返回清晰错误并提示改用默认应用，不阻断核心浏览/阅读。
- `file://` URI 使用 `pathToFileURL`（服务端）与浏览器安全的编码逻辑（客户端），支持 Windows 盘符、空格、`#`/`?` 与 UNC 前缀。

### D11 legacy 兼容

- 检测到 `<kb>/app/.git` 时只提示「旧模型 A 残留」，不读取、不迁移、不删除。
- `bootstrap.sh` / `init-kb.sh` 与模型 A 文档保留一个版本周期，标记 legacy。

### D12 发布

- `.github/workflows/release.yml` 手动触发。
- 始终构建并跑测试；仅当 `NPM_TOKEN` 存在时才 `npm publish` 运行时与 CLI，并使用 `npm-release` GitHub environment 做发布审批门控。
- 发布步骤先查询版本是否已存在，已存在则跳过，允许 runtime 已发布、CLI 失败后的干净重试。
- 仓库中不写任何真实 token。

## 三、测试与验收

- 测试 seam：
  - 复用 `KB_ROOT` / `SYNOVA_CONFIG_DIR`，新增 `SYNOVA_HOME` 覆写运行时缓存根目录，实现隔离的文件系统测试；
  - `SYNOVA_RUNTIME_TARBALL` / `--runtime-tarball` 在 CLI 入口注入本地运行时，黑盒跑通下载校验之外的全链路；
  - `--no-open` 禁止拉起真实浏览器；
  - `checkNodeVersion(version)` 接受可注入版本字符串，覆盖 Node < 24 拦截分支。
- CLI 单测：参数解析、KB 解析优先级、init 不覆盖、原子安装与锁、sync diff、update 不动 KB、激活版本指针。
- CLI 黑盒测试：spawn `bin/synova.js`，断言退出码、stdout/stderr、KB 目录状态与 KB 纯度；通过注入 `process.versions.node` 覆盖 Node < 24 拦截；对 `npm pack` 产物安装后执行 `init`，断言资产集合与 `cli/assets` 完全一致。
- mock npm registry 测试：本地 HTTP registry 提供 packument/tarball，黑盒验证 registry 元数据、integrity 校验与安装结果。
- CI 矩阵：macOS / Linux / Windows × Node 24，执行 `typecheck`、`npm test`、`npm run test:cli`。
- Linux 额外构建 standalone 运行时，并用 `scripts/e2e-cli.mjs` 以本地 tarball 完成 init → start → update → start 冒烟；第二次 start 不注入 tarball，消费 `current.json` 激活指针，并检查主题地图、场景投影与文档页面可达。
- 未发布 npm 时，`SYNOVA_RUNTIME_TARBALL` / `--runtime-tarball` 提供完整本地端到端入口。

## 四、审计修复（2026-12-07）

PR #3 独立审计在 head `30ad7f8` 判定 FAIL，本 ADR 记录修复决策：

- **B1 Windows 命令注入**：编辑器打开不再走 `cmd.exe /c`，改为 scheme URI + `rundll32`；`npm` 子进程解析也移除 `shell:true` 回退，找不到 npm CLI 时明确报错。
- **M1 `.gitignore` 打包缺失**：npm-packlist 永远排除 `.gitignore`，`prepack` 将其改名为 `gitignore.template` 打包，`init` 写回 `.gitignore`；新增真实 `npm pack → 解包 → init` 黑盒测试。
- **M2 sync 父目录符号链接越界**：逐级 lstat/realpath 校验父目录并限制在 KB realpath 内；`--write` 前统一预校验，写入前再次校验父目录。
- **M3 explorer 退出码**：外部打开改为 detached spawn，不等退出码；补 spawn/exit=1 测试。
- **Minor**：Node 25 目录符号链接改用 `unlinkSync`；integrity 对 npm 来源 fail-closed；runtime 完整复制 `kb-template`；`start` 严格校验四层；`--host [::1]` 规范化；init 层目录/.agents 防符号链接；`--version` 支持所有子命令；发布幂等与环境门控；源码模式优先仓库资产。
- **实测体积**：最终 runner tarball 约 **10.50–10.51 MB**（压缩后），解压约 45 MB；无 source map、无平台二进制。

## 五、后果

正面：

- 用户无需 clone 源码，KB 保持纯数据；
- 运行时按版本隔离、可回滚、可离线；
- 升级只替换运行时，KB 零改动；
- 下载复用 npm 生态的 registry、镜像与完整性机制。

代价与风险：

- 运行时 tarball 体积较大，可能触及 npm 单包限制；超大时需按平台/资源拆分。
- Next standalone 的跨平台可运行性依赖产物中不含平台专属二进制；CI 需持续验证。
- Windows 编辑器唤起依赖已注册的 scheme URI handler；未注册时可能弹出系统提示，CLI 无法感知。
- 运行时目录只增不减会占用磁盘，v1 不自动清理旧版本。

## 六、开放问题

- `synova-runtime` 最终包名与 npm 组织归属。
- 是否提供 `synova update --prune` 清理旧运行时。
- 是否在 v2 提供 `synova self-update`（CLI 自身升级）。
- 首版发布后根据体积决定是否拆分平台资源包。
