# ADR-0003：开源拆分、仓库模型与品牌命名

- **编号**：ADR-0003
- **状态**：Proposed
- **日期**：2026-12-05
- **决策者**：Owner + AI
- **关联文件**：
  - ADR-0001（Content Studio 私有架构，v0.1 不导出）
  - [ADR-0002](./0002-map-driven-reading-route.md)
  - [ADR-0004](./0004-cli-distribution.md)（CLI 分发，更新 D3 的推荐路径）
  - [README.md](../../README.md)
  - [AGENTS.md](../../kb-template/AGENTS.md)
  - [index-manager.ts](../../src/lib/kb/index-manager.ts)（`KB_ROOT`）

---

## 一、背景与问题

项目当前是单仓：`app/` 与 `sources/ wiki/ self/ spaces/ .kb/` 同级，Agent 规则在根 `AGENTS.md`，全部提交在同一个私有仓库。

开源目标：

- 开源的只有 App 代码与 Agent 规则/skill；
- 每个使用者的资料库属于自己，默认私有、不开源；
- 需要长期可维护、升级清晰的仓库与分发模型。

同时，`second-brain` 是品类名（Building a Second Brain / Obsidian 等广泛使用），不适合作为产品品牌。

---

## 二、决策

### D1 品牌：Synova · 星脑

- 英文品牌 `Synova`，中文 `星脑`，组合写法 `Synova · 星脑`。
- 含义：Syn-（连接）把零散输入织成知识星图；Nova（新星）让沉淀的认知向外爆发。
- 标准 Slogan：**把知识连成星图，让每次输出都发光。**
- 英文：*Connect your knowledge into a constellation. Turn it into output that shines.*
- 模块文案名（只用于文档与界面文案，不强制重命名代码目录）：
  - 星脑图谱（Synova Vault / Graph）：`sources/ wiki/ self/` 的知识网络与记忆宫殿
  - 星脑巩固（Synova Recall）：FSRS 复习、大纲/Mermaid 盲讲
  - 星脑工坊（Synova Studio）：`studio/` 长文与视频分镜
  - 星脑演练（Synova Prep）：`spaces/` 与面试准备
- 命名空间现状（2026-12-05 核查）：
  - GitHub：用户 `synova`、组织 `synova-ai` 已被占用；代码仓使用 `ConquerTime/synova`（或后续新建 `synova-labs` 组织）。
  - npm：`synova` 已被占用；如发布 CLI，使用 `synova-cli` / `create-synova`（核查时可用）或 `@conqueretime/synova`；App 不发布 npm。
  - 域名：`synova.app`、`synova.dev`、`synova.so`、`synova.com` 已被注册；候选 `synova.md`、`usesynova.com` 核查时未注册（whois「No match」），最终域名另行决定。
  - 商标：存在同名公司（多为其他行业）；开源社区使用可先行，商业化前需正式商标检索。

### D2 仓库模型：公开 App 仓 + 私有 KB 仓

- **公开仓** `synova`（开发主仓，**扁平布局**）：仓库根就是 Next App，包含 `package.json`、`src/`、`tests/`、`doc-templates/`；另含 `docs/`（含 ADR）、`kb-template/`、`scripts/`、`LICENSE`（MIT）、`README.md`，以及根 `AGENTS.md`（App 开发规则，来自当前 `app/AGENTS.md`）。不包含任何真实资料库内容、`.kb/`、`sources/`。
- 当前私有仓的 `app/` 只是**迁移前源目录**；Phase 2 导出时把本仓 `app/*` 映射到公开仓根。
- **公开仓根 `AGENTS.md`** 是 App 开发规则；**KB 规则**在 `kb-template/AGENTS.md`，由使用者复制到私有 KB 仓。
- **私有 KB 仓**（每个使用者自己）：`sources/ wiki/ self/ spaces/ .kb/` + 根 `AGENTS.md` 副本；可放在任意路径、任意远端。
- 两者**不建立 Git 嵌套关系**：不使用 subtree（会把一方历史写进另一方），也不把 KB 作为公开仓的 submodule（公开仓无法指向每个使用者的私有库）。

### D3 关联方式：KB_ROOT 与 bootstrap

- App 通过 `KB_ROOT` 环境变量/`.env.local` 指向 KB 根目录；未设置时保持 `app/..` 的默认行为（兼容现有使用方式）。
- 使用者工作区推荐两种，任选：
  1. **KB 仓为根**：`scripts/bootstrap.sh` 把**扁平公开仓** clone 到私有 KB 仓的 `app/`（`.gitignore` 忽略）；该目录即 App 根（`<kb>/app/package.json`）。默认 `KB_ROOT` 解析为 `<kb>`，因此模型 A 成立：`cd <kb>/app && npm ci && npm run dev`；升级在 `<kb>/app` 内 `git pull`。
  2. **两个独立 checkout**：App 与 KB 分处不同目录，用 `KB_ROOT` 指向 KB。
- 不在本 ADR 引入 submodule；如未来确有版本锁定需求，再单独评估。

