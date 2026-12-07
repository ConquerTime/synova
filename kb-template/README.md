# 私有知识库（Synova · 星脑）

这是你的私有资料库根目录。它默认只应存在于本地或你自己的私有远端，不进入公开 App 仓。

## 四层目录

| 目录 | 用途 |
|---|---|
| `sources/` | 外部原始资料：文章剪藏、课程/开源笔记、外部面经；可归档只读 HTML |
| `wiki/` | 整理后的常青知识：概念、专题、系统设计、`_maps/` 主题地图 |
| `self/` | 个人经历与资产：项目复盘、STAR 故事、面试复盘、学习日志 |
| `spaces/` | 场景工作台：学习计划、面试冲刺包、分享提纲（只引不抄） |

## 启动

推荐使用 Synova CLI，知识库内不会出现 App 源码或依赖：

```bash
# 在任意目录安装并启动（首次会下载运行时）
npx synova-cli

# 或全局安装后
synova
```

如果当前目录不是知识库根目录，可显式指定：

```bash
synova --kb <本目录>
```

CLI 会从 `~/.config/synova/config.json`（Windows 为 `%APPDATA%\synova\config.json`）读取默认 KB，也可以用 `synova init --set-default` 写入。

## 从源码运行（贡献者）

```bash
git clone https://github.com/ConquerTime/synova.git
cd synova
npm ci
KB_ROOT=<本目录> npm run dev
```

旧模型 A（`scripts/bootstrap.sh` 把公开仓 clone 到 `app/`）仍然兼容，但已标记 legacy；CLI 检测到 `app/` 时只提示，不会删除。

## Skills

`.agents/skills/` 由 `synova init` 从公开仓的 `kb-skills/` 写入。`synova sync` 会展示 `AGENTS.md` 与 skills 的差异，默认不覆盖本地修改；确认后加 `--write`。

## Interview profile

把 `self/projects/_interview-profile.example.json` 复制为 `self/projects/_interview-profile.json`，填写自己的项目、主稿与口径词典。没有该文件时，`/interview` 只显示配置引导，不生成项目 tabs、60s 稿或 provenance 高亮。字段说明见同目录 `_interview-profile.md`。

## 版本管理

- `.kb/` 是 Companion App 的本地状态（复习记录、AI 会话等），模板默认忽略；如需版本化，自行从 `.gitignore` 移除。
- 不要把 API Key、`.env.local`、绝对路径或他人的私有资料提交到公开仓。
- 更完整的仓库模型见公开仓的 `docs/adr/0004-cli-distribution.md` 与 `docs/adr/0003-open-source-split-and-brand.md`。