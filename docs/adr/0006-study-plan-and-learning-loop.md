# ADR-0006：阶段学习计划与「学新 → 复习」双进度闭环

- **编号**：ADR-0006
- **状态**：Proposed
- **日期**：2026-12-08
- **决策者**：Owner + AI
- **关联文件**：
  - [AGENTS.md](../../kb-template/AGENTS.md)
  - [ADR-0002](0002-map-driven-reading-route.md)（地图阅读路线）
  - [ADR-0005](0005-revision-queue-handoff.md)（CLI 介导的修订队列交接）
  - `spaces/study-plans/*.md`（阶段学习计划）
  - [study-plan/core.js](../../cli/src/lib/study-plan/core.js)
  - [learning-state/model.js](../../cli/src/lib/learning-state/model.js)
  - [learning-state/core.js](../../cli/src/lib/learning-state/core.js)
  - [review-store.ts](../../src/lib/kb/review-store.ts)
  - [DocPlanBar.tsx](../../src/components/doc/DocPlanBar.tsx)
  - [plans/page.tsx](../../src/app/plans/page.tsx)
  - [revision-queue/core.js](../../cli/src/lib/revision-queue/core.js)

---

## 一、背景与问题陈述（Context）

Companion App 在单篇复习（大纲/Mermaid 盲讲、H2 卡壳弱点）、修订队列与面试排练等后半段体验已较完整，但「按主题学习计划系统推进新知识 → 与外部伴学 Agent 边学边练 → 学完再进入间隔复习」的主干闭环仍是断裂的：

1. `spaces/study-plans/*.md` 已存在，却只是普通 Markdown；App 没有一等入口、阶段视图与进度。
2. 地图阅读路线（`wiki/_maps/` 的 `## 阅读路线`）的断点只保存在浏览器 `localStorage`，外部 Agent 无法感知学习进度。
3. 未学文档与已学待复习文档缺乏清晰分界，容易把「推进度」和「留存度」混为一谈。
4. 阅读中的疑问/笔记与「改文档修订项」混在一起，缺少面向外部伴学 Agent 的结构化上下文与标准技能。

---

## 二、决策驱动因子（Decision Drivers）

- **单一真源**：计划结构只由 `spaces/study-plans/*.md` 的显式 Markdown 决定；学习态只由 `.kb/learning-state.json` 决定。
- **正文只读**：App 不修改任何 `.md` 正文；所有进度写入 `.kb/` 侧车。
- **正交分离**：学习推进度回答「还在学什么」，复习稳固度回答「学过的东西还记得多少」。
- **离线可用**：外部 Agent 通过 `synova` CLI 读写侧车，App 未启动也能推进计划。
- **渐进兼容**：旧计划无 `## 学习阶段`、旧 `.kb/review-state.json` 无 `enrolledAt`、旧队列无 `kind` 也零报错。
- **公开仓隐私边界**：示例、模板、Skill、ADR 与测试只使用通用占位内容。

---

## 三、决策内容（Decision）

### D1：计划定义与真源

- `spaces/study-plans/*.md`（忽略 `_` 开头文件）是一等学习计划；`wiki/_maps/` 的 `## 阅读路线` 继续承担常青知识拓扑与参考顺序。二者职责解耦、并行共存。
- 计划结构解析为纯函数，放在 `cli/src/lib/study-plan/core.js`，App 与 CLI 共用；App 侧由 `src/lib/kb/study-plan.ts` 补充文件扫描与链接解析。
- 显式节 **`## 学习阶段`**（解析到下一个 H1/H2）：
  - 每个阶段以 `### <阶段标题>` 开始；
  - 上游资料：`- 资料：` / `- 上游：` 后的相对路径链接，或指向 `sources/` 的链接；
  - 核心学习项：有序列表或任务列表中每个条目的**首个相对 `.md` 链接**，构成阶段内线性顺序；
  - 实践检查点：无相对 `.md` 链接的任务列表项，生成确定性 key `<阶段序号>.<检查点序号>`（如 `1.1`）。
