---
title: 【示例分镜脚本】三层订单链路的工程取舍
slug: YYYY-MM-sample-topic
script_format: dual-track       # dual-track（口播逐字稿 + 编程动画指令双轨绑定）
target_total_sec: 78
article_source: ./01-article.md
---
# 【示例分镜脚本】三层订单链路的工程取舍

> **双轨契约说明**：
> 1. 每个分镜使用 `<!-- studio:scene id=... type=... article_ref=01-article.md#... target_sec=... -->` 锚定上游长文章节；
> 2. 引用块 `>` 写口播逐字稿，`**加粗词**` 用于提词器重音高亮与语速停顿提示；
> 3. 成对的 ```` ```yaml visual ```` 块声明动画布局、引用的上游资产 `source_asset` 与时序步骤。

---

## Scene 01 · [开场钩子] 为什么向量库越堆越慢

<!-- studio:scene id=s01 type=hook-card article_ref=01-article.md#一问题现场 target_sec=18 -->

> 很多人以为给 Agent 接上一个向量库就叫有记忆了，但只要跑过真实的长会话就会发现，
> 聊到后半段**检索噪音越来越大，回答反而开始跑偏**。
> 问题往往不在模型能力，而是你把**三种完全不同生命周期的数据**塞进了同一个池子。

```yaml visual
layout: title-hook-diagram
source_asset: 01-article.md#mermaid-1
steps:
  - at: 0s     | action: show_title    | target: "向量库越堆越慢的真正原因"
  - at: 5s     | action: highlight     | target: "单一向量混装池"
  - at: 12s    | action: pulse_warning | target: "Top-K 召回混淆"
code_highlight: null
audio_sfx: subtle-pop-intro
```

---

## Scene 02 · [核心机制] 三层记忆的上下文衰减曲线

<!-- studio:scene id=s02 type=diagram-step article_ref=01-article.md#二三层记忆衰减 target_sec=28 -->

> 真正稳健的做法不是无止境地放大 Top-K，而是把记忆按变化频率拆成三层：
> 第一层**接入层**只管当下几轮，第二层**编排层**按任务异步做摘要，
> 第三层**对账层**才用来沉淀长期不变的事实。三层各司其职，上下文才不会互相挤压。

```yaml visual
layout: split-diagram-metric
source_asset: 01-article.md#mermaid-2
steps:
  - at: 0s     | action: show_node     | target: "对话事件流"
  - at: 8s     | action: split_layers  | target: ["接入层", "编排层", "对账层"]
  - at: 18s    | action: animate_flow  | target: "异步摘要归档 -> 统一上下文组装器"
code_highlight: null
audio_sfx: subtle-whoosh-on-split
```

---

## Scene 03 · [代码走读] 异步压缩与降级边界

<!-- studio:scene id=s03 type=code-walkthrough article_ref=01-article.md#三关键实现与降级边界 target_sec=32 -->

> 在代码落地时，一定要守住**异步压缩、确定性降级**这条底线。
> 就像这段组装逻辑：先把**高置信事实与当前工作窗口**兜住，
> 哪怕异步摘要还没跑完或预算超限，也能安全截断退回，**绝对不阻塞主对话链路**。

```yaml visual
layout: code-focus-callout
source_asset: 01-article.md#code-1
steps:
  - at: 0s     | action: reveal_code   | target: "buildSafeContext"
  - at: 10s    | action: focus_lines   | target: "L8-L11"
  - at: 20s    | action: callout_badge | target: "预算超限时安全回退，不阻塞主链路"
code_highlight: "L8-L14"
audio_sfx: soft-keystroke
```
