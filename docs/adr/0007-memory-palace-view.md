# ADR-0007：Markdown 驱动的一等记忆宫殿与两级盲讲闭环（Memory Palace）

- **编号**：ADR-0007
- **状态**：Proposed
- **日期**：2026-12-08
- **决策者**：Owner + AI
- **关联文件**：
  - [AGENTS.md](../../kb-template/AGENTS.md)
  - [GLOSSARY.md](../../GLOSSARY.md)
  - [ADR-0002](0002-map-driven-reading-route.md)（地图阅读路线）
  - [ADR-0005](0005-revision-queue-handoff.md)（CLI 介导的修订队列交接）
  - [ADR-0006](0006-study-plan-and-learning-loop.md)（阶段学习计划与学新/复习闭环）
  - `cli/src/lib/palace/schema.js`（新增：App 与 CLI 共用纯函数校验器）
  - [parser.ts](../../src/lib/kb/parser.ts)、[types.ts](../../src/lib/kb/types.ts)、[index-manager.ts](../../src/lib/kb/index-manager.ts)
  - [study-mode.ts](../../src/lib/kb/study-mode.ts)、[weak-spots.ts](../../src/lib/kb/weak-spots.ts)、[format-checker.ts](../../src/lib/kb/format-checker.ts)
  - [DocReaderView.tsx](../../src/components/DocReaderView.tsx)、[AppShell.tsx](../../src/components/AppShell.tsx)
  - `src/app/palaces/page.tsx`（新增：宫殿大厅一等视图）

---

## 一、背景与问题陈述（Context）

Synova 当前已具备「大纲盲讲（`outline`）」「Mermaid 盲讲（`mermaid`）」「口述挖空（`oral`）」三种单篇记忆模式，以及地图阅读路线（ADR-0002）、阶段学习计划与双进度闭环（ADR-0006）。但在面对**高密度长文**与**跨文档领域体系**时，仍有三处认知断点：

1. **缺少稳定空间坐标**：大纲盲讲仍是线性树列表，知识图谱的力导向布局每次会漂移，无法激活大脑的**空间位置记忆（Method of Loci）**；
2. **故事动线与机制隐喻缺少一等载体**：对于无故事线的纯理论或体系文档，缺少把抽象概念绑定到固定物理房间与生活故事线索的原生视图；外部独立 HTML 方案受限于仅 `sources/` 允许 `.html`，无法进入 `wiki/`、图谱、弱点与 FSRS 闭环；
3. **缺少「宏观地形图 → 微观细部」的两级视野**：主题地图（`wiki/_maps/`）目前只有线性 `## 阅读路线` 与文本表格，尚不能以空间蓝图直观呈现整个领域内各模块的学习态、FSRS 到期与活跃弱点分布。

---

## 二、决策驱动因子（Decision Drivers）

- **Markdown 单一真源**：宫殿结构完全声明在 `.md` 文档内，不引入独立二进制资产或第二套内容库；App 对正文保持只读。
- **零新增 `.kb/` 状态文件**：房间级盲讲弱点直接复用 `.kb/review-state.json` 的 `weakSpots` 与 FSRS 评分，疑问与修订复用 `.kb/revision-queue.json`，学习进度复用 `.kb/learning-state.json`。
- **单篇与领域同构（Two-Level Zoomable）**：单篇文档宫殿与 `wiki/_maps/` 领域总宫殿使用同一套 Schema 与同一套 React/SVG 蓝图渲染器，仅靠可选 `docRef` 区分叶子房间与跨文档跳转房间。
- **与既有约定正交解耦**：宫殿与 `## 阅读路线`（ADR-0002）、`## 学习阶段`（ADR-0006）并行共存、各自独立，互不绑架。
- **渐进兼容与隐私边界**：无宫殿块的现有文档与旧 `.kb/` 数据零报错；Schema、示例、测试与内置 Skill 仅使用通用占位内容。

---

## 三、决策内容（Decision）

### D1：Markdown 声明契约（```` ```palace ```` 围栏块）

在任意四层 Markdown 文档（`wiki/`、`sources/`、`self/`、`spaces/`，含 `wiki/_maps/`）中，使用围栏代码块 ```` ```palace ```` 声明宫殿 JSON；解析器同时兼容 ```` ```palace-json ```` 别名（规范推荐写 ```` ```palace ````，与 ```` ```mermaid ```` 对称）：

