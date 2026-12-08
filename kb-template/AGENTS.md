> 本文件由 Synova 公开仓模板生成，可本地修改。
> 文中 ADR 链接指向公开仓；`doc-templates/` 也属于公开仓，KB 仓不包含这些目录。

# Second Brain · 人机共建协议 (`AGENTS.md`)

> Interview profile：在 `self/projects/_interview-profile.json` 配置项目后，`/interview` 才会生成项目 tabs、60s/2min 稿与口径高亮；示例见同目录 `_interview-profile.example.json`。


本仓库是个人长期知识库，由 **本人 + AI 协作共建**。Markdown（`.md`）仍是唯一可编辑的真相源（Single Source of Truth）；`sources/` 可额外归档只读 HTML 原始资料；Companion App 由 `synova` CLI 下载并启动预构建运行时（旧模型 A 下位于 `app/`），只负责浏览、知识网络可视化、检索与间隔复习。

---

## 公开仓隐私边界（CRITICAL）

公开仓、公开文档、示例、测试、commit message 与 PR 中禁止出现：

- 个人项目名、slug、别名；简历指标、项目叙述、题库反馈/ID、来源短缩写；
- 内部系统代号、真实公司标签、私有文件名/路径、真实地图名与阅读顺序、wiki 专题路径；
- 本机绝对路径（用户主目录、盘符路径、`~/`）、邮箱、密钥。

允许：通用技术名词（Go、Frontend、Agent 等）、公开供应商/平台名、公开模板结构短语。真实数据只留在私有 KB；提交前运行维护者隐私闸门（私有工具，不随公开仓导出）。



## 一、四层架构与信任边界（CRITICAL）

| 层级目录 | 定位 | 写入与改写边界 | 信任级别 |
|---|---|---|---|
| `sources/` | **外部·原始资料**（文章剪藏、课程/开源笔记、外部面经、PDF/图表资产） | 尽量保留出处（URL / 作者 / 日期）与原貌；AI 可做排版清洗与摘要，**禁止篡改或扭曲原文表述** | 外部参考（只读归档） |
| `wiki/` | **外部·整理后知识**（常青概念、专题对比、系统设计、`_maps/` 主题地图） | **人 + AI 共建核心区**：提炼多份 `sources/` 的共性与取舍，随认知迭代持续更新，主动链接上游 `sources/` 与下游 `self/` | 个人当前认知 |
| `self/` | **个人·经历与资产**（`self/profile.md` 简历口径、工作项目复盘、STAR 故事库、真实面试复盘 `self/interviews/`、学习日志） | **最高事实口径（Ground Truth）**：**严禁 AI 编造、扩写或推测**项目指标、角色职责、上线数据与作者归属；不确定的数字标明出处或留白 | 个人 Ground Truth |
| `spaces/` | **场景工作台**（阶段学习计划、面试冲刺包、分享提纲） | **投影层，只引不抄**：通过标准相对路径引用前三层节点完成组装，不把 `wiki/` 或 `self/` 的大段正文再复制一遍；面试冲刺场景投影可含轻量轮次映射与倒排时间表 | 派生视图 |

`.kb/` 为 Companion App 侧车目录（存放 `review-state.json` 的 FSRS 复习记录、`learning-state.json` 的学习态与计划进度、`revision-queue.json` 伴学/修订队列、`ai-sessions/` 抽测记录等），AI **不要手动修改 `.kb/` 内部 JSON**，统一经由 `synova queue` / `synova plan` / `synova study` 读写，所有知识内容只写 `.md`。

### 面试闭环目录约定（CRITICAL）

- `self/profile.md`：个人简历事实与指标口径的唯一真相源；与 `self/projects/*.md` 共同构成 Ground Truth。数字、角色与上线结果只能来自这里或用户明确确认。
- `self/interviews/`：真实面试复盘，按 `YYYY-MM-DD-<company>-<round>.md` 命名；属于个人 Ground Truth，与 App 侧车目录 `.kb/ai-sessions/`（本地抽测记录）严格区分。
- `spaces/` 的面试冲刺场景投影（如 `spaces/interview-sprints/<company>-<round>.md`）可以包含**轻量轮次映射**与**倒排时间表**，但仍须链接而不复制 `sources/`、`wiki/`、`self/` 的长正文。
- `self/stories/story-bank.md` 的定量数字应带 `**Provenance:**` 标记（`source: <库内相对路径>`、`user-stated YYYY-MM-DD`、`derived-unverified`、`user-cannot-confirm`）；缺省按 `derived-unverified` 处理，`user-cannot-confirm` 为不可逆的硬覆盖。

