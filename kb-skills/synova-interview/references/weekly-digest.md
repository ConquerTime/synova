# 模式：weekly-digest — 复盘周报

先运行零 LLM 脚本汇总指定时间窗内的真实面试复盘，再由你（Agent）做轻量解读。默认只读，不写文件；用户要求留存时再写入 `spaces/interview-sprints/`。

## 何时运行

- 每周固定回顾一次真实面试进展；
- 一轮面试结束后，想快速看复发缺口与面试官优先级；
- 准备下一轮前，想先看最近几场的输赢分布与待补故事。

## Step 1 — 先跑脚本

在知识库根目录运行：

```bash
# 最近 7 天（默认）
node .agents/skills/synova-interview/scripts/weekly-digest.mjs --kb .

# 最近 14 天
node .agents/skills/synova-interview/scripts/weekly-digest.mjs --kb . --days 14

# 指定起始日期（覆盖 --days）
node .agents/skills/synova-interview/scripts/weekly-digest.mjs --kb . --since 2026-12-01

# 结构化输出，便于后续处理
node .agents/skills/synova-interview/scripts/weekly-digest.mjs --kb . --days 14 --json
```

脚本行为：

- 只扫描 `self/interviews/*.md`；
- 跳过练习/模拟记录（`practice: true`、`input_source: practice|mock`、`kind: practice|mock`、`source: practice|mock`）；
- 跳过没有有效日期、且文件名也不是 `YYYY-MM-DD-...` 的文件；
- 目录缺失或窗口内无记录时输出空摘要，退出码 0；
- 只读，不修改任何文件。

窗口规则：

- `--since YYYY-MM-DD` 优先，窗口为 `since ~ 今天`；
- 否则 `--days <n>`，窗口为 `今天-(n-1) ~ 今天`，默认 7；
- `--days` 必须是 1~3660 的整数，否则脚本以退出码 2 结束。

## Step 2 — 读脚本输出

Markdown 摘要包含：

1. 知识库的相对路径或目录名（不打印本机绝对路径）、时间窗与真实面试场次；
2. 结果分布（`pass` / `reject` / `pending` / unknown）；
3. 每场复盘的日期、公司、轮次、结果；
4. 面试官表露的优先级（来自 frontmatter 的原话，或 `## 面试官表露的优先级` 节的条目）；
5. 复发缺口（`## 新暴露的薄弱点 / 题库更新` 的短标签出现次数）；
6. 待补故事（`## 可沉淀或待补的新故事` 的条目）；
7. 被跳过的文件与原因。

JSON 结构（字段名固定）：

```json
{
  "kbRoot": ".",
  "window": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD", "days": 7, "since": false },
  "sessionCount": 2,
  "outcomes": { "pass": 1, "reject": 1, "pending": 0, "unknown": 0 },
  "sessions": [],
  "statedPriorities": [],
  "gaps": [],
  "recurringGaps": [],
  "pendingStories": [],
  "skipped": [],
  "missingDir": false
}
```

字段说明：

| 字段 | 说明 |
|---|---|
| `kbRoot` | 知识库相对路径或目录名；**不输出本机绝对路径** |
| `window` | `{ from, to, days, since }`；`since` 表示窗口是否由 `--since` 指定 |
| `sessions[]` | `{ file, company, role, round, date, outcome, inputSource, interviewerRole }` |
| `statedPriorities[]` | `{ company, role, round, date, speaker, quote, file }` |
| `gaps[]` / `recurringGaps[]` | `{ gap, count, sessions: [{ company, round, date, file }] }`；`recurringGaps` 只含出现 ≥ 2 次的条目 |
| `pendingStories[]` | `{ story, company, round, date, file }` |
| `skipped[]` | `{ file, reason }` |
| `missingDir` | 目录是否缺失 |

## Step 3 — 轻量点评

在脚本输出之上，只做三类解读：

1. **结果与节奏**：最近窗口的通过/拒绝/待定分布说明了什么？是否需要调整轮次节奏？
2. **复发缺口**：出现 ≥ 2 次的缺口优先处理；指出对应题库 ID（如果能在 `question-bank.md` 找到），建议状态从 `🟡`/`🔴` 更新。
3. **面试官优先级**：把原话与现有故事/项目对照，指出“有证据”与“暂无对应经历”的项。

规则：

- 只引用复盘文件里已有的事实，不新增数字、公司信息或面试官原话；
- 原话必须带来源（公司、轮次、日期、speaker）；
- 不说“高频考点”“大概率会问”这类没有来源的预测；需要推断时明确写“推断”；
- 窗口内没有记录时，直接说“本窗口没有真实面试复盘”，不要用常识补内容。

## Step 4 — 可选：留存周报

默认不写文件。用户要求留存时，写入：

`spaces/interview-sprints/weekly-digest-YYYY-MM-DD.md`

内容 = 脚本摘要 + 你的点评；文件内链接使用库内相对路径，不复制复盘正文。

## 收尾检查

- [ ] 先运行了零 LLM 脚本，点评基于脚本输出；
- [ ] 窗口与跳过规则符合用户参数；
- [ ] 点评只引用已有复盘事实，没有编造；
- [ ] 原话带来源，推断有标注；
- [ ] 默认没有写文件；留存时写在 `spaces/`；
- [ ] 没有写入 `.kb/`，没有自动提交。