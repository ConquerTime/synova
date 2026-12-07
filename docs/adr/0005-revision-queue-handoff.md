# ADR-0005：只读 Companion 与 CLI 介导的修订队列交接

在 Companion App 中阅读、抽测或巡检健康台账时产生的修改意图，以一次性**修订项**落盘于本机 `.kb/` 的**修订队列**中（默认 `.gitignore` 忽略，不进 Git）。App 继续对四层知识正文（`.md`）保持严格只读，由外部 AI Agent 通过 `synova queue` CLI 消费队列、修改 Markdown 并回报状态，最后由人在 App 内对照热刷新后的成稿两段式验收关闭。

## Considered Options

- **App 内直连已配置 LLM 改写 `.md` 并展示 Diff 应用**：实现快但会把 Companion App 推向简化版 Coding Agent；外部编码 Agent 天然具备全仓检索、跨文件链接维护、规范遵循与 Git 回滚能力，让 App 保持正文只读边界更清晰、维护成本更低。
- **允许外部 Agent 直接读写 `.kb/` 下的队列 JSON**：省去 CLI 子命令，但破坏了 `AGENTS.md` 与 `synova-kb` Skill 统一的「AI 不手改 `.kb/` JSON」铁律，且缺乏原子写保护，容易并发写坏状态文件。
- **仅提供「一键复制 Prompt」而不持久化队列**：零状态维护，但会迫使用户在每次阅读产生想法时打断心流，且无法支持 Agent 逐条回写 `applied` / `needs-info` 状态。复制结构化交接 Prompt 改为保留作无 CLI 场景的降级兜底。
- **将修订队列作为永久阅读批注层或纳入 Git 跟踪**：永久批注层会制造出与 Markdown 并行的第二真相源；纳入 Git 则会让短生命周期的修订过程产生噪音 commit 与合并冲突。

## Consequences

- **边界与写入契约**：Agent 仍严禁手改 `.kb/` JSON，统一经由 `synova queue`（`--json` 输出、临时文件 + `rename` 原子写）读写，即使 App 未启动也可离线处理；运行中的 App 对队列单文件做独立监听并通过现有 `/api/events` 推送 `queue-updated` SSE，不触发全库 Markdown 索引重建。
- **四层信任边界内建进状态机**：状态流转为 `open` ↔ `needs-info`、`open` → `applied` → `resolved` / 打回 `open`、`dismissed`（兼容复制 Prompt 场景从 `open` 手动关闭）。`sources/`（含沙箱 iframe 仅支持整篇捕获的 `.html`）默认定位为「消化提炼进 `wiki/`」而非修改原文；`self/` 遇缺失事实红线时 Agent 转 `needs-info` 追问而不中断其余批次；`studio/` 在 v1 保持隔离。
- **验收与留存克制**：App 验收以 Agent 变更摘要 + 改动文件跳转对照热刷新成稿为主，不在 App 内内置行级 `git diff` 渲染器；已关闭修订项短期滚动保留（最近 30 天或最多 100 条）可撤销且支持手动清空，避免 `.kb/` 膨胀。
- **规则随 `synova sync` 分发**：配套的 Agent 批处理纪律（按文档归组、逐条 `apply`、遇红线转 `needs-info`、不自动 `git commit`）写入 `kb-skills/synova-kb/SKILL.md` 与 `kb-template/AGENTS.md`，既有用户可通过 `synova sync --write` 平滑升级。
