# Synova · 星脑 · 个人完整知识库与伴学系统

一个以 **Markdown + Git** 为真相源（`sources/` 可归档只读 HTML 原始资料）、由 **本人 + AI IDE/CLI** 共建的个人长期知识库，配合本地 **Next.js + Vercel AI SDK** Companion App 实现：

- **四层知识架构**：`sources/`（外部原始资料，含 Markdown 与只读 `.html`/`.htm`）→ `wiki/`（整理后常青知识网）→ `self/`（个人真实经历与资产）→ `spaces/`（学习计划与面试冲刺投影）
- **可视化知识网络 & 全文检索**：`@xyflow/react` + `@dagrejs/dagre` 分层语义子图、领域覆盖矩阵、CJK 友好的 `Cmd+K` 全局检索、双向反链与断链巡检
- **只读沉浸阅读 & 原文件快捷打开**：Markdown 正文站内跳转；`sources/` 下的 HTML 原始资料以沙箱 iframe 原样预览；展示 `file://` 本地 URI、一键调用系统默认应用或 Cursor / VS Code 打开原文件（macOS、Linux、Windows；编辑器命令缺失时给出降级提示）
- **学习进度与主动回忆**：文档消化状态 + `ts-fsrs` 间隔重复调度 + 零配置「大纲盲讲」/「Mermaid 盲讲」/「口述骨架挖空」
- **AI 抽测伴学（Vercel AI SDK）**：支持 **OpenAI 兼容中转** 与 **Anthropic** 双通道，提供「费曼听众」「3 题快测」「压力面试官」三种模式
- **独立面试排练台（`/interview`）**：只读热同步四层目录的面试语料，提供「口述排练台（骨架/口径挖空/计时）」「5 分钟急救速查台（A/B/C/D 数字口径护栏）」「知识点与链路闪卡（含 Mermaid 盲讲）」「模拟面试场（4 套组卷 + AI 点评追问与回答改善）」；进度独立落盘 `.kb/interview-state.json` 与 `.kb/interview-sessions/`，与通用知识复习完全解耦（新增语料模版见 `doc-templates/`）
- **创作中台（`/studio`，第 5 层 `studio/`）**：选题雷达、预脱敏组包、脱敏与口径安检门（Gate 0–3）、长文→视频双轨分镜导演台与提词排练、外部工作区桥接与流式审片、发布台账与知识回流；与四层知识库及复习数据严格隔离。Studio 为私有扩展，v0.1 不导出使用指南。

---

## 快速开始（推荐：CLI）

需要 **Node.js >= 24**。用户不需要 `git clone` 源码，知识库里也不会出现 App 工程文件。

```bash
npx synova-cli init my-brain
cd my-brain
npx synova-cli
```

首次 `synova` 会从 npm registry 下载预构建运行时到 `~/.synova/runtime/<version>/`，随后启动 Companion App 并默认打开浏览器。默认只监听 `127.0.0.1:3210`；端口被占用时自动顺延。`my-brain/` 内只有：

- `sources/`、`wiki/`、`self/`、`spaces/` 四层 Markdown；
- `AGENTS.md`、`README.md`、`.gitignore` 与 `.agents/skills/`；
- `.kb/` 本地状态。

不会出现 `package.json`、`node_modules/` 或 `.next/`。运行时与缓存都在 `~/.synova/`，删除 CLI 或 `~/.synova` 不影响 KB。

常用命令：

```bash
synova                     # 启动（--host 才对外开放；--no-open 不打开浏览器）
synova update              # 更新运行时并切换激活版本，KB 零改动
synova sync                # 展示 AGENTS.md / skills 的 diff；--write 才应用
synova doctor              # 检查 Node、KB、配置、运行时与端口
```

知识库解析优先级：`--kb` > `KB_ROOT` > 当前目录（含 `sources/wiki/self/spaces` 之一）> `~/.config/synova/config.json`。`synova init --set-default` 可把 KB 写入用户配置。

