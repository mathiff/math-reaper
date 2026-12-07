import { ConceptItem } from '../types';

export type QuizQuestionKind = 'mcq' | 'reverse-mcq' | 'cloze' | 'tf';

export type AdaptiveTimeTier = 'fast' | 'read' | 'calc';

export interface QuestionTimeEstimate {
  /** 本題限時秒數（15–45 秒，5 秒為級距） */
  seconds: number;
  /** 本題限時毫秒數 */
  durationMs: number;
  /** 題目難度／耗時分級 */
  tier: AdaptiveTimeTier;
  /** 簡短顯示標籤（如：觀念快答／公式判讀／計算加時） */
  label: string;
}

export const MIN_ADAPTIVE_SECONDS = 15;
export const MAX_ADAPTIVE_SECONDS = 45;

/** 明確指向需要動筆或心算求解的中文關鍵詞（已排除「計算機」等純器材敘述） */
const STRONG_CALC_REGEX =
  /(計算(?!機)|求(?!證).*值|之值為何|值為何|值為|等於多少|結果為何|解為何|面積為|體積為|距離為|斜率為|餘數為|極限為|導數為|積分為|機率為|期望值為|變異數為|標準差為|內積為|外積為|行列式|方程式為何|坐標為何|中垂線|最大.{0,3}值|最小.{0,3}值|共有幾|有幾種|第\s*\d+\s*項|前\s*\d+\s*項|化簡|展開|解不等式|求解|通分為|因式分解為)/;

/** 含給定條件並要求推導結果的句型 */
const GIVEN_CONDITION_REGEX = /(已知|若|設|給定).{2,}(求|則|的值|為何|等於)/;

/** 需要較多視覺解讀或運算步驟的 LaTeX 語法 */
const HEAVY_MATH_REGEX =
  /(\\frac|\\dfrac|\\sqrt|\\sum|\\int|\\lim|\\log|\\ln|\\sin|\\cos|\\tan|\\binom|\\begin\{|\\vec|\\overrightarrow|\\overline|\\left\|)/g;

/**
 * 依據題型、計算關鍵詞、數學式複雜度與閱讀字數，動態計算單題限時（15–45 秒）：
 * - 觀念快答（是非／短填空／直接定義）：15–20 秒
 * - 公式判讀（長敘述／多公式比較）：25–30 秒
 * - 計算推演（數值代入／化簡求解／機率微積分向量運算）：30–45 秒
 */
export function estimateQuestionTimeLimit(params: {
  kind: QuizQuestionKind;
  prompt: string;
  options: string[];
  formulaHint?: string;
  concept?: ConceptItem;
}): QuestionTimeEstimate {
  const { kind, prompt, options, formulaHint } = params;

  // 1. 依題型設定基礎秒數
  let sec =
    kind === 'tf' ? 15 : kind === 'cloze' ? 16 : kind === 'reverse-mcq' ? 18 : 18;

  // 移除「計算機」避免誤判器材操作觀念題為計算題
  const promptCleaned = prompt.replace(/計算機/g, '工具');
  const fullText = `${promptCleaned} ${options.join(' ')} ${formulaHint ?? ''}`;

  const mathBlocks = fullText.match(/\$[^$]+\$/g) ?? [];
  const plainLen = fullText.replace(/\$[^$]+\$/g, 'XX').length;
  const heavyMatches = fullText.match(HEAVY_MATH_REGEX) ?? [];
  const promptNumbers = promptCleaned.match(/\d+/g) ?? [];
  const optionsText = options.join(' ');
  const optionsHeavy = optionsText.match(HEAVY_MATH_REGEX) ?? [];

  let isCalc = false;

  // 2. 偵測計算推演需求
  if (STRONG_CALC_REGEX.test(promptCleaned)) {
    isCalc = true;
    sec += 12;
    if (promptNumbers.length >= 3 || heavyMatches.length >= 2) {
      sec += 5;
    }
    if (promptNumbers.length >= 5 || heavyMatches.length >= 4) {
      sec += 5;
    }
  } else if (GIVEN_CONDITION_REGEX.test(promptCleaned)) {
    if (promptNumbers.length >= 2 || heavyMatches.length >= 2) {
      isCalc = true;
      sec += 10;
      if (promptNumbers.length >= 4 || heavyMatches.length >= 4) {
        sec += 5;
      }
    } else if (mathBlocks.length >= 2) {
      sec += 5;
    }
  }

  // 3. 閱讀長度與選項公式密度加時
  if (plainLen > 140) {
    sec += 7;
  } else if (plainLen > 90) {
    sec += 4;
  } else if (plainLen > 60) {
    sec += 2;
  }

  if (optionsHeavy.length >= 4 || heavyMatches.length >= 5) {
    sec += 5;
  } else if (optionsHeavy.length >= 2 || heavyMatches.length >= 2) {
    sec += 3;
  }

  // 4. 以 5 秒為級距四捨五入，限制於 [15, 45] 秒
  const rounded = Math.max(
    MIN_ADAPTIVE_SECONDS,
    Math.min(MAX_ADAPTIVE_SECONDS, Math.round(sec / 5) * 5)
  );

  let tier: AdaptiveTimeTier;
  let label: string;
  if (isCalc || rounded >= 30) {
    tier = 'calc';
    label = '計算加時';
  } else if (rounded >= 25) {
    tier = 'read';
    label = '公式判讀';
  } else {
    tier = 'fast';
    label = '觀念快答';
  }

  return {
    seconds: rounded,
    durationMs: rounded * 1000,
    tier,
    label
  };
}
