---
title: 【示例长文】三层订单链路的工程取舍
slug: YYYY-MM-sample-topic
article_type: deep-dive         # deep-dive | comparison | tutorial | retrospect
status: draft                   # draft | review | ready | published
based_on:  # 示例占位路径，复制到私有 KB 后按实际文件替换
  - ./00-brief.md
  - ../../wiki/example-domain/01-sample-topic.md
  - ../../self/projects/sample-project-walkthrough.md
---
# 【示例长文】三层订单链路的工程取舍

> 说明：本文件既是技术长文母稿，也是 `02-video-script.md` 的上游**视觉资产池**。
> 正文中的每一个 ```` ```mermaid ```` 图与代码块都会按出现顺序（或显式资产标记）映射为 `01-article.md#mermaid-1`、`01-article.md#code-1` 等引用锚点。

---

## 一、问题现场

很多人给 Agent 接上向量数据库后，前几轮对话表现很好，但**进入长会话后检索噪音迅速放大，响应延迟明显攀升**。

核心原因在于：**把瞬时上下文、会话片段与长期事实塞进了同一份向量索引**，导致高权重的历史碎片反复挤占当前推理窗口。

<!-- studio:asset id=mermaid-1 title="单池混装导致的检索污染链路" -->

```mermaid
flowchart LR
  U[用户输入] --> M[单一向量混装池]
  H[历史寒暄与过程日志] --> M
  F[长期稳定事实] --> M
  M --> R[Top-K 召回混淆]
  R --> D[上下文膨胀与回答跑偏]
```

---

## 二、三层记忆衰减

要解决检索退化，关键不是换更大的 Embedding 模型，而是**按写入频率与衰减周期做三层隔离**：

1. **接入层（Ingress）**：只保留当前轮次与最近数轮的滑动窗口，随会话结束释放。
2. **编排层（Episodic Memory）**：按任务边界做摘要压缩，只存关键决策与结果指针。
3. **对账层（Reconciliation）**：经过确认的长期事实与偏好，低频写入、高置信读取。

<!-- studio:asset id=mermaid-2 title="三层记忆分流与衰减控制" -->

```mermaid
flowchart TD
  In[对话事件流] --> W[接入层: 滑动窗口]
  In --> E[编排层: 异步摘要归档]
  E -->|跨会话沉淀| S[对账层: 结构化事实库]
  W --> C[统一上下文组装器]
  E --> C
  S --> C
```

---

## 三、关键实现与降级边界

工程落地时有一个铁律：**摘要压缩必须异步执行，且在超时或失败时降级回确定性截断**，绝不能阻塞主对话链路。

<!-- studio:asset id=code-1 title="带降级保护的记忆组装示例" -->

```typescript
export interface MemorySlice {
  working: string[];
  episodicSummary: string;
  semanticFacts: string[];
}

export function buildSafeContext(slice: MemorySlice, maxChars: number): string {
  // 优先保障当前接入层与高置信语义事实，情节摘要超限则截断降级
  const core = [...slice.semanticFacts, ...slice.working].join('\n');
  if (core.length >= maxChars) {
    return core.slice(core.length - maxChars);
  }
  const remaining = maxChars - core.length - 1;
  const episodic = slice.episodicSummary.slice(0, Math.max(0, remaining));
  return [episodic, core].filter(Boolean).join('\n');
}
```

### 选型对比与适用边界

| 维度 | 单一向量混装方案 | 三层隔离 + 异步压缩（推荐） |
|---|---|---|
| **短期实现成本** | 低，一个集合即可上线 | 中，需区分写入链路与压缩任务 |
| **长会话稳定性** | **噪声随轮次线性累积** | 窗口长度可控，关键事实不丢失 |
| **故障降级方式** | 只能粗暴缩减 Top-K | 摘要超时可安全回退到滑动窗口 |

> **适用边界**：如果业务本身是 3 轮以内的单次问答工具，直接用滑动窗口即可，不必强行引入三层记忆管道。
