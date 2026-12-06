import { makeTempKb } from './kb-fixtures';

/**
 * A small, self-contained interview corpus. It exercises every parser path
 * (projects, scripts, question bank, baguwen, fullstack, 面经, Hello-Agents)
 * without depending on the author's real KB.
 */
export function createInterviewFixture(): string {
  const files: Record<string, string> = {};

  files['self/projects/index.md'] = `# 项目索引

## 〇 项目总览

> 我做过三个项目：Orion 订单编排、Nova CLI 工具链和 Atlas 日志分析，这条主线从交易链路走到开发工具与可观测性，强调可回滚、可校验、可降级的工程闭环。

## 当前简历口径

| 项目 | 职责动作 | 量化结果 |
|---|---|---|
| Orion 订单编排 | 核心研发 | 三个订单环节 |
| Nova CLI 工具链 | 独立主导 | 180ms 命令响应 |
| Atlas 日志分析 | 核心前端研发 | 十余秒降到 4 秒 |

## 60 秒

### Orion 订单编排

> Orion 订单编排的核心研发经历，负责下单、库存预占与支付回调等交易能力，把订单链路做成可回滚、可校验、可降级的工程系统。

### Nova CLI 工具链

> 独立主导 Nova CLI 工具链的插件体系、配置加载与发布回滚，把零散脚本拆成可组合、可观测、可恢复的命令行工作流。

### Atlas 日志分析

> Atlas 日志分析的前端负责人，主要做采集接入、字段解析和多维看板，把散乱日志收敛成可查询、可回填、可告警的分析界面。

## 数字口径分层

- Orion 订单编排：简历数字仅使用已核实口径
- Nova CLI 工具链：简历数字仅使用已核实口径
- Atlas 日志分析：简历数字仅使用已核实口径

## 跨项目高频追问

| 项目 | 追问 | 位置 |
|---|---|---|
| Orion 订单编排 | 超卖怎么处理？ | orion-inventory-sync |
| Orion 订单编排 | 价格规则怎么一致？ | orion-price-rules |
| Nova CLI 工具链 | 配置怎么合并？ | nova-project-walkthrough |
| Nova CLI 工具链 | 发布怎么回滚？ | nova-project-walkthrough |
| Atlas 日志分析 | 字段解析失败怎么办？ | atlas-platform-walkthrough |
| Atlas 日志分析 | 看板怎么降级？ | atlas-platform-walkthrough |
`;

  files['self/projects/orion-project-walkthrough.md'] = `# Orion 订单编排

## 两分钟主线稿

> 我负责 Orion 订单编排的下单、库存预占与支付回调等交易能力，把订单链路拆成可回滚、可校验、可降级的工程模块，并用失败样例驱动对账闭环。

**节奏提示**：先讲问题，再讲机制。

## 钩子

| 钩子 | 引到 | 核心回答 |
|---|---|---|
| 先占用后确认 | 库存 | 下单先预占，支付后确认 |
| 重复回调幂等 | 支付 | 用订单键去重 |
| 超时释放库存 | 回滚 | 定时任务补偿释放 |

## 分模块展开

### 模块一

订单状态机的边界与取舍。

### 模块二

库存预占与释放的边界与取舍。

## 追问预案

| 追问 | 回答 |
|---|---|
| 为什么先预占？ | 避免支付成功但库存不足。 |

## 诚实边界

- **缺口一**：没有全量线上订单。只用已核实样本。
- **缺口二**：灰度商家有限。继续扩大。
- **缺口三**：对账覆盖不足。继续补齐。

## 速查卡

- **数字**：三个订单环节
- **六个取舍**：先占用后确认
- **一条主线**：下单到对账
- **一句收尾**：把交易异常做成可回滚的工程闭环
`;

  files['self/projects/nova-project-walkthrough.md'] = `# Nova CLI 工具链

## 面试口述角度

### 两分钟主线稿

> 我独立主导 Nova CLI 工具链的插件体系、配置加载与发布回滚，把零散脚本拆成可组合、可观测、可恢复的命令行工作流，并用统一退出码贯穿失败恢复。回退十余秒降至五秒内，默认 8 秒快照与 0.65/0.35 权重。

**节奏提示**：先讲主链路。

### 必埋的钩子

| 钩子 | 引到 | 核心回答 |
|---|---|---|
| 命令可组合 | 主链路 | 子命令通过管道串联 |
| 失败可回滚 | 发布 | 保留上一版快照 |
| 输出可机器读 | 集成 | 稳定 JSON 输出 |

### 追问预案

| 追问 | 回答 |
|---|---|
| 怎么回滚？ | 用版本快照和退出码。 |

### 诚实边界

- **缺口一**：没有全量用户数据。只用已核实样本。
- **缺口二**：插件覆盖有限。继续补齐。
- **缺口三**：部分平台未压测。补充压测。

### 一句话收尾

> 把零散脚本做成可组合、可恢复的命令行工作流。

## 配置与插件

### 配置模块一

配置合并与覆盖的取舍。

### 配置模块二

插件注册与版本兼容的边界。

## 发布与回滚

### 预览模块一

版本快照与回滚的机制。

## 速查卡

- **六个数字**：180ms 命令响应
- **三个取舍**：命令可组合
- **一条主线**：配置到发布
- **一句收尾**：可恢复的命令行工作流
`;

  files['self/projects/atlas-platform-walkthrough.md'] = `# Atlas 日志分析

## 面试口述角度

### 两分钟主线稿

> 我负责 Atlas 日志分析的前端研发，覆盖采集接入、字段解析和多维看板，把散乱日志收敛成可查询、可回填、可告警的分析界面。启动耗时从十余秒降到 4 秒，查询响应百毫秒级，并覆盖 36 种语句形态。

**节奏提示**：先讲边界。

### 1 分钟版

> Atlas 的重点不是一次做完，而是让每条异常日志都有去处：先保证可查，再逐步补齐告警与回填。

### 必埋的钩子

| 钩子 | 引到 | 核心回答 |
|---|---|---|
| 先采样再聚合 | 采集 | 高流量先采样 |
| 字段可回填 | 解析 | 缺失字段后补 |
| 异常留原文 | 告警 | 保留原始日志 |

### 追问预案

| 追问 | 回答 |
|---|---|
| 怎么降级？ | 关闭聚合保留原始查询。 |

### 诚实边界

- **缺口一**：没有全量日志数据。只用已核实样本。
- **缺口二**：部分端未覆盖。继续补齐。
- **缺口三**：告警准确率有限。继续观测。

### 一句话收尾

> 让每条异常日志都有去处。

## 分模块深挖弹药

### 深挖一

解析管线的隔离机制。

## 速查卡

| 面试官问 | 一句话答 |
|---|---|
| 解析失败怎么办 | 保留原文并回填 |

> 让每条异常日志都有去处。
`;

  files['self/projects/orion-inventory-sync.md'] = `# 库存同步

## 1. 场景

下单后库存如何预占与释放。

## 2. 机制

用预占记录和超时补偿保证一致。

# 追问设计

**A1. 为什么先预占库存**

因为支付成功后再扣库存会出现超卖。
`;

  files['self/projects/orion-live-dashboard.md'] = `# 实时看板

## 90 秒主线

> 实时看板用增量聚合和容器化布局支撑高吞吐展示，并通过共享查询层把采集与渲染分层，保证分析界面的低延迟与可恢复。

## 四个展开点

**① 增量聚合刷新**

用增量聚合维护看板刷新。

**② 采集与渲染分层**

采集和渲染解耦。
`;

  files['self/projects/orion-price-rules.md'] = `# 价格规则

## 1. 场景

多商家价格规则如何合并。

## 2. 机制

按优先级合并规则并保留命中来源。

**Q1：如何保证价格规则一致**

先合并规则，再回放历史订单校验。
`;

  files['spaces/study-plans/lumen-demo-notes.md'] = `# Lumen

## 演示节奏拆解

这是虚构的代码修复助手练习稿，仅用来覆盖独立脚本解析。
`;

  files['wiki/ai-agent/01-fixture.md'] = `---
title: Fixture 八股
domain: ai-agent
status: evergreen
---
# Fixture 八股

## 主题一

**Q1：什么是 Agent 闭环？**

Agent 闭环是感知、决策、执行、反馈的循环。
`;

  files['wiki/frontend-fullstack/01-fixture.md'] = `---
title: Fixture 前端
domain: frontend-fullstack
status: evergreen
---
# Fixture 前端

## 本周地图

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

## 练习

### 题1

问题一。

### 参考答案

1. 答案一。

## 模拟面试

追问一。
`;

  files['spaces/interview-sprints/question-bank.md'] = `# 题库

## Q-EX1 · Nova

| ID | 主题 | 问题 | 来源 | 状态 | 证据／薄弱点 | 最近测评 | 下次复测 |
|---|---|---|---|---|---|---|---|
| Q-EX1 | 命令链路 | CLI 命令怎么组合？ | 面经 | 🟡 | 证据 | 2026-11-01 | 2026-11-10 |

上次反馈：7分钟内讲清命令链路。

## Q-DM1 · 前端

| ID | 主题 | 问题 | 来源 | 状态 | 证据／薄弱点 | 最近测评 | 下次复测 |
|---|---|---|---|---|---|---|---|
| Q-DM1 | 前端 | 日志看板怎么降级？ | 面经 | 🔴 | 证据 | 2026-11-01 | 2026-11-10 |
`;

  files['sources/interviews-ext/sample-frontend-questions.md'] = `# 示例面经

## 题库（按考点）

### 浏览器

1. 浏览器怎么渲染？示例公司 A 常问，答案要点。
`;

  files['sources/interviews-ext/sample-excluded-bank.md'] = `# 算法题库

## 题库（按考点）

### 数组

1. 两数之和怎么解？答案要点。
`;

  files['sources/courses-books/sample-mock-questions.md'] = `# Sample Mock

## D1 基础（第 1 章）

| ID | 章节 | 主问题 | 可选追问 | 状态 |
|---|---|---|---|---|
| HA-EX1 | 1 | Agent 是什么？ | 追问 | ✅ |
`;

  return makeTempKb('sb-interview-fixture-', files);
}
import type { InterviewProfile } from '../../src/lib/interview/profile';