- **断链占位**：核心链接目标不存在时保留占位、不编号、不进入进度分母。
- **兼容模式**（`structureMode: 'fallback'`）：无 `## 学习阶段` 的旧计划优先回退到 `map` / `related` 引用的首个带 `## 阅读路线` 的地图，其次回退到 `related` 中的 `wiki/` / `self/` 链接，组成单阶段清单；UI 给出轻提示。
- **Frontmatter**：`plan_status`（缺省由 `status` 推断：`stale → paused`、`evergreen → completed`、其余 `active`）、`journal`、`lab_ref`（逻辑名，拒绝绝对路径与 `..`）、`map`、`related`。

### D2：学习态侧车与学新/复习正交分离

- `.kb/learning-state.json` 记录：
  - `docs[docId]`：`status: not_started | in_progress | learned | archived`、`startedAt`、`learnedAt`、`reviewEnabled`、`lastPlanId`；
  - `plans[planId]`：`pinned`、`lastDocId`、`completedCheckpoints`、`statusOverride`。
- 存储核心 `cli/src/lib/learning-state/core.js`：ESM、零外部依赖、临时文件 + `rename` 原子写；缺失文件初始化为版本化空状态；损坏文件先备份再重建。
- **旧数据迁移**：`review-state.json` 中 `reviewCount > 0` 的文档，在无学习记录时推导为 `learned`，升级不重置进度。
- **FSRS 激活解耦**：`DocReviewRecord` 新增可选 `enrolledAt`；点击「标记学完并加入复习」写入学习态为 `learned`，若该文档尚无 FSRS 评分则写入 `enrolledAt` 与次日 `dueDate = T + 1d`。`getDueDocIds` 允许已入队文档到期进入 `dueIds`，过滤 `reviewEnabled === false`，未学且无 `enrolledAt` 的文档绝不进入到期队列。

### D3：双进度聚合口径

- **学习推进度**（`/plans`、`DocPlanBar`、`synova plan` 共用）：
  - 核心文档已学完比（`archived` 视为跳过，不计入分母）；
  - 实践检查点完成比；
  - 当前活跃阶段与下一篇推荐（优先未学完的 `lastDocId`，否则当前阶段首个未学完文档）。
- **复习稳固度**（分母仅计已学完核心文档）：
  - `strong` / `partial` / `gap` / `enrolledPending` 分布；
  - 当前 `dueCount` 与活跃 H2/Mermaid 弱点数。
- 聚合函数位于 `cli/src/lib/learning-state/model.js`，App 客户端与 CLI 使用同一实现。

### D4：阅读页计划引导态与工作台

- 阅读页识别 `?plan=<planId>`；有效时优先渲染 `DocPlanBar`，与 `?route=` 互斥，不双栏叠放；进入时自动记录 `lastDocId`。
- `DocPlanBar` 提供计划标题、当前阶段、第 `i/N` 篇、上一篇/下一篇（透传 `?plan=`）、阶段上游资料与实践检查点。
- 学习收口按钮文案严格绑定状态：未学完显示「标记学完并加入复习」，已学完显示「已学完 · 已入复习 / 未入复习」并提供撤销切换；旁边提供「立即盲讲自测」快捷入口。
- `/plans` 工作台提供状态筛选、双进度条卡片、置顶、继续学习 CTA 与分阶段路线图；AppShell 在 `Learn · 内化台` 首位新增「学习计划」。

### D5：伴学反馈桥复用修订队列

- 不新增第二个队列文件，复用 `.kb/revision-queue.json`：
  - `RevisionItem` 新增可选 `kind: 'revision' | 'question' | 'note'`（旧条目缺省 `revision`）与 `planId: string | null`（旧条目缺省 `null`）；
  - `RevisionIntent` 新增伴学意图：`explain`、`analogy`、`practice`、`check-understanding`、`pitfall-note`。
- 捕获弹窗顶部切换「伴学疑问 / 笔记」与「修订文档」，提供「存入收件箱」与「存入并复制伴学上下文」。
- 队列抽屉支持「全部 / 伴学疑问与笔记 / 文档修订」筛选、`kind` 徽标与计划标签、单条与按筛选批量复制结构化上下文包。
- 上下文包纯生成函数位于 `revision-queue/core.js`，包含条目 ID、类型、关联计划/阶段/日志、文档相对路径与四层护栏、精确锚点、用户疑问/笔记，以及 `synova queue apply` / `synova plan check` 回写提示。

### D6：CLI、Skill 与状态文件写入边界