### D4 历史策略

- 公开仓与 KB 仓均**从零开始历史**：不迁移现有单仓提交。
- 迁移通过复制当前工作树内容 + 人工清洗完成；敏感/机器相关配置（`.env.local`、绝对路径、API Key、`.kb/`、`sources/` 原文）不得进入公开仓。

### D5 规则与模板分发

- 公开仓提供 `kb-template/`：四层目录骨架、`AGENTS.md`、示例地图与示例文档。
- `scripts/init-kb.sh <path>` 在目标路径生成私有 KB 仓骨架并复制模板；规则升级时重新运行或手动对比更新。
- Agent 规则以 KB 仓内副本为准（Agent 在 KB 仓工作）；公开仓保存上游版本与变更记录。

### D6 许可证

- 公开仓采用 **MIT**。
- KB 内容默认不设定许可证；使用者自行决定是否公开/授权。

### D7 品牌与代码改名的边界

- 第一阶段只改：README、App 显示名称/标题、`package.json` 名称、新仓库名与描述、文档品牌文案。
- 不重命名内部目录与类型/接口（`KbIndexManager` 等保持不变），避免与开源拆分同时制造大 diff。

### D8 v0.1 导出清单（manifest 单一真源）

公开仓只导出 App、Agent 规则/skills 与公开文档。维护者脚本 `scripts/export-public.sh` 读取 `scripts/export-public.manifest`；隐私闸门读取同一 manifest，确保**导出集合 = 扫描集合**。

- **导出**：
  - App 全量：`package.json`、`package-lock.json`、`src/`、`tests/`、`doc-templates/`、Next/TS/PostCSS 配置、`next-env.d.ts`、`scripts/dev.mjs`、`.env.example`、`app/AGENTS.md`（→ 公开根 `AGENTS.md`）。
  - Agent 规则/skills：`.agents/`（导出前清理机器路径/密钥）、`skills-lock.json`。
  - `kb-template/`：四层骨架（含 `.gitkeep`）、`AGENTS.md`、profile 示例、`.kb` 示例。
  - `scripts/`：`init-kb.sh`、`bootstrap.sh`。
  - `README.md`、`GLOSSARY.md`、`LICENSE`、`.gitignore`。
  - `docs/`：仅 ADR-0002、ADR-0003，以及被公开文档引用的通用 `docs/agents/*.md`。
- **排除**：`self/`、`.kb/`、`sources/`、`wiki/`、`spaces/`、`studio/`、`orca.yaml`、`scripts/worktree-setup.sh`、`scripts/private-privacy-scan.py`、`scripts/export-public.sh`、`scripts/export-public.manifest`、ADR-0001、`docs/studio-user-guide.md`、`docs/assets/studio-guide/`。
- **排除**：任何本地环境文件（`.env.local`、`.env`）、机器绝对路径、邮箱与密钥。
- **发布前扫描**：使用同一 manifest 跑隐私闸门，要求 0 命中；自检全部 PASS。
- **导出映射**：App 根内容平铺到公开仓根；其余按 manifest 的目标路径导出。
- **历史警告**：本分支历史包含真实值，**不得直接推送到公开远端**；公开仓必须按 D4/D8「历史从零 + manifest 导出」重新生成。

---

## 三、迁移步骤（分阶段）

1. **公开仓骨架**：新建 `synova` 仓库（历史从零）；把本仓 `app/*` 映射到公开仓根；复制 App 开发规则/skill、`docs/`、示例 fixtures、`kb-template/`、`scripts/`；补 LICENSE、README（品牌 + 快速开始 + KB_ROOT 说明）。
2. **App 解耦**：测试改用 fixtures（如 `studio-corpus` 不再读 `app/..` 的真实库）；`.env.example` 与文档写明 `KB_ROOT`；`scripts/bootstrap.sh` 与 `scripts/init-kb.sh` 可用。
3. **品牌切换**：App 标题/README/文档改为 `Synova · 星脑`；`package.json` 名称改为 `synova-app`（不发布 npm，避免与现有 `synova` 包冲突）。
4. **私有 KB 仓初始化**：本机以 KB 仓为根，`app/` 由 bootstrap 安装；`AGENTS.md` 由模板复制。
5. **验证与发布**：干净 clone 公开仓执行 `npm ci && npm run typecheck && npm run build && npm test` 全绿；demo KB 可启动；发布前由 owner 确认公开范围与 LICENSE。

---

## 四、后果

- 正面：资料与工具彻底分离，公开历史不含私人内容；App 可独立升级；品牌与产品定位清晰。
- 代价：两仓维护与模板同步成本；一次性的目录迁移与测试 fixtures 化；品牌改名涉及文案回归。
- 风险：同名商标需在商业化前处理；最终域名待敲定。

---

## 五、开放问题

- 最终域名（`synova.md` / `usesynova.com` / 其他）。
- 是否建立独立 GitHub 组织（如 `synova-labs`）承载公开仓。
- Logo 与视觉体系。
