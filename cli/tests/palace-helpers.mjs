/**
 * 通用占位宫殿夹具：只使用「示例宫殿」这一虚构领域，
 * 不含私有项目名、绝对路径或个人指标。
 */

export function validPalace(overrides = {}) {
  return {
    version: 1,
    id: 'demo-palace',
    title: '示例宫殿',
    layout: 'stack',
    floors: [
      { badge: '2F', rooms: ['overview'] },
      { badge: '1F', rooms: ['ingest'] },
    ],
    links: [{ from: 'ingest', to: 'overview', label: '写入' }],
    rooms: [
      {
        id: 'overview',
        locusName: '门厅总览台',
        scene: 'scale',
        techTitle: '核心架构',
        story: '示例故事。',
        points: ['**要点**：示例。'],
        quizPrompt: '口述核心架构？',
      },
      {
        id: 'ingest',
        locusName: '装载码头',
        scene: 'gate',
        techTitle: '采集入口',
        story: '示例故事。',
        points: ['**要点**：示例。'],
        quizPrompt: '口述采集入口？',
      },
    ],
    ...overrides,
  };
}

export function palaceFence(value = validPalace(), language = 'palace') {
  return ['```' + language, JSON.stringify(value, null, 2), '```'].join('\n');
}

export function palaceNote(value = validPalace()) {
  return ['---', 'title: 示例宫殿笔记', 'domain: demo', '---', '', '# 示例宫殿笔记', '', palaceFence(value), ''].join(
    '\n'
  );
}