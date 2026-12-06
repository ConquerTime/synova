# 私有知识库（Synova · 星脑）

这是你的私有资料库根目录。它默认只应存在于本地或你自己的私有远端，不进入公开 App 仓。

## 四层目录

| 目录 | 用途 |
|---|---|
| `sources/` | 外部原始资料：文章剪藏、课程/开源笔记、外部面经；可归档只读 HTML |
| `wiki/` | 整理后的常青知识：概念、专题、系统设计、`_maps/` 主题地图 |
| `self/` | 个人经历与资产：项目复盘、STAR 故事、面试复盘、学习日志 |
| `spaces/` | 场景工作台：学习计划、面试冲刺包、分享提纲（只引不抄） |

## 快速开始

公开仓采用扁平布局：仓库根就是 App；clone 到 `app/` 后，`app/package.json` 即 App 根。

1. **安装公开 App**（任选其一）：

   ```bash
   # 如果手上已有公开仓 checkout，可直接运行它的 bootstrap 脚本：
   bash <公开仓根目录>/scripts/bootstrap.sh --kb .
   # 公开仓尚未创建时，可用 APP_REPO=<本地路径或现有仓> 覆盖默认地址

   # 或手动 clone：
   git clone https://github.com/ConquerTime/synova.git app
   ```

2. **安装依赖并启动**：

   ```bash
   cd <KB 根目录>/app
   npm ci
   npm run dev
   ```

   如果 App 与 KB 不在同一父目录，启动时用 `KB_ROOT` 指向本目录：

   ```bash
   KB_ROOT=<KB 根目录> npm run dev
   ```

## Interview profile

把 `self/projects/_interview-profile.example.json` 复制为 `self/projects/_interview-profile.json`，填写自己的项目、主稿与口径词典。没有该文件时，`/interview` 只显示配置引导，不生成项目 tabs、60s 稿或 provenance 高亮。字段说明见同目录 `_interview-profile.md`。

## 版本管理

- `.kb/` 是 Companion App 的本地状态（复习记录、AI 会话等），模板默认忽略；如需版本化，自行从 `.gitignore` 移除。
- `app/` 与 `node_modules/` 也被忽略，App 由公开仓独立升级。
- 不要把 API Key、`.env.local`、绝对路径或他人的私有资料提交到公开仓。

更完整的仓库模型见公开仓的 `docs/adr/0003-open-source-split-and-brand.md`。
