---
title: 第 11 周 · 专题名称（如 端侧推理与 WebGPU / WASM）
domain: frontend-fullstack
status: evergreen
tags:
  - fullstack
  - webgpu
  - wasm
---
# 第 11 周 · 专题名称（如 端侧推理与 WebGPU / WASM）

> 放入 `wiki/frontend-fullstack/11-xxx.md`（必须以两位数字开头）。
> 含 `mermaid` 图的二级章节会自动变成「链路图盲讲」闪卡；`## 练习` 和 `## 模拟面试` 也会自动拆成可抽测题目。

专题目标：用一条完整链路讲清核心机制、设备边界与降级策略。

## 本周地图

```mermaid
flowchart TD
  IN[音频或数据输入] --> BUF[分块缓冲写入]
  BUF --> WORKER[Web Worker / WASM 堆]
  WORKER --> MODEL{端侧 WebGPU 可用?}
  MODEL -->|是| LOCAL[本地推理与合并输出]
  MODEL -->|否| FALLBACK[降级 WASM CPU 或云端接口]
```

---

## 1. 机制与链路：分块、通信与降级

说明为什么不能一次性把整段数据传入 Worker/WASM，以及消息传递、内存释放和失败回落顺序。

```mermaid
sequenceDiagram
  participant UI as 渲染主线程
  participant W as Worker 线程
  participant WASM as WASM 堆内存
  UI->>W: 累计 N 帧后 postMessage 切片
  W->>WASM: 分块写入固定缓冲
  WASM-->>W: 返回结构化结果并释放句柄
  W-->>UI: 节流更新界面状态
```

常见误区：以为放到 Web Worker 就没有主线程卡顿——序列化大对象或高频 `postMessage` 本身就会吃满开销，因此仍需要批量合帧或 Transferable 零拷贝。

---

## 练习

先独立口述或手写，再对照下方参考答案。

### 题 1

端侧加载约 10MB 模型文件时，如何避免拖慢首屏 LCP，并在低端设备上平滑降级？

### 题 2

为什么流式音频或高频传感器数据送入 WASM 时要做「分块 + 合帧」而不是每帧直接调用？

### 参考答案

1. 延后到交互触发或空闲预拉取，配合 IndexedDB / Cache Storage 缓存模型分片；能力探测（WebGPU → WASM SIMD → 纯 JS/云端接口）失败时无缝回落，不阻塞主链路可用性。
2. 单次大拷贝会打高内存峰值，而每帧跨 JS/WASM 边界调用的 marshalling 开销往往大于识别本身；分块定长缓冲 + 批量合帧能在峰值内存与跨边界频率间取得平衡。

---

## 模拟面试

限时 15 分钟，按「定义、机制、取舍、项目」回答：

1. 什么逻辑应该放端侧推理，什么必须留在云端？网络抖动时怎么切换？
2. 结合真实项目（仅引用已核实细节），讲一次你在内存、边界调用或首帧渲染上的工程妥协与改进方向。

强回答里要出现这些句子：端侧负责低延迟与离线隐私兜底，云端负责大模型复杂推理；跨线程/跨 WASM 边界必须控制调用频次与内存峰值；降级路径必须提前验证，不能只留在设计图上。