````markdown
```palace
{
  "version": 1,
  "id": "example-domain-palace",
  "title": "示例领域总宫殿",
  "layout": "wings",
  "wings": {
    "top": ["overview"],
    "left": { "label": "离线阶段", "tone": "cyan", "rooms": ["ingest", "index"] },
    "right": { "label": "在线阶段", "tone": "violet", "rooms": ["retrieve", "rerank"] },
    "bottom": ["eval"]
  },
  "links": [
    { "from": "index", "to": "retrieve", "label": "索引提供召回", "tone": "cyan" }
  ],
  "rooms": [
    {
      "id": "overview",
      "locusName": "门厅总览台",
      "scene": "scale",
      "highlight": true,
      "techTitle": "核心架构权衡",
      "story": "具体生活化场景线索……",
      "points": ["**要点一**：……"],
      "quizPrompt": "口述该模块的核心取舍？",
      "docRef": "../demo/01-first.md"
    }
  ]
}
```
````

解析与约束口径固定为：

1. **纯函数共享校验**：Schema 定义与校验器位于 `cli/src/lib/palace/schema.js`（ESM、零外部依赖），Next.js App 与 `synova` CLI 共用同一实现。
2. **四大内置蓝图布局**：`stack`（多层建筑剖面）、`wings`（对称双翼与中轴竖井）、`hub`（围合庭院平面图）、`pipeline`（工厂蛇形流水线），配套 16 种内置微缩道具 `scene`、重点房间的 `highlight` 斜纹异化，以及带确定性 2D 防重叠避让的 `links[]` 因果连线。
3. **多块处理**：一篇文档默认取首个合法 ```` ```palace ```` 块为主宫殿；存在多个合法块时，在 `mode=palace` 顶部提供宫殿切换器，不静默丢弃。
4. **容错降级**：JSON 语法或 Schema 校验失败时，不中断文档索引与正文渲染；原文阅读页展示可读诊断卡，健康台账（[format-checker.ts](../../src/lib/kb/format-checker.ts)）记为可修复告警。
5. **原文阅读页折叠呈现**：在 `mode=read`（原文阅读）下，```` ```palace ```` 不渲染大段原始 JSON 源码，而渲染为紧凑的 **「🏛️ 记忆宫殿入口卡片」**（标题、布局原型、房间数、活跃弱点数，以及「打开蓝图 / 直接遮挡盲讲 / 查看原始 JSON」操作）。

---

### D2：扩展 `StudyMode` 与 `/palaces` 一等大厅

1. **阅读器原生模式（Phase 1）**：
   - [study-mode.ts](../../src/lib/kb/study-mode.ts) 将 `StudyMode` 扩展为：
     ```ts
     type StudyMode = 'read' | 'outline' | 'mermaid' | 'oral' | 'palace';
     ```
   - `supportsStudyMode(doc, 'palace')` 仅当 `doc.palaceBlocks.length > 0` 时返回 `true`。
   - 深链遵循既有约定：`/doc/[...slug]?mode=palace`（可选 `&view=explore|journey|quiz`），与 `?route=`、`?plan=` 引导条无缝共存。
   - 宫殿渲染器实现为原生 React + SVG 组件树（`src/components/palace/`），直接复用 App 主题变量、路由跳转与 API 状态，不走 iframe 沙箱。
2. **一等宫殿大厅 `/palaces`（Phase 2）**：
   - 在 [AppShell.tsx](../../src/components/AppShell.tsx) 的 `Learn · 内化台` 导航区新增「记忆宫殿」入口（`/palaces`）。
   - 页面分为两区：
     - **领域总宫殿**：聚合所有含 `docRef` 的地图/总纲宫殿，展示领域整体学习推进度、到期数与活跃弱点数；
     - **单篇精读宫殿**：按 `domain` 分组，支持按「有模糊房间 / 待复习 / 全部」筛选，一键进入 `?mode=palace&view=quiz`。

---

### D3：单篇宫殿与领域总宫殿的两级缩放模型（Zoomable Palace）

通过房间对象的可选字段 **`docRef?: string`**（相对于当前 `.md` 的标准相对 `.md` 路径，遵循 `AGENTS.md` 链接规范）统一两类宫殿：