### `sources/` 的 HTML 原始资料例外（CRITICAL）

- **仅 `sources/` 允许 `.html` / `.htm` 单文件资料**；`wiki/`、`self/`、`spaces/` 仍只接受 `.md`。
- HTML 在 Companion App 中以 `kind: 'html'` 的轻量一等文档索引：进入目录树、全文检索、Markdown→HTML 反链与最近更新；**不参与**知识图谱、覆盖率矩阵、健康台账、FSRS 复习、学习模式与 AI 抽测。
- HTML 通过沙箱 iframe 原样预览；v1 仅支持自包含单文件，不服务同目录相对资源，也不支持库外本地路径预览。
- HTML 属于外部原始资料，**不是个人 Ground Truth**；AI 整理时不得把 HTML 内容当作 `self/` 的事实口径或个人经历来源。

---

## 二、链接规范（标准相对路径为第一公民）

1. **优先使用标准相对路径 Markdown 链接**，保证在 IDE（Cmd+Click）、GitHub 与 Companion App 中都能直接跳转：
   - 示例：`../../wiki/demo/01-first.md`
   - 示例：`../../self/projects/orion-inventory-sync.md`
2. Companion App 会自动解析正文中所有 `.md` 相对链接、`sources/` 下的 `.html` / `.htm` 相对链接及 Frontmatter 关系边，生成 **反向链接（Backlinks）** 并检测 **断链（Broken Links）**；同时兼容 `[[wikilink]]` 作为辅助语法。
3. 禁止链接到仓库外部的本地文件路径（如 `../external-repo/...`），如需引用外部项目请使用 GitHub/Web URL 或将原始资料沉淀进 `sources/`。

---

## 三、Frontmatter 规范（轻量可选，渐进增强）

普通 `.md` **不写 Frontmatter 也能被 App 索引、阅读与大纲盲讲**。AI 新建或整理结构化文档时，建议在文件顶部附带如下轻量 YAML Frontmatter：

```yaml
---
title: Agent 记忆系统
domain: ai-agent                 # 如 ai-agent | frontend-fullstack | system-design | career
status: evergreen                # inbox | digesting | evergreen | stale
tags: [memory, context, agent]
prereqs:                         # 前置知识（构成学习依赖边）
  - ./04-tool-calling.md
sources:                         # 溯源边（提炼自哪些外部原始资料）
  - ../../sources/courses-books/hello-agents-day1-notes.md
related:                         # 横向关联 / 个人实战落地（wiki <-> self）
  - ../../self/projects/orion-inventory-sync.md
---
```

说明：
- `layer` 由顶层目录自动推断，无需手写。
- `prereqs` / `sources` / `related` 数组中的路径一律使用相对于当前 `.md` 文件的相对路径。
- 如果 `wiki/` 某篇核心专题尚无对应 `self/` 实战项目，不要硬凑链接，留空即可（App 健康台账会自动提示“缺实战落地”）。

---

## 四、可自动解锁的书写约定

