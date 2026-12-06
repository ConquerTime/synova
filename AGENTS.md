<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## 公开仓隐私边界（CRITICAL）

公开仓、公开文档、示例、测试、commit message 与 PR 中禁止出现：

- 个人项目名、slug、别名；简历指标、项目叙述、题库反馈/ID、来源短缩写；
- 内部系统代号、真实公司标签、私有文件名/路径、真实地图名与阅读顺序、wiki 专题路径；
- 本机绝对路径（用户主目录、盘符路径、`~/`）、邮箱、密钥。

允许：通用技术名词（Go、Frontend、Agent 等）、公开供应商/平台名、公开模板结构短语。真实数据只留在私有 KB；提交前运行维护者隐私闸门（私有工具，不随公开仓导出）。
