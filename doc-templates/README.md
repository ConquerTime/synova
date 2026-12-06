# Synova · 星脑 面试排练台新增文档格式模版总览

本目录存放所有可被 `/interview` 面试排练台自动解析识别的 Markdown 标准模版。复制到私有 KB 对应目录并改名填写即可；项目 tabs、60s 稿与口径高亮由 KB 的 Interview profile 配置驱动。

> 模版存放在公开仓根目录的 `doc-templates/` 内，避免在未复制启用前被 `KbIndexManager` 扫描污染知识库和题库。

---

## 模版索引与四层目录映射

| 文档类型 | 模版文件 | 放入位置与命名约定 | 映射到的界面模块 |
|---|---|---|---|
| **新项目主稿**（完整经历） | [01-project-walkthrough.template.md](01-project-walkthrough.template.md) | `self/projects/<slug>-project-walkthrough.md`（或带日期后缀） | **排练台**（60s 稿 + 2min 主线稿 + 钩子 + 边界）+ **5 分钟急救台** + **知识库/模拟场** |
| **项目专题深挖**（单模块细讲） | [02-project-deep-dive.template.md](02-project-deep-dive.template.md) | `self/projects/<项目slug>-<专题名>.md`（如 `nova-sandbox-deep.md`） | **排练台**（自动挂到对应项目 tab 下作专题稿）+ **项目追问卡片** |
| **AI Agent 八股章节** | [03-baguwen-chapter.template.md](03-baguwen-chapter.template.md) | `wiki/ai-agent/<两位数字>-<主题名>.md`（如 `10-agent-sandbox.md`） | **知识点闪卡（AI Agent 八股）** + **阅读所在章节原文抽屉** |
| **前端与全栈专题**（含 Mermaid 图） | [04-fullstack-topic.template.md](04-fullstack-topic.template.md) | `wiki/frontend-fullstack/<两位数字>-<主题名>.md`（如 `11-webgpu-wasm.md`） | **知识点闪卡（前端与全栈链路 · 含 Mermaid 盲讲）** + **练习/模拟追问** |
| **面经 / 外部真题集** | [05-mianjing-bank.template.md](05-mianjing-bank.template.md) | `sources/interviews-ext/<名称>.md` | **知识库（面经分类）** + **模拟场（AI 前端真题专场）** |
| **基线题库 & 课程模拟追加行** | [06-question-bank-and-mock-rows.template.md](06-question-bank-and-mock-rows.template.md) | 直接追加进 `spaces/interview-sprints/question-bank.md` 或 profile 的 `knowledge.helloAgentsMockFile` 指向文件 | **模拟场（薄弱项复测 & 历史踩坑对照）** |

---

## 快速复制命令示例

```bash
# 在公开仓根目录找到模板，复制到你的私有 KB 根目录：

# 1. 新增一个项目主稿（例如新项目 slug 叫 voiceagent）
cp doc-templates/01-project-walkthrough.template.md \
   <KB 根目录>/self/projects/voiceagent-project-walkthrough.md

# 2. 为已有 Nova 项目新增一篇专题深挖稿（前缀 nova- 会自动归入 Nova 平台）
cp doc-templates/02-project-deep-dive.template.md \
   <KB 根目录>/self/projects/nova-sandbox-security-deep.md

# 3. 新增一篇八股章节
cp doc-templates/03-baguwen-chapter.template.md \
   <KB 根目录>/wiki/ai-agent/10-agent-security-sandbox.md

# 4. 新增一篇前端与全栈专题
cp doc-templates/04-fullstack-topic.template.md \
   <KB 根目录>/wiki/frontend-fullstack/11-edge-webgpu-wasm.md

# 5. 新增一份外部面经真题
cp doc-templates/05-mianjing-bank.template.md \
   <KB 根目录>/sources/interviews-ext/2026-12-mianjing-bank.md
```

---

## 写法黄金法则（让解析器精准抓取你的重点）

