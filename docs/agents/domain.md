# Domain Docs

工程技能在探索本仓库代码库时，应如何消费这里的领域文档。

## 探索前先读这些

- 仓库根目录的 **`GLOSSARY.md`**（若存在）；
- **`docs/adr/`**：阅读与即将改动的区域相关的 ADR。

如果这些文件不存在，**静默继续**。不要提示缺失，也不要主动建议创建。`/domain-modeling` 技能（可通过 `/grill-with-docs` 和 `/improve-codebase-architecture` 触达）会在术语或决策真正确定时按需创建它们。

## 文件结构

本仓库为单上下文（single-context）布局：

```
/
├── GLOSSARY.md          ← 按需创建
├── AGENTS.md            ← App 开发规则
├── package.json
├── src/
├── tests/
├── doc-templates/
├── scripts/
├── kb-template/
└── docs/adr/
    ├── 0002-map-driven-reading-route.md
    └── 0003-open-source-split-and-brand.md
```

## 使用术语表词汇

当你的输出提到某个领域概念时（issue 标题、重构提案、假设、测试名称），使用 `GLOSSARY.md` 中定义的术语。不要漂移到术语表明确避免的同义词。

如果你需要的概念还不在术语表中，这是一个信号：要么你在发明项目不使用的语言（重新考虑），要么存在真实的缺口（记下来交给 `/domain-modeling`）。

## 标记 ADR 冲突

如果你的输出与现有 ADR 矛盾，明确暴露出来，而不是静默覆盖：

> _与 ADR-0007（event-sourced orders）矛盾，但值得重新讨论，因为……_
