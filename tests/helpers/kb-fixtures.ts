import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Writes a relative-path -> markdown map into a fresh temporary KB root. */
export function makeTempKb(prefix: string, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(root, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf8');
  }
  return root;
}

export function removeTempKb(root: string): void {
  fs.rmSync(root, { recursive: true, force: true });
}

function doc(title: string, domain: string, status: string, body: string): string {
  return `---
title: ${title}
domain: ${domain}
status: ${status}
---
# ${title}

${body}
`;
}

/** A 48-document four-layer KB with a map linking every document. */
export function createIndexFixture(): string {
  const files: Record<string, string> = {};

  for (let i = 1; i <= 10; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`sources/articles/source-${id}.md`] = doc(
      `Source ${id}`,
      'ai-agent',
      'evergreen',
      `外部资料 ${id}。`
    );
  }

  for (let i = 1; i <= 12; i += 1) {
    const id = String(i).padStart(2, '0');
    const isMemory = i === 1;
    files[`wiki/demo/wiki-${id}.md`] = doc(
      isMemory ? '示例系统' : `Wiki ${id}`,
      'ai-agent',
      'evergreen',
      isMemory ? '示例系统是演示的核心。' : `整理知识 ${id}。`
    );
  }

  files['self/projects/orion-inventory-sync.md'] = doc(
    'Orion 库存同步',
    'ai-agent',
    'evergreen',
    '库存预占与释放。'
  );
  files['self/projects/orion-live-dashboard.md'] = doc(
    '实时看板',
    'ai-agent',
    'evergreen',
    '实时看板。'
  );
  files['self/projects/orion-project-walkthrough.md'] = doc(
    'Orion 订单编排复盘',
    'ai-agent',
    'evergreen',
    '订单看板项目复盘。'
  );
  files['self/projects/nova-project-walkthrough.md'] = doc(
    'Nova CLI 工具链复盘',
    'ai-agent',
    'evergreen',
    'Nova CLI 工具链复盘。'
  );
  files['self/projects/atlas-platform-walkthrough.md'] = doc(
    'Atlas 日志分析复盘',
    'ai-agent',
    'evergreen',
    'Atlas 日志分析复盘。'
  );
  for (let i = 1; i <= 5; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`self/journal/journal-${id}.md`] = doc(
      `学习日志 ${id}`,
      'ai-agent',
      'evergreen',
      `学习记录 ${id}。`
    );
  }

  for (let i = 1; i <= 15; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`spaces/study-plans/plan-${id}.md`] = doc(
      `学习计划 ${id}`,
      'ai-agent',
      'digesting',
      `计划 ${id}。`
    );
  }

  const mapLinks = Object.keys(files)
    .map((relPath) => {
      const target = path.posix.relative('wiki/_maps', relPath);
      return `- [${relPath}](${target})`;
    })
    .join('\n');
  files['wiki/_maps/fixture-map.md'] = doc(
    'Fixture 地图',
    'maps',
    'evergreen',
    `## 索引\n\n${mapLinks}`
  );

  return makeTempKb('sb-index-fixture-', files);
}

/** A small four-layer KB that satisfies the studio OpportunityRadar thresholds. */
export function createStudioFixture(): string {
  const files: Record<string, string> = {};

  for (let i = 1; i <= 8; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`wiki/ai-agent/topic-${id}.md`] = doc(
      `AI Agent 专题 ${id}`,
      'ai-agent',
      'evergreen',
      `专题 ${id}。`
    );
  }
  for (let i = 1; i <= 10; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`wiki/frontend-fullstack/topic-${id}.md`] = doc(
      `前端专题 ${id}`,
      'frontend-fullstack',
      'evergreen',
      `专题 ${id}。`
    );
  }
  for (let i = 1; i <= 3; i += 1) {
    const id = String(i).padStart(2, '0');
    files[`wiki/go/topic-${id}.md`] = doc(
      `Go 专题 ${id}`,
      'go',
      'digesting',
      `专题 ${id}。`
    );
  }

  files['self/projects/index.md'] = doc('项目索引', 'ai-agent', 'evergreen', '索引。');
  files['self/projects/orion-inventory-sync.md'] = doc(
    'Orion 库存同步',
    'ai-agent',
    'evergreen',
    '库存预占与释放。'
  );
  files['self/projects/nova-project-walkthrough.md'] = doc(
    'Nova CLI 工具链复盘',
    'ai-agent',
    'evergreen',
    'Nova 复盘。'
  );
  files['self/projects/atlas-platform-walkthrough.md'] = doc(
    'Atlas 日志分析复盘',
    'ai-agent',
    'evergreen',
    'Atlas 复盘。'
  );
  files['self/projects/extra-agent-project.md'] = doc(
    '补充 示例项目',
    'ai-agent',
    'evergreen',
    '补充项目。'
  );
  files['self/projects/frontend-project-a.md'] = doc(
    '前端项目 A',
    'frontend-fullstack',
    'evergreen',
    '前端项目 A。'
  );
  files['self/projects/frontend-project-b.md'] = doc(
    '前端项目 B',
    'frontend-fullstack',
    'evergreen',
    '前端项目 B。'
  );

  return makeTempKb('sb-studio-fixture-', files);
}
