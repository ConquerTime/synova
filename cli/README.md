# synova-cli

`synova` 命令行：初始化知识库、从 npm 下载并启动 Synova Companion App 运行时。用户不需要克隆源码，知识库里也不会出现 `package.json`、`node_modules` 或 `.next`。

要求 **Node.js >= 24**。

## 安装与使用

```bash
npx synova-cli init my-brain
cd my-brain
npx synova-cli
```

全局安装后可直接使用 `synova`：

```bash
npm install -g synova-cli
synova init my-brain
synova doctor
```

## 命令

| 命令 | 作用 |
|---|---|
| `synova init [dir]` | 生成 KB 四层骨架、`AGENTS.md`、`.gitignore` 与 `.agents/skills/`；默认不覆盖已有文件；默认执行 `git init`（`--no-git` 关闭） |
| `synova` / `synova start` | 解析 KB、确保运行时、启动服务、默认打开浏览器 |
| `synova update` | 更新运行时并切换激活版本，KB 零改动 |
| `synova sync` | 对比 `AGENTS.md` 与 skills，展示 diff；默认不写入 |
| `synova doctor` | 检查 Node、KB、配置、运行时与端口 |

常用选项：

- `--kb <path>`：指定知识库（优先级最高）。
- `--host <host>`：默认 `127.0.0.1`，只监听本机；传 `0.0.0.0` 才会对外开放。
- `--port <port>`：指定端口；默认从 3210 起，被占用时自动顺延。
- `--no-open`：不自动打开浏览器。
- `--runtime-version <version>` / `--runtime-tarball <path>`：指定运行时版本或本地 tarball。
- `synova sync --write`：应用 diff；默认只展示。

## 知识库解析优先级

1. `--kb`
2. `KB_ROOT`
3. 当前目录（含 `sources/`、`wiki/`、`self/`、`spaces/` 之一）
4. 用户配置 `~/.config/synova/config.json`（Windows 为 `%APPDATA%\synova\config.json`）

`synova init --set-default` 会把该 KB 写入用户配置。启动时 CLI 会显式把绝对路径通过 `KB_ROOT` 传给运行时子进程。

## 运行时

- 运行时包名 `synova-runtime`，与 CLI 同版本发布，包含 Next.js standalone 产物（`.next/standalone` + `.next/static` + `public`）。
- 下载通过 `npm pack` 完成，遵循用户 npm registry / 镜像配置；下载前先用 `npm view synova-runtime@<version> dist.integrity --json` 读取 registry 元数据 integrity，下载后用该值校验 tarball。
- 安装目录为 `~/.synova/runtime/<version>/`，采用临时目录 + rename 的原子安装，带并发锁与失败清理。
- `update` 成功后会原子写入 `~/.synova/runtime/current.json`；`start` 在未显式指定版本时优先使用该激活版本。
- `SYNOVA_HOME` 可覆盖 `~/.synova`（测试或自定义安装位置）。
- `SYNOVA_RUNTIME_TARBALL` 可指向本地运行时 tarball，用于尚未发布 npm 时的端到端验证。
- 运行时下载使用 `npm pack`，因此也可通过 `npm_config_registry=http://127.0.0.1:<port>` 指向本地 mock registry 做黑盒测试。
- 下载来源必须带 registry 元数据 integrity；缺失时 fail-closed 拒绝安装。

## 平台行为

- macOS：`open` / `open -R` / `open -a`。
- Windows：文件与定位使用 `explorer.exe`（detached，不等待退出码）；编辑器使用已编码的 `cursor://` / `vscode://` / `orca://` URI 交给 `rundll32.exe`，不经过 `cmd.exe`，文件名中的 `&` 等元字符不会触发命令注入。
- Linux：`xdg-open` 与直接执行 `cursor|code|orca`；缺失时返回明确提示。

## 开发

```bash
cd cli
npm install
npm test          # node --test tests
```

本地生成运行时并做端到端验证（在仓库根目录）：

```bash
npm run build
node scripts/build-runtime.mjs --skip-build
node scripts/e2e-cli.mjs --tarball dist/synova-runtime-<version>.tgz
```

发布走 `.github/workflows/release.yml` 手动触发，使用 `npm-release` environment 审批；未配置 `NPM_TOKEN` 时只构建、不发布；版本已存在时自动跳过。

## 许可证

MIT
