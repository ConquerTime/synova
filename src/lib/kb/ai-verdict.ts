import { z } from 'zod';
import type { MatchedWeakSpot } from './weak-spots';

/**
 * Relay 安全的末尾判定协议：
 *
 *   <!--SYNOVA_VERDICT:{"verdict":"pass","weakSpotKey":"h2:x","reason":"...","missingPoints":[]}-->
 *
 * 不依赖第三方 OpenAI-compatible 中转可能拒绝的 response_format / tool_choice；
 * 解析器负责在流式过程中剥离完整标记与未闭合的标记前缀，UI 永不闪烁原始协议。
 */
export const SYNOVA_VERDICT_MARKER = '<!--SYNOVA_VERDICT';

const COMPLETE_VERDICT_RE = /<!--SYNOVA_VERDICT:([\s\S]*?)-->/g;

export const SynovaVerdictSchema = z.object({
  verdict: z.enum(['pass', 'partial', 'fail']),
  weakSpotKey: z.string().min(1),
  reason: z.string(),
  missingPoints: z.array(z.string()),
});

export type SynovaVerdict = z.infer<typeof SynovaVerdictSchema>;

export interface ParsedAssistantMessage {
  /** 已移除协议标记、可直接展示给用户的正文。 */
  text: string;
  /** 缺失/格式异常时为 null，不中断流式渲染。 */
  verdict: SynovaVerdict | null;
}

function parseVerdictPayload(payload: string): SynovaVerdict | null {
  let json: unknown;
  try {
    json = JSON.parse(payload.trim());
  } catch {
    return null;
  }
  const parsed = SynovaVerdictSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

function stripPartialMarkerTail(text: string): string {
  const max = Math.min(text.length, SYNOVA_VERDICT_MARKER.length);
  // 从完整标记往下找到最短可信前缀（至少 `<!--`），避免误伤正文里的普通 `<`。
  for (let length = max; length >= 4; length -= 1) {
    if (
      text.endsWith(
        SYNOVA_VERDICT_MARKER.slice(0, length)
      )
    ) {
      return text.slice(0, text.length - length);
    }
  }
  return text;
}

/**
 * 解析助手消息：移除完整/未闭合的 verdict 标记，返回可见正文与最后一条合法判定。
 */
export function parseAssistantMessage(raw: string): ParsedAssistantMessage {
  let verdict: SynovaVerdict | null = null;

  let text = raw.replace(COMPLETE_VERDICT_RE, (_match, payload: string) => {
    const parsed = parseVerdictPayload(payload);
    if (parsed) verdict = parsed;
    return '';
  });

  // 流式输出中尚未闭合的标记（包括其后的半截 JSON）整体隐藏。
  const unclosedIndex = text.lastIndexOf(SYNOVA_VERDICT_MARKER);
  if (unclosedIndex !== -1) {
    text = text.slice(0, unclosedIndex);
  }

  text = stripPartialMarkerTail(text);

  return {
    text: text.replace(/[ \t]+\n/g, '\n').trimEnd(),
    verdict,
  };
}

export interface VerdictBubbleInput {
  /** parseAssistantMessage 解析出的最后一条合法判定；缺失为 null。 */
  verdict: SynovaVerdict | null;
  /** findMatchedWeakSpot 按判定 key 对账到的活跃弱点；未命中为 null。 */
  match: MatchedWeakSpot | null;
  /** 当前有效聚焦 key 集合。 */
  focusKeys: readonly string[];
  /** 本会话已确认消红的判定 key 集合。 */
  confirmedKeys: ReadonlySet<string>;
  isStreaming: boolean;
}

export interface VerdictBubbleState {
  /** 「确认消红」按钮可用：pass + 命中聚焦弱点 + 未确认过 + 非流式。 */
  canConfirm: boolean;
  /** 展示缺失要点折叠条：非 pass 判定且非流式。 */
  showMissing: boolean;
}

/**
 * 助手气泡的判定呈现规则。聚焦归属同时接受当前结构 key（match.currentKey）
 * 与判定携带的存储 key，容忍改名回退后的漂移。
 */
export function resolveVerdictBubbleState(input: VerdictBubbleInput): VerdictBubbleState {
  const { verdict, match, focusKeys, confirmedKeys, isStreaming } = input;
  const canConfirm =
    verdict !== null &&
    verdict.verdict === 'pass' &&
    match !== null &&
    (focusKeys.includes(match.currentKey) ||
      focusKeys.includes(verdict.weakSpotKey)) &&
    !confirmedKeys.has(verdict.weakSpotKey) &&
    !isStreaming;
  const showMissing =
    verdict !== null && verdict.verdict !== 'pass' && !isStreaming;
  return { canConfirm, showMissing };
}

/** 供提示词与路由复用的协议指令（仅在弱点聚焦模式注入）。 */
export function buildVerdictProtocolInstruction(weakSpotKeys: string[]): string {
  const keys = weakSpotKeys.length > 0 ? weakSpotKeys.join(', ') : '<聚焦卡壳点 key>';
  const primary = weakSpotKeys[0] ?? '<聚焦卡壳点 key>';
  return [
    '【末尾结构化判定协议（必须遵守）】',
    '每轮回复的最后单独输出一行，且整段回复只能出现一次，不能放进代码块：',
    `<!--SYNOVA_VERDICT:{"verdict":"pass","weakSpotKey":"${primary}","reason":"简要依据","missingPoints":[]}-->`,
    `verdict 只能是 pass | partial | fail；weakSpotKey 必须是当前聚焦 key 之一（${keys}）。`,
    '只有当用户已经完整讲通该卡壳点的核心机制与失效边界时才输出 pass；否则输出 partial 或 fail，并在 missingPoints 中列出仍需补充的要点。',
    '不要在正文里解释、复述或提及这行协议标记。',
  ].join('\n');
}