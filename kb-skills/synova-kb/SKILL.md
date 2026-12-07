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