1. **H2 / H3 标题 + `**加粗锚点**`**：App 的「大纲盲讲」模式会自动折叠正文、只保留标题与每节里的 `**加粗关键词**`，因此撰写 `wiki/` 时尽量把核心结论、取舍条件和易错边界加粗。
2. **Mermaid 图**：使用标准 ```` ```mermaid ```` 代码块，App 会自动抽取进「Mermaid 盲讲」模式。
3. **口述稿段落（`self/projects/`）**：长段口述文稿放进引用块 `>` 中并空行分段，每段中的 `**关键词**` 与量化数字会自动解锁「口述骨架 / 挖空模式」。

---

## 五、四条标准人机协作工作流

1. **Ingest（摄入原始资料）**：用户丢入文章/课程笔记/外部面经 → 放入 `sources/`，保留出处并设 `status: inbox` 或 `digesting`；同时扫描现有 `wiki/`，建议应该更新哪几篇而不是盲目新建重复文件。
2. **Synthesize（提炼成知识网）**：把 `sources/` 中已经消化理解的内容整合进 `wiki/` 专题，补齐 `sources` 溯源边与 `prereqs` 依赖边，并在 `_maps/` 主题地图中纳入索引。
3. **Distill Self（采访式沉淀个人经历）**：整理 `self/` 时，AI 以“采访者”方式向用户确认项目角色、真实指标、失效边界与复盘，所有量化数据必须来自用户明确确认或已核实源码/简历口径，绝不编造。
4. **Garden（定期知识园丁巡检）**：定期结合 App 健康台账，清理 `inbox` 积压、修复断链、检查孤立节点、把过期观点标为 `stale` 并补充实战连接。

---

## 六、领域拆分与跨领域关联规范

### 1. 领域下拆分子领域（目录克制，逻辑渐进）

- **目录边界与深度上限**：App 只递归扫描 `sources/`、`wiki/`、`self/`、`spaces/` 四个顶层目录，禁止在仓库根目录另建知识目录；`wiki/` 下物理目录最多 3 层（`wiki/<domain>/<subdomain>/<slug>.md`），避免路径过深增加相对链接维护成本。
- **三阶段演进阈值**：
  - **< 15 篇**：保持 `wiki/<domain>/` 扁平，用文件编号/前缀、`tags` 与主题地图分节组织，不过早建子目录。
  - **15 ~ 30+ 篇（推荐主形态）**：物理建 1 层子目录（如 `wiki/ai-agent/memory/`），Frontmatter 仍保持大领域 `domain`（省略时 App 也默认取第 2 段目录名作为 `domain`），用 `tags` 细分方向，并在 `wiki/_maps/` 下新建子领域地图收口阅读顺序，防止覆盖矩阵碎裂。
  - **子领域已独立闭环时**：当该方向已同时具备独立的 `sources/`、多篇 `wiki/` 专题与对应 `self/` 实战时，可在 Frontmatter 显式升级为层级 `domain`（如 `domain: ai-agent/eval`）或提升为一级领域目录（如 `wiki/llm-eval/`），以便在覆盖矩阵中单独追踪闭环健康度。
- **目录调整后查断链**：拆分或迁移文件后，须同步更新受影响的相对路径链接，并通过 Companion App 健康台账的「断链检测」核验。

### 2. 跨领域关联机制（四层织网，由细到粗）

1. **文档级语义边**：跨领域文档直接使用相对路径互链——前置基础写入 `prereqs`（依赖边）、横向对照/互补写入 `related`（关联边）、正文行文提及使用标准相对 Markdown 链接（自动生成反向链接）。
2. **主题地图桥接（`wiki/_maps/` 多层 MOC）**：知识增多后可演化为「子领域地图 → 单领域总图 → 跨领域桥接图 / 顶层总图」三层地图（参考 `wiki/_maps/example-map.md`），用 Mermaid 标明跨域依赖，用 `related` 串联各领域核心入口。
3. **个人项目枢纽（`self/projects/`）**：真实工程项目天然横跨多个技术域，项目复盘文档应主动链接所涉及的全部 `wiki/` 领域专题，在知识图谱中形成跨领域 Hub 节点。
4. **场景动态拼装（`spaces/`）**：按阶段目标（面试冲刺、学习计划、对外分享）跨领域引用组装所需节点，严格遵守“只引不抄”。

### 3. 主题地图的阅读路线约定（`## 阅读路线`）

