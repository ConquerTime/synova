# Interview profile 配置说明

把 `_interview-profile.example.json` 复制到你的私有 KB（先进入目标目录，避免复制到错误位置）：

```bash
cd <KB 根目录>/self/projects
cp _interview-profile.example.json _interview-profile.json
```

如果从公开仓模板复制，源文件是 `kb-template/self/projects/_interview-profile.example.json`，目标固定为：

```text
<KB 根目录>/self/projects/_interview-profile.json
```

没有这个文件时，`/interview` 显示配置引导，不猜测项目，也不生成 provenance 高亮。

## 字段

- `projects[]`：每个项目的 `slug`、`title`、`mainFile`（相对 KB 根）、`overviewFile`（可空）、`aliases`、`questionPrefixes`、`sections`、`deepDives`、`resumeLine`、`cheatSheet`。
- `sections`：主稿/总览里的节标题片段，例如 `pitch60`、`pitch2min`、`oneMin`、`oral`、`hooks`、`followups`、`boundaries`、`closing`、`modules`、`memory`、`preview`、`deep`、`cheatSheet`、`resume`、`crossFaq`、`dWarnings`。
- `provenance[]`：`id`、`projectSlug`、`tier`（A/B/C/D）、`pattern`、`rule`；`pattern` 必须与主稿中的字符串一致。
- `standaloneScripts[]`：不属于项目总览的独立口述稿（开场串联、作品演示等），指定 `file` 与 `section`。
- `knowledge`（可选）：面经与课程题的扫描配置。
  - `defaultInterviewFile`：默认面经文件的 KB 相对路径；未配置时通用扫描 `sources/interviews-ext/` 下全部 `.md`。
  - `excludeFiles`：扫描面经目录时要跳过的文件名。
  - `companyTags`：题干中可识别的公司标签；未配置时不追加公司标签。
  - `helloAgentsMockFile`：Hello-Agents 模拟题文件的 KB 相对路径；未配置时不生成该类卡片。
  - `questionBankFile`：基线题库文件的 KB 相对路径；未配置时不生成题库卡片。

`strategy` 为**可选/预留**字段：当前解析由 `sections` 与 `deepDives` 驱动，缺省按 `standard` 处理，不再因为缺少该字段丢弃项目。

`deepDives[].kind` 支持：

- `timed-h2`：按 `headingPattern` 取多个 H2 串成稿；
- `single-quote`：取指定 H2 下的引用块成稿，可用 `cardsSection`/`cardsPattern` 抽卡；
- `numbered-points`：从指定 H2 的编号/符号段落抽卡；
- `h2-qa`：按 `qaPattern` 抽问答卡；
- `h3-cards`：把指定 H2 下的 H3 小节转成卡片。

## 运行时示例数据

公开代码不内置任何项目数据。内置的 provenance catalog 为空；`/interview` 的项目 tab、60s 稿与口径高亮全部来自本 profile。真实使用前请按自己的项目改写此文件。编辑 profile 后 App 会自动重载语料与 catalog；若页面停留较久，切换标签页或刷新即可。
