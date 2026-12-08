import { allConcepts, BOOKS_BY_ID } from '../data/books';
import { EXAM_PACKS_BY_ID, ExamPackId, getPackConcepts, isExamPackId } from '../data/examPacks';
import {
  BattleQuestionSpec,
  BattleScopeKind,
  ConceptItem,
  QuizMode,
  ReadyBookId,
  StatQuestionType
} from '../types';
import { formatUnitNumbersCompact } from './shareLink';

export interface BuiltBattleQuestion {
  index: number;
  spec: BattleQuestionSpec;
  concept: ConceptItem;
  kind: BattleQuestionSpec['k'];
  prompt: string;
  formulaHint?: string;
  options: string[];
  correctIndex: number;
  correctAnswer: string;
  explanation: string;
}

/** 預設互動表情（無自由打字，杜絕校園紛爭） */
export const BATTLE_EMOJIS = ['🔥', '⚡', '😱', '👏', '💡', '🚀'] as const;

/** 預設無害快捷短語 */
export const BATTLE_PHRASES = [
  '這題有陷阱！',
  '手速好快！',
  '差一點！',
  '太神啦！',
  '穩住別急！',
  '再戰一局！'
] as const;

const CONCEPTS_BY_ID = new Map<string, ConceptItem>(allConcepts.map((c) => [c.id, c]));

/** 確定性 Mulberry32 偽亂數產生器：確保全班與雙方裝置題目、選項順序 100% 一致 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const rand = mulberry32(seed);
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function resolveBattlePool(params: {
  scopeKind: BattleScopeKind;
  bookId: ReadyBookId;
  units: number[];
  packId?: string;
}): { pool: ConceptItem[]; scopeLabel: string } {
  if (params.scopeKind === 'all') {
    return {
      pool: allConcepts,
      scopeLabel: '全 10 冊大亂鬥'
    };
  }

  if (params.scopeKind === 'pack' && params.packId && isExamPackId(params.packId)) {
    const pack = EXAM_PACKS_BY_ID[params.packId as ExamPackId];
    return {
      pool: getPackConcepts(params.packId as ExamPackId),
      scopeLabel: pack.label
    };
  }

  const book = BOOKS_BY_ID[params.bookId] ?? BOOKS_BY_ID.math2;
  const allUnitNums = book.units.map((u) => u.unitNumber);
  const validUnits = params.units.filter((u) => allUnitNums.includes(u));
  const useUnits = validUnits.length > 0 ? validUnits : allUnitNums;
  const unitSet = new Set(useUnits);
  const pool = book.concepts.filter((c) => unitSet.has(c.unitNumber));

  return {
    pool: pool.length > 0 ? pool : book.concepts,
    scopeLabel: `${book.shortTitle}・${formatUnitNumbersCompact(useUnits, allUnitNums.length)}`
  };
}

/**
 * 房主開戰時產生精簡題目規格清單（僅含 CON-ID、題型與種子，每題 < 45 bytes）
 */
export function generateBattleQuestionSpecs(params: {
  scopeKind: BattleScopeKind;
  bookId: ReadyBookId;
  units: number[];
  packId?: string;
  quizMode: QuizMode;
  questionCount: number;
}): { specs: BattleQuestionSpec[]; scopeLabel: string } {
  const { pool, scopeLabel } = resolveBattlePool(params);
  const baseSeed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  const shuffled = seededShuffle(pool, baseSeed);

  const count = Math.max(3, Math.min(30, params.questionCount));
  const picked: ConceptItem[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(shuffled[i % shuffled.length]);
  }

  const specs: BattleQuestionSpec[] = picked.map((concept, idx) => {
    let k: BattleQuestionSpec['k'];
    if (params.quizMode === 'mcq') {
      k = idx % 3 === 2 ? 'reverse-mcq' : 'mcq';
    } else if (params.quizMode === 'cloze') {
      k = 'cloze';
    } else if (params.quizMode === 'tf') {
      k = 'tf';
    } else {
      const mixedPool: BattleQuestionSpec['k'][] = ['mcq', 'cloze', 'tf', 'reverse-mcq'];
      k = mixedPool[idx % mixedPool.length];
    }

    const qSeed = (baseSeed + (idx + 1) * 2654435761) >>> 0;
    return {
      c: concept.id,
      k,
      s: qSeed
    };
  });

  return { specs, scopeLabel };
}