1. **保留 YAML Frontmatter**：每份文档顶部保留轻量 YAML Frontmatter（`title`、`domain`、`status`、`tags`），让 Synova 知识图谱和 `/interview` 排练台都能干净索引。
2. **口述稿段落请放在引用块 `>` 中**：空行分段后，每段会自动变成排练台的一条独立提词行，左侧生成段落路标。
3. **`**加粗词**` 就是骨架锚点**：骨架模式下只露出 `**...**` 中的锚点词；挖空模式下会自动提取数字、量词和含「不/只/降级/取舍」的加粗关键词。
4. **章节命名保留数字前缀**：`wiki/ai-agent/` 与 `wiki/frontend-fullstack/` 必须以两位数字开头（如 `10-xxx.md`、`11-xxx.md`）。
5. **新题尽量往表格/列表末尾追加**：按编号或末尾追加可以保证既有卡片的熟练度与间隔排期不错位。
6. **Interview profile（项目与口径配置）**：真实项目不要写进代码。复制公开仓 `kb-template/self/projects/_interview-profile.example.json` 到你的 KB：
   ```bash
   cp <公开仓根目录>/kb-template/self/projects/_interview-profile.example.json \
      <KB 根目录>/self/projects/_interview-profile.json
   ```
   字段说明见同名 `_interview-profile.md`；`projects[]` 配置项目主稿/总览/节标题/题库前缀，`provenance[]` 配置 A/B/C/D 口径。没有该文件时 `/interview` 显示配置引导，不生成项目 tabs 或口径高亮。

---

## Studio 制作包模版（第 5 层 `studio/<slug>/`）

以下 4 份模版服务于 Content Studio 出站创作层，须复制到仓库根目录下独立的 **`studio/<slug>/`** 目录中使用（**切勿放入 `wiki/`、`self/`、`sources/` 或 `spaces/`**，以免污染核心四层搜索与 FSRS 复习队列）。

| 制作包文件 | 模版文件 | 复制目标路径 | 用途与核心标记 |
|---|---|---|---|
| **选题简报**（必选） | [07-studio-brief.template.md](07-studio-brief.template.md) | `studio/<slug>/00-brief.md` | 声明 `stage`、`redaction_profile`、`based_on` 相对路径引用、逻辑 `workspace` 与 `external_urls` |
| **技术长文母稿**（必选） | [08-studio-article.template.md](08-studio-article.template.md) | `studio/<slug>/01-article.md` | `H2`/`H3` 结构 + 代码块与 Mermaid 资产标记（`<!-- studio:asset id=... -->`） |
| **双轨分镜脚本**（必选） | [09-studio-video-script.template.md](09-studio-video-script.template.md) | `studio/<slug>/02-video-script.md` | `<!-- studio:scene ... article_ref=... -->` + `>` 口播逐字稿 + ```` ```yaml visual ````（含 `source_asset`） |
| **衍生与回流笔记**（可选） | [10-studio-derivatives.template.md](10-studio-derivatives.template.md) | `studio/<slug>/03-derivatives.md` | 小红书 / X Thread 提纲，以及发布后评论区高价值问题回流清单 |

### Studio 快速复制命令示例

```bash
# 在公开仓根目录找到模板，复制到你的私有 KB 根目录（以新选题 2026-12-agent-memory 为例）：
mkdir -p <KB 根目录>/studio/2026-12-agent-memory

cp doc-templates/07-studio-brief.template.md \
   <KB 根目录>/studio/2026-12-agent-memory/00-brief.md

cp doc-templates/08-studio-article.template.md \
   <KB 根目录>/studio/2026-12-agent-memory/01-article.md

cp doc-templates/09-studio-video-script.template.md \
   <KB 根目录>/studio/2026-12-agent-memory/02-video-script.md

# 可选：需要多平台分发或评论回流时复制
cp doc-templates/10-studio-derivatives.template.md \
   <KB 根目录>/studio/2026-12-agent-memory/03-derivatives.md
```

### Studio 使用与隔离规则

1. **零二进制与零绝对路径**：`studio/<slug>/` 只存纯文本 Markdown；严禁写入本机绝对路径（如用户主目录下的绝对路径、`~/`）或跨根软链，外部视频工程目录统一放在仓外。
2. **本机私有配置单独初始化**：如需启用本机脱敏词典与外部工作区映射，请在 KB 根目录从示例复制为 `.local.json`（已 `.gitignore`，切勿提交）：
   ```bash
   cp .kb/studio-redaction.example.json .kb/studio-redaction.local.json
   cp .kb/studio-config.example.json .kb/studio-config.local.json
   ```
3. **保持双轨资产引用一致**：修改 `01-article.md` 中的 Mermaid 或代码块后，同步核对 `02-video-script.md` 中各 Scene 的 `article_ref` 与 `source_asset` 锚点。