export function createInterviewFixtureProfile(): InterviewProfile {
  return {
    version: 1,
    projects: [
      {
        slug: 'orion',
        title: 'Orion 订单编排',
        strategy: 'standard',
        mainFile: 'self/projects/orion-project-walkthrough.md',
        overviewFile: 'self/projects/index.md',
        aliases: ['Orion'],
        sections: {
          pitch60: '60 秒',
          pitch2min: '两分钟主线稿',
          hooks: '钩子',
          followups: '追问预案',
          boundaries: '诚实边界',
          modules: '分模块展开',
          cheatSheet: '速查卡',
          resume: '当前简历口径',
          crossFaq: '跨项目高频追问',
          dWarnings: '数字口径分层',
        },
        deepDives: [
          {
            id: 'orion-inventory-deep',
            projectSlug: 'orion',
            file: 'self/projects/orion-inventory-sync.md',
            kind: 'timed-h2',
            headingPattern: '^\\d+\\.',
            qaPattern:
              '\\*\\*(A\\d+[^*]*)\\*\\*\\s*\\n+([\\s\\S]*?)(?=\\n\\*\\*|$)',
            title: '专题：库存同步',
            targetSeconds: 270,
          },
          {
            id: 'orion-dashboard-90s',
            projectSlug: 'orion',
            file: 'self/projects/orion-live-dashboard.md',
            kind: 'single-quote',
            section: '90 秒主线',
            cardsSection: '四个展开点',
            cardsPattern:
              '\\*\\*([①②③④]\\s*[^*]+)\\*\\*\\s*\\n+([\\s\\S]*?)(?=\\n\\*\\*|$)',
            title: '专题：实时看板',
            targetSeconds: 90,
          },
          {
            id: 'orion-price-deep',
            projectSlug: 'orion',
            file: 'self/projects/orion-price-rules.md',
            kind: 'h2-qa',
            headingPattern: '^\\d+\\.',
            qaPattern:
              '\\*\\*(Q\\d+[：:][^*]+)\\*\\*\\s*\\n+([\\s\\S]*?)(?=\\n\\*\\*Q\\d+|\\n## |\\n---|$)',
            title: '专题：价格规则',
            targetSeconds: 240,
          },
        ],
      },
      {
        slug: 'nova',
        title: 'Nova CLI 工具链',
        strategy: 'oral',
        mainFile: 'self/projects/nova-project-walkthrough.md',
        overviewFile: 'self/projects/index.md',
        aliases: ['Nova'],
        questionPrefixes: ['Q-EX'],
        sections: {
          pitch60: '60 秒',
          oral: '面试口述角度',
          pitch2min: '两分钟主线稿',
          hooks: '必埋的钩子',
          followups: '追问预案',
          boundaries: '诚实边界',
          closing: '一句话收尾',
          memory: '配置与插件',
          preview: '发布与回滚',
          cheatSheet: '速查卡',
          resume: '当前简历口径',
          crossFaq: '跨项目高频追问',
          dWarnings: '数字口径分层',
        },
      },
      {
        slug: 'atlas',
        title: 'Atlas 日志分析',
        strategy: 'atlas',
        mainFile: 'self/projects/atlas-platform-walkthrough.md',
        overviewFile: 'self/projects/index.md',
        aliases: ['Atlas'],
        sections: {
          pitch60: '60 秒',
          oral: '面试口述角度',
          pitch2min: '两分钟主线稿',
          oneMin: '1 分钟版',
          hooks: '必埋的钩子',
          followups: '追问预案',
          boundaries: '诚实边界',
          closing: '一句话收尾',
          deep: '分模块深挖弹药',
          cheatSheet: '速查卡',
          resume: '当前简历口径',
          crossFaq: '跨项目高频追问',
          dWarnings: '数字口径分层',
        },
      },
    ],
    standaloneScripts: [
      {
        id: 'example-intro-20s',
        projectSlug: 'intro',
        title: '示例：三段式开场',
        targetSeconds: 20,
        file: 'self/projects/index.md',
        section: '项目总览',
        variant: '60s',
      },
      {
        id: 'lumen-demo',
        projectSlug: 'lumen',
        title: '作品演示练习稿',
        targetSeconds: 120,
        file: 'spaces/study-plans/lumen-demo-notes.md',
        section: '演示节奏拆解',
        variant: 'deep-dive',
      },
    ],
    knowledge: {
      defaultInterviewFile: 'sources/interviews-ext/sample-frontend-questions.md',
      excludeFiles: ['sample-excluded-bank.md'],
      companyTags: ['示例公司 A'],
      helloAgentsMockFile: 'sources/courses-books/sample-mock-questions.md',
      questionBankFile: 'spaces/interview-sprints/question-bank.md',
    },
    provenance: [
      {
        id: 'fx-atlas-d-4s',
        projectSlug: 'atlas',
        pattern: '4 秒',
        tier: 'D',
        label: 'D·旧版',
        rule: '旧口径示例',
      },
      {
        id: 'fx-atlas-a-ms',
        projectSlug: 'atlas',
        pattern: '百毫秒级',
        tier: 'A',
        label: 'A·简历口径',
        rule: '运行响应口径示例',
      },
      {
        id: 'fx-atlas-a-ast',
        projectSlug: 'atlas',
        pattern: '36 种语句形态',
        tier: 'A',
        label: 'A·简历口径',
        rule: '节点适配器口径示例',
      },
      {
        id: 'fx-nova-c-180',
        projectSlug: 'nova',
        pattern: '180ms',
        tier: 'C',
        label: 'C·设计口径',
        rule: '设计口径示例',
      },
      {
        id: 'fx-nova-a-revert',
        projectSlug: 'nova',
        pattern: '十余秒降至五秒内',
        tier: 'A',
        label: 'A·简历口径',
        rule: '回退优化口径示例',
      },
      {
        id: 'fx-nova-b-8s',
        projectSlug: 'nova',
        pattern: '8 秒',
        tier: 'B',
        label: 'B·代码可核实',
        rule: '快照间隔示例',
      },
      {
        id: 'fx-nova-b-weights',
        projectSlug: 'nova',
        pattern: '0.65/0.35',
        tier: 'B',
        label: 'B·代码可核实',
        rule: '检索权重示例',
      },
    ],
  };
}
