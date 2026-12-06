# Synova · 星脑 · 个人完整知识库与伴学系统

一个以 **Markdown + Git** 为真相源（`sources/` 可归档只读 HTML 原始资料）、由 **本人 + AI IDE/CLI** 共建的个人长期知识库，配合本地 **Next.js + Vercel AI SDK** Companion App 实现：

- **四层知识架构**：`sources/`（外部原始资料，含 Markdown 与只读 `.html`/`.htm`）→ `wiki/`（整理后常青知识网）→ `self/`（个人真实经历与资产）→ `spaces/`（学习计划与面试冲刺投影）
- **可视化知识网络 & 全文检索**：`@xyflow/react` + `@dagrejs/dagre` 分层语义子图、领域覆盖矩阵、CJK 友好的 `Cmd+K` 全局检索、双向反链与断链巡检
- **只读沉浸阅读 & 原文件快捷打开**：Markdown 正文站内跳转；`sources/` 下的 HTML 原始资料以沙箱 iframe 原样预览；展示 `file://` 本地 URI、一键调用 macOS 原生/IDE 打开原文件
- **学习进度与主动回忆**：文档消化状态 + `ts-fsrs` 间隔重复调度 + 零配置「大纲盲讲」/「Mermaid 盲讲」/「口述骨架挖空」
- **AI 抽测伴学（Vercel AI SDK）**：支持 **OpenAI 兼容中转** 与 **Anthropic** 双通道，提供「费曼听众」「3 题快测」「压力面试官」三种模式
- **独立面试排练台（`/interview`）**：只读热同步四层目录的面试语料，提供「口述排练台（骨架/口径挖空/计时）」「5 分钟急救速查台（A/B/C/D 数字口径护栏）」「知识点与链路闪卡（含 Mermaid 盲讲）」「模拟面试场（4 套组卷 + AI 点评追问与回答改善）」；进度独立落盘 `.kb/interview-state.json` 与 `.kb/interview-sessions/`，与通用知识复习完全解耦（新增语料模版见 `doc-templates/`）
- **创作中台（`/studio`，第 5 层 `studio/`）**：选题雷达、预脱敏组包、脱敏与口径安检门（Gate 0–3）、长文→视频双轨分镜导演台与提词排练、外部工作区桥接与流式审片、发布台账与知识回流；与四层知识库及复习数据严格隔离。Studio 为私有扩展，v0.1 不导出使用指南。

---

## 快速启动 Companion App

在 **App 根目录**执行（模型 A 为 `<kb>/app`；模型 B 为公开仓根）：

```bash
npm install
cp .env.example .env.local   # 按需填入你的 OpenAI 兼容中转或 Anthropic Key
npm run dev
```

启动后访问 **http://localhost:3210**；若该端口已被占用，启动脚本会自动顺延到下一个可用端口（以终端输出的地址为准）。

> 在你的 AI IDE / 编辑器里直接修改 `sources/`、`wiki/`、`self/`、`spaces/` 下的任何 `.md` 文件，App 会通过文件监听与 SSE 自动同步刷新。
> 也可以直接在页面右上角的「模型设置」中配置或切换 OpenAI 兼容中转 / Anthropic 参数，无需重启服务。

---

## 开源与私有资料库（ADR-0003）

App 代码公开，资料库默认私有。公开仓采用扁平布局：仓库根就是 App；`bootstrap` 把它 clone 到 `<kb>/app`，因此默认 `KB_ROOT` 解析为 `<kb>`。两种推荐工作区模型：

### 模型 A：KB 为根 + bootstrap

```bash
# 在公开仓根目录
bash scripts/init-kb.sh ../my-brain
bash scripts/bootstrap.sh --kb ../my-brain
cd ../my-brain/app
npm ci
npm run dev
```

### 模型 B：独立 checkout + KB_ROOT

```bash
git clone https://github.com/ConquerTime/synova.git
cd synova   # 扁平公开仓：仓库根就是 App
npm ci
KB_ROOT=<KB 根目录> npm run dev
```

- 也可以在应用「设置 → 知识库目录」中配置或热切换 KB；`KB_ROOT` 环境变量优先级最高，设置后界面只读。
- `kb-template/` 提供四层目录骨架、`AGENTS.md`、KB README 与 `.gitignore` 模板。
- `scripts/init-kb.sh` 创建私有 KB；`scripts/bootstrap.sh` 安装/更新公开 App。
- 默认 `APP_REPO` 指向尚未创建的 `https://github.com/ConquerTime/synova.git`；公开仓创建前可用 `APP_REPO=<本地路径或现有仓>` 覆盖。
- 需要 Node.js **>= 24**（`ts-fsrs` 的 engines 要求）；Node 22 当前仍可运行测试，但正式使用建议 24+。
- `.kb/` 默认是本地状态，不进入公开仓；资料库是否公开由使用者自行决定。
- 完整决策见 [ADR-0003](docs/adr/0003-open-source-split-and-brand.md)。

---

## 常用命令

```bash
cd <App 根目录>   # 模型 A: <kb>/app；模型 B: 公开仓根
npm run dev        # 开发模式启动（端口 3210）
npm run typecheck  # TypeScript 类型检查
npm test           # 运行解析器、FSRS 存储与路径安全单元测试
npm run build      # 生产构建
npm run start      # 生产模式启动（端口 3210）
```
