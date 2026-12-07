---
name: synova-kb
description: 在 Synova 四层知识库（sources / wiki / self / spaces）中检索、记录与链接笔记时使用。
---

# Synova KB

当前目录是一个 Synova 知识库。所有知识内容以 Markdown 为唯一真相源，`AGENTS.md` 是本地人机共建协议，冲突时以它为准。

## 四层边界

- `sources/`：外部原始资料，保留出处与原貌，不篡改原文。
- `wiki/`：整理后的常青知识，主动链接上游资料与下游个人经历。
- `self/`：个人经历与事实口径，禁止编造数字、角色或上线结果。
- `spaces/`：场景投影，只引用前二层，不复制大段正文。

`.kb/` 是 Companion App 的状态目录，不要手动修改其中的 JSON。

## 工作方式

1. 先读 `AGENTS.md` 与目标目录下最近的文档，沿用已有命名和链接风格。
2. 新建文档前先检索是否已有同主题笔记；优先更新而不是重复创建。
3. 使用标准相对路径 Markdown 链接（如 `../../wiki/topic/note.md`），避免链接到知识库之外的本地路径。
4. 只写入 `.md`；`sources/` 下的 `.html` / `.htm` 视为只读归档。
5. 完成修改后列出新建、更新与待人工确认的内容。

## 修订队列（Read-to-Action Bridge）

Companion App 的阅读页、AI 抽测与健康台账会把修改意图写入本机 `.kb/revision-queue.json`（默认 Git 忽略）。该文件是本地状态，**不要手工编辑**，统一使用 CLI 读写：

- `synova queue list --status open --json`：离线拉取待处理**修订项**（App 未启动也可用）。
- `synova queue show <id> --json`：查看锚点、原文摘录、AI 抽测快照与四层护栏。
- `synova queue add <文档相对路径> --note "<备注>"`：在终端顺手新增**修订项**。
- `synova queue apply <id> --summary "<变更摘要>" --files "a.md,b.md"`：改完一条立即上报，等待人工验收。
- `synova queue ask <id> --question "<追问>"`：缺少事实或意图歧义时转为 `needs-info`。

### 批处理纪律

1. 先拉取全部 `open` **修订项**，按目标文档归组处理。
2. 每改完一条立即 `apply`，不要憋到最后批量上报。
3. `sources/` **修订项**只做消化提炼，更新 `wiki/`，不修改 `sources/` 原文；`.html` / `.htm` 仅整篇处理。
4. `self/` **修订项**缺真实数字、角色或结果时必须留白或 `ask`，严禁编造。
5. 遇 `self/` 红线或意图歧义转 `needs-info` 后继续处理其余条目，不阻断整批。
6. 不自动执行 `git commit` / `git push`，把改动留在工作区供人工验收。