| 维度 | 单篇宫殿（Doc Palace） | 领域总宫殿（Map Palace） |
|---|---|---|
| 所在文件 | `wiki/`、`sources/`、`self/` 单篇笔记 | `wiki/_maps/*.md`（或跨篇总纲） |
| `rooms[].docRef` | 通常省略（可选指向延伸参考） | 指向该房间对应的核心子文档（如 `../demo/01-first.md`） |
| 链接与断链 | 无额外出链 | [parser.ts](../../src/lib/kb/parser.ts) 将 `docRef` 纳入 `outboundLinks`，自动生成**反向链接**与**断链检测**；断链房间显示占位徽标 |
| 房间状态叠加 | 叠加本篇 `palace-room` 弱点（绿 ✓ / 橙 ?） | 实时聚合目标文档的 `learning-state`（未学/在学/已学）+ `review-state`（FSRS 稳固度 + 到期 + 子弱点数） |
| 交互钻取 | 展开故事、锚点、代码与追问防线 | 展开高层骨架 + **「📖 阅读笔记」** +（若目标文档也有宫殿）**「🏛️ 钻入子宫殿」**，面包屑一键返回总宫殿 |

**两项明文边界**：
- **与 `## 阅读路线` 二者独立**：同一张 `wiki/_maps/` 地图可同时声明 `## 阅读路线`（线性连读唯一口径）与 ```` ```palace ````（空间拓扑与故事动线）；二者顺序与覆盖集合各自独立，不强行互检一致，健康台账仅校验 `docRef` 断链与 Schema 合法性。
- **只引不抄**：领域总宫殿的房间只放空间定位、跨模块因果与 1–3 条骨架锚点，禁止把目标文档的长正文复制进 JSON。

---

### D4：与 FSRS、弱点体系、伴学队列的原生闭环

严守**零新增 `.kb/` 状态文件**原则，所有运行时状态复用既有三个侧车：

```mermaid
flowchart LR
  P["宫殿遮挡盲讲 (mode=palace)"] -->|"标记 模糊 / 秒记"| WS["review-state.json · weakSpots (kind: palace-room)"]
  P -->|"盲讲完成并手动确认评分"| FSRS["review-state.json · FSRS 排期"]
  P -->|"单房间提疑问 / 记修订"| RQ["revision-queue.json (kind: question / revision)"]
  LS["learning-state.json"] -->|"聚合未学/已学徽章"| MP["领域总宫殿热力状态"]
  WS -->|"汇总活跃弱点数"| MP
  WS -->|"进入弱点切片复习"| REV["/review & /plans"]
```

1. **房间级弱点（[weak-spots.ts](../../src/lib/kb/weak-spots.ts) 扩展）**：
   - `WeakSpotRecord['kind']` 扩展为 `'h2' | 'mermaid' | 'palace-room'`；
   - 稳定 key 格式：`palace:<palaceId>:<roomId>`；
   - `titleSnapshot` 记录 `room.locusName + ' · ' + room.techTitle`，`fingerprint` 为房间核心要点短哈希，复用既有 `reconcile` 逻辑容忍房间重排或改名；
   - 盲讲中点 **「🔄 模糊」** → 写入/递增该房间弱点 `stuckCount`；点 **「✅ 秒记」** → 消红清理该弱点；
   - **「🔄 只刷模糊」** 直接消费该文档的 `palace-room` 活跃弱点（彻底替代单文件 HTML 里的孤立 `localStorage`）。
2. **FSRS 复习闭环（手动确认，不自动污染排期）**：
   - 遮挡盲讲完成全部房间（或手动点击「结束本轮盲讲」）后，面板底部展示标准 FSRS 评分条（Again / Hard / Good / Easy），按本轮「秒记/模糊」占比高亮建议档位，由用户**手动点击确认**后写入 `.kb/review-state.json`；
   - `/review` 的弱点切片复习与 `/plans` 的复习稳固度自动纳入 `palace-room` 活跃弱点数。
3. **伴学与修订队列闭环（ADR-0005 / ADR-0006）**：
   - 房间详情面板提供「提疑问 / 记修订」入口，自动填充当前 `docId`、`palace:<palaceId>:<roomId>` 锚点与房间上下文，写入 `.kb/revision-queue.json`，供外部伴学 Agent 经 `synova study brief --json` 消费。

---

### D5：CLI 与 `memory-palace` Skill 对齐

- **CLI 命令**：
  - `synova palace validate [path]`：调用共享 `cli/src/lib/palace/schema.js` 校验单文件或全库 ```` ```palace ```` 块与 `docRef` 路径合法性；
  - `synova study brief --json`：透出文档是否含宫殿及活跃 `palace-room` 弱点列表。