/**
 * 在任何參戰裝置上依精簡規格確定性還原題目（保證 A/B/C/D 順序全裝置一致）
 */
export function materializeBattleQuestion(
  spec: BattleQuestionSpec,
  index: number
): BuiltBattleQuestion | null {
  const concept = CONCEPTS_BY_ID.get(spec.c);
  if (!concept) return null;

  if (spec.k === 'reverse-mcq') {
    const book = BOOKS_BY_ID[concept.bookId as ReadyBookId];
    const sourcePool = book && book.concepts.length >= 4 ? book.concepts : allConcepts;
    const others = seededShuffle(
      sourcePool.filter((c) => c.id !== concept.id),
      spec.s ^ 0x9e3779b9
    )
      .slice(0, 3)
      .map((c) => c.name);
    const options = seededShuffle([concept.name, ...others], spec.s);
    const correctIndex = Math.max(0, options.indexOf(concept.name));
    return {
      index,
      spec,
      concept,
      kind: 'reverse-mcq',
      prompt: `下列哪一個專有名詞或定理，對應到敘述：「${concept.statement}」？`,
      formulaHint: concept.symbol,
      options,
      correctIndex,
      correctAnswer: concept.name,
      explanation: `正解為「${concept.name}」。前提提醒：${concept.conditions}`
    };
  }

  if (spec.k === 'cloze') {
    const options = seededShuffle(concept.quiz.clozeOptions, spec.s);
    const correctIndex = Math.max(0, options.indexOf(concept.quiz.clozeAnswer));
    return {
      index,
      spec,
      concept,
      kind: 'cloze',
      prompt: concept.quiz.clozeTemplate,
      options,
      correctIndex,
      correctAnswer: concept.quiz.clozeAnswer,
      explanation: `完整觀念：${concept.statement}`
    };
  }

  if (spec.k === 'tf') {
    const options = ['○ 正確', '× 錯誤'];
    const correctAnswer = concept.quiz.tfAnswer ? '○ 正確' : '× 錯誤';
    return {
      index,
      spec,
      concept,
      kind: 'tf',
      prompt: concept.quiz.tfStatement,
      options,
      correctIndex: concept.quiz.tfAnswer ? 0 : 1,
      correctAnswer,
      explanation: concept.quiz.tfReason
    };
  }

  const options = seededShuffle(
    [concept.quiz.mcqCorrect, ...concept.quiz.mcqDistractors],
    spec.s
  );
  const correctIndex = Math.max(0, options.indexOf(concept.quiz.mcqCorrect));
  return {
    index,
    spec,
    concept,
    kind: 'mcq',
    prompt: concept.quiz.mcqPrompt,
    options,
    correctIndex,
    correctAnswer: concept.quiz.mcqCorrect,
    explanation: `核心定義：${concept.statement}（前提：${concept.conditions}）`
  };
}

/** 依對錯、作答耗時與連斬計算本題分數（基礎 1000 ＋ 速度最高 500 ＋ 連斬最高 500） */
export function computeBattleScore(params: {
  isCorrect: boolean;
  elapsedMs: number;
  timeLimitSec: number;
  nextCombo: number;
}): number {
  if (!params.isCorrect) return 0;
  const totalMs = Math.max(1000, params.timeLimitSec * 1000);
  // 0.8 秒讀題緩衝，避免搶點亂猜得不合理優勢
  const graceMs = 800;
  const effectiveElapsed = Math.max(0, params.elapsedMs - graceMs);
  const effectiveSpan = Math.max(1000, totalMs - graceMs);
  const remainRatio = Math.max(0, Math.min(1, 1 - effectiveElapsed / effectiveSpan));
  const speedBonus = Math.round(500 * remainRatio);
  const comboBonus = Math.min(500, Math.max(0, params.nextCombo - 1) * 100);
  return 1000 + speedBonus + comboBonus;
}

export function battleKindToStatType(kind: BattleQuestionSpec['k']): StatQuestionType {
  if (kind === 'cloze') return 'cloze';
  if (kind === 'tf') return 'tf';
  return 'mcq';
}

export function battleKindLabel(kind: BattleQuestionSpec['k']): string {
  switch (kind) {
    case 'mcq':
      return '名義選擇';
    case 'reverse-mcq':
      return '公式猜名詞';
    case 'cloze':
      return '條件填空';
    case 'tf':
      return '觀念是非';
  }
}
