---
title: 【示例选题】为什么多数 Agent 记忆系统越用越慢
slug: YYYY-MM-sample-topic
stage: brief                    # idea | brief | article | video-scripting | animating | published | retrospect
redaction_profile: strict       # strict | generalized | public
based_on:                       # 示例占位路径，复制到私有 KB 后按实际文件替换；严禁绝对路径
  - ../../wiki/example-domain/01-sample-topic.md
  - ../../self/projects/sample-project-walkthrough.md
  - ../../sources/courses-books/sample-reference.md
workspace:                      # 仅存逻辑子目录与轨道声明，严禁写本机绝对路径或 ../
  subpath: YYYY-MM-sample-topic
  tracks: [video]               # 可选包含 video | demo
external_urls:                  # 仅存放公开远程 URL
  demo_repo: ""
  wechat: ""
  bilibili: ""
---
# 【选题简报】为什么多数 Agent 记忆系统越用越慢

创建日期：YYYY-MM-DD。
用途：复制到 `studio/<slug>/00-brief.md` 后填写。严禁在此文件写入本机绝对路径、二进制媒体文件或未经脱敏的内部敏感实体。

> **口径提示**：所有引用 `self/` 的数据必须先核实或按 `redaction_profile` 泛化；未落盘的设想标明「推演/泛化趋势」，绝不编造线上埋点。

---

## 一、选题定位与受众钩子

- **目标受众**：正在搭建 Agent / RAG 系统、遇到长会话检索退化的一线工程师。
- **反共识切入点**：问题往往不在向量库选型，而在于把**工作记忆、情节记忆、语义记忆**混进了同一个检索池。
- **一句话结论**：按生命周期拆分三层记忆，并用异步压缩配合确定性降级，比盲目调 Top-K 更有效。

---

## 二、脱敏档位与安全边界

- **当前档位**：`strict`（对外仅保留抽象架构与泛化趋势，禁止出现真实公司名、内部代号、内网地址与精确业务埋点）。
- **允许引用的公开依据**：
  - 原理部分引用 `../../wiki/example-domain/01-sample-topic.md`。
  - 实战经验来自 `../../self/projects/sample-project-walkthrough.md`（仅保留脱敏后的工程取舍）。
- **本选题禁止出现项（占位检查）**：
  - `[占位] 内部系统真名 / 内部仓库路径 / 未公开精确 QPS`

---

## 三、交付物与制作节奏

- [ ] `01-article.md`：完成长文母稿（包含 Mermaid 架构图与关键策略伪代码）
- [ ] `02-video-script.md`：完成双轨分镜脚本（绑定 `article_ref` 与 `source_asset`）
- [ ] `03-derivatives.md`：整理多平台摘要并在发布后记录评论区回流问题
- [ ] 通过 Gate 1 / Gate 2 / Gate 3 安检后，再同步 `.studio-handoff/storyboard.json` 至外部工作区
