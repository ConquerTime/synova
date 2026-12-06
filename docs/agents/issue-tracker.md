# Issue tracker: GitHub

本仓库的 issue 与 spec 存放在 GitHub Issues 中。所有操作使用 `gh` CLI。

## 约定

- **创建 issue**：`gh issue create --title "..." --body "..."`。多行正文使用 heredoc。
- **读取 issue**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列出 issue**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，配合 `--label` 与 `--state` 过滤。
- **将 issue 设为父 issue 的子 issue**：`gh issue create --parent <parent> ...`，或事后执行 `gh issue edit <parent> --add-sub-issue <child>`（`gh` 2.94+）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（使用数据库 id，见下方 **阻塞关系**）。若子 issue 功能不可用，在子 issue 正文顶部写 `Part of #<parent>`。
- **阻塞关系**：优先使用 GitHub 原生 issue 依赖（UI 可见的标准表示）。添加依赖：`gh issue create --blocked-by <n>,<n> ...` 或 `gh issue edit <child> --add-blocked-by <blocker>`（`gh` 2.94+）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 是阻塞 issue 的数字**数据库 id**（`gh api repos/<owner>/<repo>/issues/<n> --jq .id`，不是 `#number` 或 `node_id`）。若依赖功能不可用，在子 issue 正文顶部写 `Blocked by: #<n>, #<n>`。当所有阻塞 issue 关闭时，该 ticket 解除阻塞。
- **统计未关闭的阻塞项**：`gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by`（仅未关闭的阻塞项；0 表示可以开始）。`gh issue view <n> --json blockedBy` 也会列出已关闭的阻塞项，需要过滤：`--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **评论 issue**：`gh issue comment <number> --body "..."`
- **添加 / 移除标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **关闭**：先 `gh issue comment <number> --body "..."` 发布说明，再 `gh issue close <number>`。对已关闭的 issue 执行 `gh issue close --comment` 会丢弃评论但仍返回 0。

从 `git remote -v` 推断仓库；在 clone 内运行 `gh` 时会自动识别。

只向用户自己的仓库提交 issue。除非用户拥有 `mattpocock/skills`（这些技能的来源仓库），否则绝不要向它提交。在 fork 中，`gh` 可能默认指向 upstream 父仓库，因此每次会话第一次 `gh issue create` 前，先用 `gh repo view --json nameWithOwner` 检查目标仓库，若不是用户自己的仓库则向用户确认。

## Pull request 作为 triage 入口

**PRs as a request surface: no.** _（若本仓库将外部 PR 视为功能请求，改为 `yes`；`/triage` 会读取此标记。）_

当该标记为 `yes` 时，PR 会走与 issue 相同的标签和状态流程，使用对应的 `gh pr` 命令：

- **读取 PR**：`gh pr view <number>`，然后 `gh pr view <number> --comments`（非 TTY 环境下 `--comments` 只打印评论，不打印正文），以及 `gh pr diff <number>` 查看 diff。
- **列出待 triage 的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的 issue 与 PR 共用同一编号空间，因此裸写 `#42` 可能指两者之一：先用 `gh pr view 42` 解析，失败再回退到 `gh issue view 42`。

## 当技能要求 "publish to the issue tracker"

创建一个 GitHub issue。

## 当技能要求 "fetch the relevant ticket"

按上方 **读取 issue** 执行。

## Wayfinding 操作

供 `/wayfinder` 使用。**map** 是一个 issue，**child** issue 是 ticket。

- **Map**：单个带 `wayfinder:map` 标签的 issue，正文包含 Notes / Decisions-so-far / Fog。`gh issue create --label wayfinder:map`。
- **Child ticket**：作为 GitHub 子 issue 关联到 map（见 **将 issue 设为父 issue 的子 issue**）。若子 issue 功能不可用，把 child 加入 map 正文的任务列表，并在 child 正文顶部写 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。认领后分配给执行的开发者。
- **阻塞关系**：见 **约定** 中的 **阻塞关系**。
- **Frontier 查询**：列出 map 的未关闭 child（`gh issue list --state open`，限定为 map 的子 issue / 任务列表），排除存在未关闭阻塞项的（见 **统计未关闭的阻塞项**，或 `Blocked by` 行中的未关闭 issue）以及已有 assignee 的；按 map 顺序取第一个。
- **认领**：`gh issue edit <n> --add-assignee @me`，这是会话的第一次写操作。
- **解决**：`gh issue comment <n> --body "<answer>"`，然后 `gh issue close <n>`，最后把上下文指针（gist + 链接）追加到 map 的 Decisions-so-far。