- **显式顺序**：需要连续阅读的主题地图，用 `## 阅读路线` 节声明线性顺序；App 据此生成只读的**阅读路线**（派生视图，不落盘定义，详见 [ADR-0002](https://github.com/ConquerTime/synova/blob/main/docs/adr/0002-map-driven-reading-route.md)）。
- **唯一写法**：解析范围到下一个 H1/H2 为止；成员必须是**顶层有序列表**（`1.`、`2.`）中每个列表项的**第一个相对 `.md` 链接**，链接后的说明文字忽略。无序列表、表格与 `prereqs` 都不用于推断路线顺序。
- **缩进口径**：`## 阅读路线` 标题与顶层有序列表项允许 0–3 个空格缩进；4 个空格按 CommonMark 视为代码块。lazy continuation 本版不做。
- **成员判定**：0–3 空格的**任何有序项**都算路线成员，即使视觉上像缩进的子列表；4 个空格及以上的列表项不单独入列。

  ```md
  ## 阅读路线

  1. [示例步骤一](../demo/01-first.md)
  2. [示例步骤二](../demo/02-second.md)
  ```

- **边界**：成员可来自任意层；第一版不含 `.html` 原始资料；断链会以占位显示，请通过健康台账修复；没有该节或该节为空的地图不生成路线。
- **唯一口径**：同一地图里若还有周次表、编号表等说明性内容，**以 `## 阅读路线` 为路线顺序的唯一口径**，其他内容只作补充说明。

### 4. 阶段性学习计划（`spaces/study-plans/`）与伴学工作流

- **职责解耦**：`wiki/_maps/` 的 `## 阅读路线` 是常青知识拓扑与参考顺序；`spaces/study-plans/*.md` 是阶段性执行计划。两者并存，不互相替代。
- **显式 `## 学习阶段`**：需要 App `/plans` 工作台与 `synova plan` 命令识别的计划，用 `## 学习阶段` 到下一个 H1/H2 之间的 `###` 声明阶段：
  - 上游资料：`- 资料：` / `- 上游：` 后的相对路径链接，或指向 `sources/` 的链接；
  - 核心学习项：有序列表或任务列表中每个条目的**首个相对 `.md` 链接**，构成线性顺序；断链保留占位、不编号、不计入进度分母；
  - 实践检查点：没有 `.md` 链接的任务列表项，key 形如 `1.1`。
- **兼容模式**：没有 `## 学习阶段` 的旧计划会回退到 `map` 的 `## 阅读路线` 或 `related` 中的 `wiki/` / `self/` 链接，App 以轻提示标注；建议逐步补齐显式阶段。
- **可选 Frontmatter**：`plan_status: active | paused | completed`、`journal`（学习日志相对路径）、`lab_ref`（仓外实验仓逻辑名，严禁绝对路径）、`map`（关联主题地图相对路径）。缺省 `plan_status` 由 `status` 推断：`stale → paused`、`evergreen → completed`、其余 `active`。
- **学新与复习正交**：阅读中把文档标记「学完并加入复习」会写入 `.kb/learning-state.json`，并对尚无 FSRS 评分的文档激活次日到期；未学文档绝不进入复习到期队列。学习推进度与复习稳固度（分母仅计已学文档）在 `/plans` 与 `synova plan show` 中分开呈现。
- **伴学反馈桥**：阅读页的伴学疑问/笔记与文档修订共用 `.kb/revision-queue.json`，条目带 `kind: revision | question | note` 与可选 `planId`。外部伴学 Agent 的推荐流：
  1. `synova study brief --json` 读取开场状态包；
  2. 用费曼解释、类比、带练或理解核对回应 `question` / `note` 条目；
  3. 实验与最小复现放在仓外，证据回填 `self/journal/`；
  4. `synova queue apply <id>` 回写处理结果，`synova plan check ... --status learned` 打卡学完，`synova plan checkpoint ... --key 1.1 --done` 勾选实践项；
  5. 缺少事实或意图不清时用 `synova queue ask <id>` 追问，不阻断其余条目。
- **公开技能**：`synova-study` 技能随 `synova sync --write` 分发到 `.agents/skills/synova-study/`，详细步骤见该技能 `SKILL.md`。

---

## 七、第 5 层 Content Studio 出站创作层（`studio/`）协议

`studio/` 是本仓库独立于核心四层（`sources/`、`wiki/`、`self/`、`spaces/`）的第 5 层顶层目录，专门承载面向外部发布的技术长文、双轨视频分镜与多平台衍生内容。

### 1. 零污染隔离边界（CRITICAL）

1. **核心四层索引与复习零入侵**：
   - `KbIndexManager` 的默认四层索引、全文搜索、健康台账、断链统计以及 `.kb/review-state.json`（`ts-fsrs` 复习调度）**严禁纳入** `studio/` 目录与 `.kb/studio-*` 文件；`studio/` 仅可作为可选出站图层在工作台或图谱开关中显式展示。
   - Studio 运行时侧车状态统一落在 `.kb/studio-state.json` 与 `.kb/studio-sessions/`，**绝不写入或篡改** `.kb/review-state.json` 与 `.kb/interview-*`。
2. **与 `spaces/` 的职责边界**：
   - `spaces/` 是**对内投影层（只引不抄）**，服务学习计划与面试冲刺；
   - `studio/` 是**对外创作层（Outbound Production Packet）**，承载完整叙事母稿与视频逐字稿，但只能通过 `00-brief.md` 的 `based_on` 向下游引用 `wiki/`、`self/`、`sources/`，**禁止反向把未经核实的对外宣传口径写回 `self/` Ground Truth**。
3. **严禁二进制与本机绝对路径**：
   - `studio/<slug>/` 内**只允许纯文本 Markdown**，严禁存放任何二进制音视频/渲染产物（`.mp4`、`.webm`、`.wav`、`.mp3`、`.png` 等）以及含 `node_modules` 的重型代码工程；外部动画工程与媒体大文件统一放在仓外独立工作区。
   - **严禁写入本机绝对路径**（如用户主目录下的绝对路径、盘符路径、`~/`）或跨根软链接（`ln -s`）；`00-brief.md` 中只记录逻辑标识 `workspace.subpath`（默认等于 `slug`，严禁包含 `..` 或绝对路径前缀），公开外链仅使用 `external_urls` 的远程 HTTP/HTTPS URL。

### 2. Production Packet 四文件标准契约（`studio/<slug>/`）

每个创作选题在 `studio/<slug>/` 下对应一个标准轻文本制作包（模版位于公开仓根 `doc-templates/07~10-studio-*.template.md`；模型 A 下为 `<kb>/app/doc-templates/`）：

| 文件 | 定位 | 核心结构要求 |
|---|---|---|
| `00-brief.md` | **选题简报与契约头** | Frontmatter 含 `title`、`slug`、`stage`、`redaction_profile`、`based_on`（相对路径）、`workspace`（`subpath` + `tracks`）、`external_urls` |
| `01-article.md` | **技术长文母稿** | `H2`/`H3` 分节 + `**加粗锚点**` + 标准代码块与 ```` ```mermaid ```` 图（同时作为视频分镜的上游视觉资产池） |
| `02-video-script.md` | **双轨分镜脚本** | 每个 Scene 使用 `<!-- studio:scene id=... type=... article_ref=... target_sec=... -->` 锚定长文段落，并成对编写 `>` 口播逐字稿与 ```` ```yaml visual ```` 动画指令 |
| `03-derivatives.md` | **衍生分发与回流（可选）** | 小红书图文 / X Thread 改写提纲，以及发布后评论区高价值问题与实测结论回流清单 |

### 3. 本机私有配置隔离（`.kb/studio-*.local.json`）

- **`.kb/studio-redaction.local.json`（强制 `.gitignore`）**：保存真实禁止词（`blocked_terms`）、泛化代号映射（`alias_map`）、正则红线（`sensitive_patterns`）与项目公开策略（`project_policies`），**严禁提交进 Git**。
- **`.kb/studio-config.local.json`（强制 `.gitignore`）**：保存本机外部工作区根目录（`workspaceRoot`）与少数独立仓库的轨道覆写（`overrides`），**严禁提交进 Git**。
- 仓库内仅跟踪不含任何真实敏感实体与真实本机路径的示例模板：`.kb/studio-redaction.example.json` 与 `.kb/studio-config.example.json`。

### 4. Studio 人机协作约定

1. **按模版建包与声明溯源**：新建选题时从公开仓根 `doc-templates/`（模型 A 下为 `<kb>/app/doc-templates/`）复制四文件模版到 `studio/<slug>/`，先明确 `based_on` 相对路径与 `redaction_profile`（`strict | generalized | public`）。
2. **脱敏先行与口径零编造**：AI 协助起草 `01-article.md` 与 `02-video-script.md` 前须遵守脱敏档位；引用 `self/` 项目指标时只能使用已核实数据或明确标注的泛化量级，绝不编造线上埋点或暴露内部真名/内网地址。
3. **双轨资产同步**：修改 `01-article.md` 中的代码块或 Mermaid 图后，应核对 `02-video-script.md` 里对应的 `article_ref` 与 `source_asset` 标记，防止长文与口播/动画脚本口径漂移。
4. **发布后知识回流**：将评论区高价值追问与实测纠偏先登记在 `03-derivatives.md`，再按「Synthesize / Distill Self / Garden」流程沉淀回 `wiki/` 或 `self/`。

---

## 八、外部代码与实验仓边界

本仓库只承载纯文本知识与轻资产，**可运行代码与多语言依赖一律放在仓外**，仓内只沉淀可复盘的认知与证据：

| 代码形态 | 存放位置（仓外） | 沉淀回本仓库的内容 |
|---|---|---|
| **教学跟练 / 实验验证**（语言特性、单点复现、课程作业） | `~/lab/<topic>/`（临时验证放 `~/lab/scratch/`） | 真实命令、终端输出、踩坑与对比数据写入 `self/journal/`；10～40 行最小核心片段内联进 `wiki/` 或 `self/journal/` |
| **成型独立项目**（可演示、可开源或入简历） | `~/projects/<name>/`（独立 Git 仓） | 架构取舍、真实指标与项目复盘写入 `self/projects/` |
| **内容创作重资产**（视频动画工程、成片、配套 Demo） | `~/studio-workspace/<slug>/`（Studio 为私有扩展，协议随私有仓维护） | 轻文本蓝图与脚本按 ADR 约定管理 |

- **引用方式**：在文档中溯源仓外代码时，记录 **GitHub URL + 固定 Commit Hash**（或实验仓逻辑名如 `lab/example-starter`），遵循第二节链接规范不写本机绝对路径或跨仓相对路径。
- **反哺闭环**：实验跑通后，先将一手证据记入 `self/journal/`，再把提炼出的常青规律更新进对应 `wiki/` 专题。

---

## 九、修订队列协作（Read-to-Action Bridge）

Companion App 的阅读页、AI 抽测与健康台账会把修改意图沉淀为**修订项**，汇聚到本机**修订队列**（`.kb/revision-queue.json`，默认 Git 忽略，跨设备不同步）。

- **App 对正文只读**：**修订项**不会直接改写四层 `.md`，也不内置行级 diff；最终改稿由外部 Agent 在 IDE/CLI 完成。
- **统一经 CLI 交接**：不要手工编辑 `.kb/` 下的队列 JSON，使用 `synova queue` 读写；即使 App 未启动也可离线处理。
- **批处理纪律**：拉取全部 `open` 后按文档归组，逐条改完立即 `synova queue apply <id>`；遇到 `self/` 缺失事实或意图歧义时 `synova queue ask <id>` 转为 `needs-info`，继续处理其余条目而不阻断整批。
- **四层护栏**：`sources/` **修订项**只做消化提炼进 `wiki/`，不修改原文（`.html/.htm` 仅整篇）；`self/` **修订项**严禁编造数字、角色与上线结果。
- **验收权归人**：Agent 不自动执行 `git commit` / `git push`；用户在 App 内对照热刷新成稿后选择「验收关闭」或附追评打回。

---

## Agent skills

### Issue tracker

Issue 与 spec 记录在各自仓库的 GitHub Issues 中，通过 `gh` CLI 读写。公开 App 仓的说明见 [issue-tracker](https://github.com/ConquerTime/synova/blob/main/docs/agents/issue-tracker.md)。

### Triage labels

使用五个默认 triage 标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。详见公开 App 仓的 [triage-labels](https://github.com/ConquerTime/synova/blob/main/docs/agents/triage-labels.md)。

### Domain docs

单上下文（single-context）布局：KB 根目录 `GLOSSARY.md`（按需创建）；公开 App 仓的目录与 ADR 说明见 [domain](https://github.com/ConquerTime/synova/blob/main/docs/agents/domain.md)。