- **Skill 双输出共源**：
  - `memory-palace` Skill 保留两种输出形态并共用同一份 JSON Schema：
    1. **Synova 原生模式**：输出合法 ```` ```palace ```` 块写入 `.md`（经 `synova palace validate` 验收）；
    2. **离线单文件 HTML 模式**：继续支持通过构建脚本导出自包含 HTML（用于对话即时渲染或离线分享）。

---

## 四、备选方案与否决理由（Considered Options）

| 方案 | 否决理由 |
|---|---|
| 仅在 `sources/` 存独立编译 `.html` 走 iframe 沙箱 | 仅 `sources/` 允许 `.html`，`wiki/` 与 `wiki/_maps/` 无法使用；iframe 沙箱无法原生打通 FSRS、弱点、反链、钻取路由与学习态聚合。 |
| 同目录新增 `.palace.json` 侧车文件 | 破坏 Markdown 单一真源；目录树出现双文件碎片，迁移/重命名时易失配。 |
| 新增 `.kb/palace-state.json` 存房间掌握度 | 与 `.kb/review-state.json` 的 `weakSpots` 语义重复，导致 `/review`、`/plans` 与 `synova study` 维护两套弱点口径。 |
| 为领域总宫殿另起第二套 Schema | 渲染器、校验器与 Skill 维护成本翻倍；仅靠可选 `docRef` 即可自然统一两级宫殿。 |
| 要求领域总宫殿与 `## 阅读路线` 强一致 | 二者服务不同认知维度（空间拓扑/故事动线 vs 线性阅读顺序），强一致会增加维护摩擦。 |
| 盲讲结束后自动提交 FSRS 评分 | 误触或中途退出容易污染 FSRS 间隔排期，保留建议档位 + 手动确认更稳妥。 |

---

## 五、分阶段实施路线（Phased Rollout）

| 阶段 | 交付范围 | 验收标准 |
|---|---|---|
| **Phase 1：单篇原生阅读与盲讲闭环** | `cli/src/lib/palace/schema.js`、`parser.ts` 解析 ```` ```palace ````（兼容 ```` ```palace-json ````）、`study-mode.ts` 扩展 `'palace'`、`DocReaderView` 原文入口卡 + `mode=palace` 原生 React/SVG 蓝图引擎（4 布局 + 16 道具 + 2D 防重叠）、接入 `palace-room` 弱点与 FSRS 手动评分条 | 含 ```` ```palace ```` 的 `.md` 自动解锁「🏛️ 记忆宫殿」模式；原文模式折叠为入口卡；标模糊写入 `.kb/review-state.json` 且刷新持久化；`npm run typecheck` 与 `npm test` 全绿 |
| **Phase 2：领域总宫殿与 `/palaces` 大厅** | `docRef` 纳入 `outboundLinks`/反链/断链检测、地图房间聚合 `learning-state` 与 `review-state` 热力徽章、支持「阅读笔记 / 钻入子宫殿」面包屑、`/palaces` 一等大厅与 `AppShell` 导航入口 | 地图文档正确渲染领域总宫殿并实时反映子文档学习/到期/弱点状态；断链进健康台账；支持两级钻取与一键返回 |
| **Phase 3：CLI 与伴学联动** | `synova palace validate`、房间级「提疑问/记修订」写入 `revision-queue.json`、`synova study brief` 透出宫殿弱点、`memory-palace` Skill 增加 Synova 原生输出模式 | CLI 离线校验全库通过；房间疑问可被 `synova queue` 拉取并回写；维护者隐私闸门通过 |

---

## 六、影响与代价（Consequences）

### 正面收益
- 记忆宫殿成为 Synova 与大纲盲讲、Mermaid 盲讲并列的一等学习视图，完整纳入 FSRS 复习、弱点追踪与伴学闭环；
- 领域总宫殿让 `wiki/_maps/` 从静态索引进化为可钻取、带学习与遗忘热力状态的空间地形图；
- 离线 HTML 模板与 App 原生组件共用同一套 JSON Schema，维持极低的 AI 生成与维护成本。

### 维护代价与工程约束
- `.md` 文末嵌入 60–120 行 JSON 会拉长源码行数；推荐统一置于文末 `## 记忆宫殿` 节，App 原文阅读默认折叠为入口卡；
- 离线 `template.html` 与 App 原生 `src/components/palace/` 需共享或定期同步布局算法与 16 种 `scene` 道具定义，避免行为漂移。
