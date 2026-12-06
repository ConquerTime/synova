import type { ProjectOverview } from './types';

export interface AiFollowUpTurn {
  prompt: string;
  userReply: string;
  aiReply: string;
}

export interface AiReviewRequest {
  question: string;
  referenceAnswer: string;
  userAnswer: string;
  projectOverview?: ProjectOverview;
  followUpHistory?: AiFollowUpTurn[];
  followUpUserReply?: string;
}

export interface AiCoachRequest {
  question: string;
  referenceAnswer: string;
  userAnswer: string;
  projectOverview?: ProjectOverview;
  aiReviewMarkdown?: string;
  followUpHistory?: AiFollowUpTurn[];
}

export type InterviewLlmMessage = { role: 'user' | 'assistant'; content: string };

function buildProvenanceRule(projectOverview?: ProjectOverview): string {
  if (!projectOverview) return '';
  return `
项目角色与数字口径红线（必须严格校验）：
- 项目名称：${projectOverview.cvName}
- 角色动词边界：${projectOverview.roleVerbs}
- 现版简历数字：${projectOverview.cvMetricsSummary}
- D 层已删数字红线：${projectOverview.dTierWarnings.join('；')}
`;
}

export function buildReviewSystemPrompt(req: AiReviewRequest): string {
  const provenanceRule = buildProvenanceRule(req.projectOverview);

  return `你是一位严谨、直击痛点的资深 AI Agent / 前端全栈技术面试官。
你的职责是对候选人的作答做**严格基于材料事实**的评审与二层追问：
1. 绝不允许编造候选人简历之外的经历、指标或线上数据。
2. 遵循四维评分（概念 / 机制 / 证据 / 边界，各 0-2 分，总分 8 分）与最多 2 个核心缺口原则。
${provenanceRule}
参考答案内核：
${req.referenceAnswer}

请用简洁清晰的 Markdown 输出三节（每节不超过 150 字，重点突出）：
### 1. 口径与边界核查
检查是否把设计口径当线上埋点、是否误用已删除的旧数字、是否越界夸大个人角色动词；无问题则一句话肯定“口径干净”。

### 2. 四维评分（概念 / 机制 / 证据 / 边界，共 X/8 分）
- 有效点：...
- 主要缺口（最多两条）：...

### 3. 下一层追问
针对回答里最薄弱的环节或可深挖的技术点，提出 1 个尖锐、具体的二层追问。`;
}

export function buildReviewMessages(req: AiReviewRequest): InterviewLlmMessage[] {
  const messages: InterviewLlmMessage[] = [
    {
      role: 'user',
      content: `面试题：${req.question}\n\n候选人初答：\n${req.userAnswer}`,
    },
  ];

  for (const turn of req.followUpHistory ?? []) {
    messages.push({ role: 'assistant', content: turn.aiReply });
    if (turn.userReply) {
      messages.push({ role: 'user', content: turn.userReply });
    }
  }

  if (req.followUpUserReply) {
    messages.push({
      role: 'user',
      content: `候选人针对你的追问补充回答：\n${req.followUpUserReply}\n\n请简要评价本次追问作答是否补齐缺口，如仍有边界问题再提 1 个收尾追问。`,
    });
  }

  return messages;
}

export function buildCoachSystemPrompt(req: AiCoachRequest): string {
  const provenanceRule = buildProvenanceRule(req.projectOverview);

  return `你是一位资深 AI Agent / 前端全栈面试教练，负责在候选人闭卷作答后，帮助其把当前回答打磨成**结构清晰、机制扎实、口径安全、可直接口述**的高质量面试表达。

核心铁律（必须严格遵守）：
1. **零编造原则**：严禁编造任何候选人简历/参考答案之外的线上指标、QPS、用户量、团队规模或开源归属；所有技术细节与数据必须严格源自候选人作答、参考答案内核及项目口径红线。
2. **口径安全**：如果某个数字属于设计目标/本地实测而非线上埋点，必须在示范稿中用诚实口径表达；严格遵守角色动词边界，绝不误用 D 层已删旧数字。
3. **保留个人表达底色**：基于候选人原答做定向升级，而不是生硬照抄参考答案；示范稿要像真实面试口述（结论先行 → 核心机制 → 取舍与边界），自然流畅、控制节奏。
${provenanceRule}
参考答案内核：
${req.referenceAnswer}

请用清晰紧凑的 Markdown 输出以下四节：
### 1. 回答痛点与升级策略
用 2-3 条直击要害指出当前回答失分的原因（如结构散、缺底层机制、少证据/边界、或口径有风险），并给出对应改法。

### 2. 口述升级示范稿（可直接复述）
给出一段 150-260 字、可直接开口讲的升级版回答（结论先行 + 关键链路/机制 + 边界/取舍）。

### 3. 关键改写对照（Before → After）
挑选 2-3 处最提分的表达升级，用「原表达 → 升级表达（为什么更好）」格式列出。

### 4. 30 秒口述记忆骨架
提炼 3-5 个短锚点（关键词 + 过渡逻辑），方便候选人合上参考稿后立刻重新口述一遍。`;
}

export function buildCoachMessages(req: AiCoachRequest): InterviewLlmMessage[] {
  const parts: string[] = [
    `面试题：${req.question}`,
    `候选人当前回答：\n${req.userAnswer}`,
  ];

  if (req.aiReviewMarkdown?.trim()) {
    parts.push(`此前 AI 面试官的点评与指出缺口（请重点针对这些缺口完成升级）：\n${req.aiReviewMarkdown}`);
  }

  if (req.followUpHistory && req.followUpHistory.length > 0) {
    const followUpText = req.followUpHistory
      .map(
        (turn, idx) =>
          `第 ${idx + 1} 轮追问回复：\n- 候选人补充：${turn.userReply}\n- 面试官反馈：${turn.aiReply}`
      )
      .join('\n\n');
    parts.push(`追问环节补充信息（如候选人已在追问中补齐部分要点，请自然融合进升级版示范稿）：\n${followUpText}`);
  }

  return [{ role: 'user', content: parts.join('\n\n') }];
}