AI Key 可以直接在页面右上角的「模型设置」中配置；也可以在启动前通过环境变量传入（CLI 会原样传给运行时），如 `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `ANTHROPIC_API_KEY`。

> 在你的 AI IDE / 编辑器里直接修改 `sources/`、`wiki/`、`self/`、`spaces/` 下的任何 `.md` 文件，App 会通过文件监听与 SSE 自动同步刷新。

---

## 贡献者：从源码运行（模型 B）

App 代码公开，资料库默认私有。贡献者仍可按源码流程开发：

```bash
git clone https://github.com/ConquerTime/synova.git
cd synova   # 扁平公开仓：仓库根就是 App
npm ci
cp .env.example .env.local   # 按需填入 OpenAI 兼容中转或 Anthropic Key
npm run dev
```

- 开发模式访问 **http://localhost:3210**；端口占用时 `scripts/dev.mjs` 会自动顺延。
- 用 `KB_ROOT=<KB 根目录>` 指向已有 KB；也可以在应用「设置 → 知识库目录」中热切换。
- 测试与检查：`npm run typecheck && npm test && npm run test:cli`。
- 构建并验证运行时：`npm run build && node scripts/build-runtime.mjs --skip-build`，再用 `node scripts/e2e-cli.mjs --tarball dist/synova-runtime-<version>.tgz` 走完 init → start → update。

### 运行时与发布

- `synova-cli` 与 `synova-runtime` 同版本发布；运行时是 Next.js standalone 预构建产物。
- CLI 通过 `npm pack` 下载运行时，遵循用户 npm registry / 镜像配置并校验 integrity；安装采用临时目录 + rename 的原子流程，带并发锁与失败清理。
- 未发布 npm 时可用 `SYNOVA_RUNTIME_TARBALL` / `--runtime-tarball` 指向本地 tarball 完成端到端验证。
- 发布 workflow 手动触发并由 `npm-release` environment 审批；未配置 `NPM_TOKEN` 时只构建、不发布；版本已存在时跳过发布以便干净重试；仓库内不保存任何真实 token。

### Legacy：模型 A 与 bootstrap

`scripts/bootstrap.sh`、`scripts/init-kb.sh` 与「把公开仓 clone 到 `<kb>/app`」的模型 A 属于旧方式，保留一个版本周期：

```bash
# 旧方式（legacy）
bash scripts/init-kb.sh ../my-brain
bash scripts/bootstrap.sh --kb ../my-brain
cd ../my-brain/app && npm ci && npm run dev
```

CLI 检测到 `<kb>/app` 是 Git checkout 时只给出提示，不读取、不迁移、不删除。新用户请直接使用 CLI。

- `kb-template/` 提供四层目录骨架、`AGENTS.md`、KB README 与 `.gitignore` 模板，`synova init` 会复制它。
- `kb-skills/` 是公开的 KB 级 skill 源（含 manifest）；`synova init` 写入 `.agents/skills/`，`synova sync` 做 diff 同步。
- `.kb/` 默认是本地状态，不进入公开仓；资料库是否公开由使用者自行决定。
- 分发决策见 [ADR-0004](docs/adr/0004-cli-distribution.md)，仓库拆分与品牌见 [ADR-0003](docs/adr/0003-open-source-split-and-brand.md)。

---

## 常用命令

CLI（推荐）：

```bash
synova init [dir] [--no-git] [--force] [--set-default]
synova [start] [--kb <path>] [--host <h>] [--port <p>] [--no-open]
synova update [--runtime-version <v>] [--runtime-tarball <path>] [--force]
synova sync [--kb <path>] [--write]
synova doctor [--kb <path>] [--port <p>]
```

源码开发（贡献者）：

```bash
npm ci             # 安装依赖
npm run dev        # 开发模式启动（端口 3210）
npm run typecheck  # TypeScript 类型检查
npm test           # App 单元测试
npm run test:cli   # CLI 单元测试
npm run build      # 生产构建（standalone）
npm run start      # 生产模式启动（端口 3210）
```
