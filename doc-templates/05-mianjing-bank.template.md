---
title: 公司与方向 · 面试真题整理（YYYY-MM-DD）
domain: frontend-fullstack
status: digesting
tags:
  - mianjing
  - streaming
  - agent
---
# 公司与方向 · 面试真题整理（YYYY-MM-DD）

> 放入 `sources/interviews-ext/<文件名>.md`（可在 Interview profile 的 `knowledge.excludeFiles` 中配置要跳过的文件）。
> 支持在题干末尾括号里标注公司名（如「示例公司 A」「某大厂 B」），并在 profile 的 `knowledge.companyTags` 中配置同一组标签后，模拟场会自动按公司筛选。

---

## 题库（按考点）

### 流式输出与 Agent 前端

1. 长文本流式渲染中，Markdown 代码块标签只输出了一半（如只有开头的 ```` ```ts ````），界面如何防止频繁闪烁与重排？常见答法是做流式语法容错补全未闭合围栏，并结合 `requestAnimationFrame` 批量刷入状态、把历史消息和当前流式尾部拆开渲染。（YYYY-MM-DD 示例公司 A 一面）
2. 设计一个支持断点续传的 SSE 客户端，当网络断连重连后如何避免消息重复渲染或丢失半包？要讲清 `TextDecoder({ stream: true })` 字节流拼接、事件游标/ID 去重，以及区分「前端重连回放」与「后端执行器继续运行」。（YYYY-MM-DD 示例公司 B 二面）

### Agent 架构与工程实践

3. ReAct 循环遇到工具连续返回相同报错时如何熔断？不能只设 `max_steps`，还要对 `(toolName + normalizedArgs)` 做重复失败签名计数，触发后注入系统提示要求换策略或直接收敛输出。（YYYY-MM-DD 示例公司 C）
4. 多模型网关如何做超时、降级与成本观测？（此处可只写问题不带答案，留给自己闭卷模拟回答）（YYYY-MM-DD 示例公司 D）