- `synova plan list|show|check|checkpoint` 与 `synova study brief` 全量支持 `--json`、离线可用；`synova queue list/add` 支持 `--kind` 与 `--plan`。
- `.kb/*.json` 只经 `synova` CLI 原子读写；外部 Agent 严禁手改。
- 新增公开技能 `kb-skills/synova-study/SKILL.md` 并注册进 `kb-skills/manifest.json`，随 `synova sync --write` 分发；规范五步伴学流，明确不自动 `git commit`。

---

## 四、备选方案与否决理由（Considered Options）

| 方案 | 否决理由 |
|---|---|
| 学习态继续放浏览器 `localStorage` | 外部伴学 Agent 无法读取；多端与 CLI 无法共享；与 ADR-0005 的侧车原子写方向冲突。 |
| 新建 `.kb/study-state.json` 与第二个反馈队列 | 制造第二真源；学习态与复习态需要联动，拆文件后一致性成本更高。 |
| 计划内直接在校学习按钮里改 `.md` 勾选状态 | 违反 App 正文只读边界；Markdown 勾选与侧车状态容易漂移。 |
| 让伴学对话内嵌 App | 与「外部 Agent 会话伴学」定位冲突，且会引入模型/密钥/流式 UI 的维护面。 |
| 用 `map` 阅读顺序替代学习计划 | 地图是常青拓扑，无法表达阶段、实践检查点与计划状态；会强制把执行计划塞进地图。 |
| 学完即调用 FSRS 评分 | 用户尚未自测时没有评分依据；改为 `enrolledAt + 次日到期`，把激活与评分解耦。 |
| 继续把疑问/笔记塞进修订项意图 | `kind` 语义是关键查询维度；只用意图无法稳定区分「伴学反馈」与「文档修订」。 |

---

## 五、影响与后果（Consequences）

### 正面收益

- 学习推进与复习留存分开展示，用户能明确「继续学哪篇」与「哪些已学内容需要回炉」。
- 外部伴学 Agent 有稳定的开场状态包与回写命令，形成可复用的伴学闭环。
- 旧计划、旧复习态与旧队列零迁移成本：兼容模式、`reviewCount` 推导与可选字段保证平滑升级。
- 计划结构、学习态与反馈队列各有单一真源，App 与 CLI 行为不会漂移。

### 维护代价与工程约束

- `.kb/learning-state.json` 与 `review-state.json` 的联动跨越两个文件，激活失败时可能出现「已学完但未入复习」；UI 如实显示「已学完 · 未入复习」并提供重试入口。
- 检查点 key 采用位置序号，计划重排后旧 key 可能指向不同检查点；属于可接受的执行期语义，重新勾选即可。
- 兼容模式只有单阶段清单，无法表达实践检查点；需要完整体验的计划应补齐 `## 学习阶段`。
- `?plan=` 与 `?route=` 互斥，同一文档需在两个入口间切换；换取阅读页顶部不与路线栏叠放。

### 验收标准

1. 侧栏 `Learn · 内化台` 首位可见「学习计划」，进入 `/plans` 默认展示进行中计划。
2. 每张计划卡片同时呈现学习推进度与复习稳固度，主按钮随状态在「继续学习：…」与「去复习」间切换。
3. 勾选实践检查点刷新后仍保留；`?plan=` 阅读页只显示 `DocPlanBar`，上下篇保留计划上下文。
4. 「标记学完并加入复习」后，文档当日不进入到期、次日进入；`reviewEnabled: false` 不进入到期。
5. 旧数据结构（无 `learning-state.json`、旧 `review-state.json` 无 `enrolledAt`、旧队列无 `kind`/`planId`、旧计划无 `## 学习阶段`）下 `/`、`/plans`、`/doc/[...slug]` 与 API 均零报错。
6. `npm run typecheck`、`npm test`、`npm run test:cli`、`npm run build` 全部通过。

---

## 六、开放问题（Open Questions）

- 是否需要「按周/日期」排期学习计划？Phase 1 只做阶段与检查点，排期留待实际使用后再评估。
- 检查点是否需要支持稳定哈希 key 而不是位置序号？当前保持 `1.1` 直观可读，计划大改时接受重新勾选。
- 伴学对话是否需要在 App 内保留只读记录？当前上下文包复制到外部 Agent，App 内只维护队列状态。