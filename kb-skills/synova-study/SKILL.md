# synova-study · 阶段学习计划伴学技能

> 适用范围：本知识库的 `spaces/study-plans/` 学习计划、`.kb/learning-state.json`
> 学习态侧车与 `.kb/revision-queue.json` 伴学反馈桥。
> 本技能只描述通用工作流；真实项目名、本机路径与个人指标一律留在私有知识库。

## 铁律

1. **Markdown 是唯一正文真相源**：App 对四层 `.md` 严格只读；本技能只改 `.md` 正文。
2. **不要手改 `.kb/*.json`**：学习态、复习态与修订队列统一经由 `synova` CLI 原子写入。
3. **不自动 `git commit` / `git push`**：把改动留在工作区，由人工验收。
4. **四层护栏**：`sources/` 只读提炼，`self/` 严禁编造数字、角色与结果，`spaces/` 只引不抄。

## 标准五步伴学流

### 1. 立项建计划

在 `spaces/study-plans/<slug>.md` 新建计划，使用显式 `## 学习阶段`：

```md
---
title: 示例主题学习计划
domain: example-topic
status: digesting
plan_status: active
journal: ../../self/journal/example-topic-journal.md
lab_ref: lab/example-starter
map: ../../wiki/_maps/example-map.md
---

## 学习阶段

### 阶段一：建立基础模型

- 资料：[示例原始资料](../../sources/example-topic/overview.md)
- [ ] 用自己的话复述核心术语

1. [示例基础概念](../../wiki/example-topic/01-basics.md)
2. [示例核心机制](../../wiki/example-topic/02-mechanisms.md)
```

- `- 资料：` / `- 上游：` 或指向 `sources/` 的链接是上游资料。
- 有序列表或 `- [ ]` 中的首个相对 `.md` 链接是核心学习项，构成线性顺序。
- 没有 `.md` 链接的任务列表项是实践检查点，key 形如 `1.1`。
- **兼容模式**：已有旧计划没有 `## 学习阶段` 时，App 会回退到 `map` 的 `## 阅读路线` 或 `related` 中的 `wiki/` / `self/` 链接；建议逐步补上显式阶段。

### 2. 开场读取状态包

```sh
synova study brief --json
synova study brief --plan <planId-or-slug> --json
```

开场包包含：活跃计划的双进度、当前阶段、待完成实践检查点、待处理的
`question` / `note` 条目、关联文档的活跃 H2/Mermaid 弱点，以及 `journal` / `lab_ref`。

`--json` 输出还同时带出两块优先攻坚信息：

- `standalone`：待消化孤点总数与列表（不在任何活跃计划中的 `sources/` / `wiki/`
  单篇资料；已学完、已归档与旧数据 `reviewCount > 0` 的文档不会出现）。可建议用户
  在 App 阅读页用「消化完成 · 加入定期复习」或「读完归档 · 不入复习」快速收口。
- `interviewGaps`：修订队列中 `channel` 为 `interview-debrief` 且仍为
  `open` / `needs-info` 的面试复盘短板，直接按题目与卡壳上下文安排带练。

开场时优先处理 `weakSpots` 与 `interviewGaps`，再按 `standalone` 收口积压资料。

### 3. 费曼答疑与理解核对

优先处理队列里的伴学疑问或笔记：

```sh
synova queue list --kind question --json
synova queue list --kind note --plan <planId> --json
synova queue show <itemId> --json
```

- 用通俗解释、类比或逐步追问回应用户疑问。
- 需要核对理解时，先让用户复述，再指出缺口。
- 结构化的交接上下文可从 App 队列抽屉复制，或在 CLI 中查看 `synova queue show`。

### 4. 仓外带练与日志

- 实验与最小复现放在仓外实验工作区（逻辑名如 `lab/example-starter`），**不要把代码工程与二进制塞进知识库**。
- 真实命令、终端输出、踩坑与对比数据回填到 `self/journal/<topic>-journal.md`。
- 10–40 行最小核心片段可内联进 `wiki/` 或 `self/journal/`；更长示例只留逻辑名与结论。

### 5. 打卡与回写

- 学完一篇核心文档：

```sh
synova plan check <planId-or-slug> --doc wiki/example-topic/01-basics.md --status learned --enroll-review
```

  `--enroll-review` 会写入次日 FSRS 到期；未学文档不会进入复习队列。

- 勾选实践检查点：

```sh
synova plan checkpoint <planId-or-slug> --key 1.1 --done
```

- 处理完一条伴学条目：

```sh
synova queue apply <itemId> --summary "<已解答 / 已记录>"
```

- 缺少事实或意图不清时：

```sh
synova queue ask <itemId> --question "<需要用户补充的事实>"
```

## 计划状态维护

- `plan_status: active | paused | completed`；缺省时按 `status` 推断（`stale → paused`、`evergreen → completed`）。
- 置顶、续读点、检查点与状态覆盖都写入 `.kb/learning-state.json`，不要手改。
- 计划正文调整后，用 `synova plan list --status all --json` 与 `synova plan show <plan> --json` 复核解析结果。

## 禁止事项速查

- ❌ 手改 `.kb/review-state.json`、`.kb/learning-state.json`、`.kb/revision-queue.json`。
- ❌ 在公开示例、提交信息或文档里写真实项目名、本机绝对路径、邮箱或敏感指标。
- ❌ 自动提交或推送 Git。
- ❌ 让 App 内嵌聊天窗口或直接改写 Markdown 正文。