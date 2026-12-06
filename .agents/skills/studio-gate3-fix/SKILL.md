---
name: studio-gate3-fix
description: Fix studio/<slug>/ source Markdown according to a Content Studio Gate 3 (AI semantic fingerprint) audit report, clearing combination-leak risks and article-vs-script claim drift without fabricating data. Use when the user asks to handle, fix, or clear Gate 3 findings, "Gate 3 消警", "根据审计报告修改", or shows a yellow light caused by L3 flagged.
---

# Gate 3 审计报告 → 修改 studio 源文件

目标：让下一次 Gate 3 审计 `passed: true`。放行灯只看**最近一次**审计，没有手动忽略机制，所以只能改稿后重跑。规则背景与协议见私有仓的 Studio 指南与 AGENTS.md 第七节（不随公开仓导出）。

## 硬性边界（先读）

- **只改 `studio/<slug>/` 下的 `.md`**。不改 `self/`（个人 Ground Truth）、`sources/`、`wiki/`；不手动编辑 `.kb/` 下任何 JSON。
- **不编造数据**。数字、断言只能取自 `based_on` 引用的文档；找不到出处就泛化（量级/趋势）或删除，并告诉用户。
- **不把敏感原文带出去**：审计报告和 `based_on` 里常含真名、内部代号、精确指标。回复用户时用「报告第 N 项」指代，不要复述真名；绝不把报告原文写进仓库任何文件。
- 不写本机绝对路径，不放二进制。
- 不替用户改 `slug`/目录名（会固化在外链与外部工作区路径里）；若报告指出 slug 本身泄密，只提示并让用户决定。

## 步骤

1. **定位报告**：读取最新的 `.kb/studio-sessions/l3-<slug>-<毫秒时间戳>.json`（按时间戳取最大，只读）。关键字段：
   - `verdict.passed`、`verdict.summary`
   - `verdict.fingerprintRisks[]`：`severity`（high/medium/low）、`location`、`combination`、`reason`、`suggestion`
   - `verdict.driftRisks[]`：`severity`、`articleClaim`、`scriptClaim`、`reason`、`suggestion`
   - `rawMarkdown`：模型完整分析
2. **判断报告类型**：
   - `fingerprintRisks`/`driftRisks` 有内容 → 走第 3、4 步。
   - 两数组为空但 `passed: false` 且 summary 提示「未解析出结构化 JSON」→ 这是**格式失败**，从 `rawMarkdown` 的表格/清单里提取 high/medium 项当作风险处理；若 rawMarkdown 也无实质风险，不要改稿，告诉用户换模型后重跑。
   - 稿件为空（报告提示 `01-article.md`/`02-video-script.md` 为空）→ 不能靠改稿消警；告诉用户先写稿。可把报告里的「前置预警」清单当作写稿禁忌。
3. **处理 `fingerprintRisks`（组合反推泄密）**，按 `severity` 从 high 到 low：
   - 找到 `location` 所在文件与位置；检查**正文、代码块与注释、Mermaid 节点标签、`yaml visual` 的 target/callout** 是否都含该组合——视频分镜里的标签同样会被审计。
   - 破坏「组合」而不是只改一个词：泛化业务场景与规模（精确数字→量级，如「数百条」）、合并或抽象技术栈与供应商名、去掉可检索锚点（内部编号、文件名、文档链接、真实时间线）、把私有组件名换成通用角色名。
   - 参考 `.kb/studio-redaction.local.json` 的 `alias_map` 作为统一代号；该文件只读，不要在回复里列出 `blocked_terms`。
   - 同步检查 `00-brief.md` 的 `title`；标题含代号时改标题。
   - 改完后，用 `suggestion` 对照自检：改写后的描述能否仍唯一指向某家公司/项目？
4. **处理 `driftRisks`（长文 vs 口播口径漂移）**：
   - 对每项比对 `articleClaim` 与 `scriptClaim`，在 `based_on` 文档中找权威口径（注意前提条件，如「历史离线数据集」不能说成线上实测）。
   - 以权威口径为准，**两侧一起改**，使数字、范围、前提、限定词一致；口播里需要保留的前提词用 `**加粗**` 做重音锚点。
   - 权威口径不存在或相互矛盾 → 两侧都改成泛化表达，并在回复中列出需要用户确认的点，不要自行选一个数字。
5. **保持双轨一致**（AGENTS.md 7.4.3）：改了 `01-article.md` 的章节/代码块/Mermaid 后，核对 `02-video-script.md` 的 `article_ref`、`source_asset` 仍指向存在的锚点；改口播时不要破坏 `<!-- studio:scene ... -->` 与 ```` ```yaml visual ```` 配对。
6. **自检 Gate 1/2（确定性，免费）**：若 dev server 在运行，
   ```bash
   curl -s http://localhost:<端口>/api/studio/corpus | python3 -c "import sys,json;d=json.load(sys.stdin);[print(p['slug'],p['gate']['trafficLight'],p['gate']['summary']['headline']) for p in d['packets'] if p['slug']=='<slug>']"
   ```
   目标：不能出现红灯；Gate 2 无新增「悬空无出处」。端口以终端输出为准（默认 3210，被占用会顺延）。服务未运行就跳过并说明。
7. **交还用户**：Gate 3 会调用用户配置的第三方模型，**不要自己触发** `POST /api/studio/audit`。请用户在 `/studio?tab=gate&slug=<slug>` 点「运行 Gate 3 AI 语义审计」；通过后黄灯里的 Gate 3 项消失。

## 回复格式

简洁列出：
- 已处理：按报告项编号，每项一句「改了什么、在哪个文件」（不复述敏感原文）。
- 需用户确认：权威口径缺失、slug 泄密、无法判断是否误报的项。
- 下一步：重跑 Gate 3；若再次「未解析出结构化 JSON」，建议在「模型设置」换模型。

## 不要做

- 为了过审而删光有价值的技术内容；优先泛化，其次才是删除。
- 用 `[REDACTED]` 之类占位符留在成稿里。
- 把误报当事实去改 `self/` 或 `wiki/`；这类知识回流走 AGENTS.md 的 Synthesize / Distill Self 流程，由用户确认。
