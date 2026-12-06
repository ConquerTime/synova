---
title: 10 专题标题（如 Agent 安全与沙箱隔离）
domain: ai-agent
status: evergreen
tags:
  - baguwen
  - agent
  - security
---
# 10 专题标题（如 Agent 安全与沙箱隔离）

> 放入 `wiki/ai-agent/10-xxx.md`（必须以两位数字开头），会自动出现在「知识点与链路闪卡 -> AI Agent 八股」并支持阅读完整章节原文。

## 一、核心概念（What & Why）

### 1.1 概念解释（通俗类比 + 核心定义）

用一句话下定义，再用一个工程类比说明它为什么存在。

| 维度 | 方案 A | 方案 B |
|---|---|---|
| 隔离粒度 | 进程/容器级 | 进程内受限目录 |
| 典型代价 | 冷启动开销 | 依赖宿主权限护栏 |

### 1.2 原理详解（技术细节）

```text
用户输入 → 参数与路径校验 → 沙箱执行 → 输出脱敏与审计日志
```

### 1.3 面试问题（Q）与标准答案（A）

**Q1：为什么不能直接把 Bash 或代码执行工具暴露给大模型？**

A：
- **越权风险**：模型可能受间接 Prompt 注入诱导读取环境变量、密钥或宿主机敏感目录；
- **副作用不可逆**：误删文件、无限循环或消耗外部配额无法靠数据库事务回滚；
- **工程对策**：必须结合最小权限沙箱、命令白名单、路径穿越校验与高危操作二次确认（HITL）。

**Q2：如果必须允许 Agent 安装依赖并跑测试，沙箱边界怎么划？**

A：按网络隔离（出站白名单/禁内网探测）、文件系统隔离（只读挂载系统目录 + 独立工作区）、资源配额（CPU/内存/超时硬终止）和凭据隔离（不在子进程继承全量 `process.env`）四层设计。

### 1.4 可能的追问及应对

**追问：做了工具参数 JSON Schema 校验是不是就安全了？**

应对：Schema 只能防格式错误，防不住语义越权或路径穿越（如 `../../etc/passwd`）；仍需服务端做真实路径 `realpath` 归属校验与业务权限鉴权。

### 1.5 代码示例：受限路径校验（Python / TS）

```ts
import path from 'node:path';

export function resolveSafeWorkspacePath(root: string, target: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(resolvedRoot, target);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return resolvedTarget;
}
```
