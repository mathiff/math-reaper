import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Heart,
  Layers,
  QrCode,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Timer,
  Volume2,
  VolumeX,
  X,
  XCircle
} from 'lucide-react';
import {
  BookExamPreset,
  BookGlobalStatsDoc,
  BookUnitMeta,
  ConceptItem,
  ConceptUserRecord,
  GsatPracticePreset,
  QuizAnswerBatchItem,
  QuizChallengeMode,
  QuizMode,
  ReadyBookId,
  StatQuestionType
} from '../types';
import { extractPublicAccuracy } from '../firebase/helpers';
import {
  formatUnitNumbersCompact,
  QUIZ_CHALLENGE_LABELS,
  QuizLaunchConfig,
  QuizScopeKind,
  ShareModalPayload
} from '../utils/shareLink';
import {
  isSoundMuted,
  playCorrectFeedback,
  playCountdownTick,
  playDefeatFeedback,
  playTimeoutFeedback,
  playVictoryFeedback,
  playWrongFeedback,
  setSoundMuted
} from '../utils/soundFeedback';
import {
  estimateQuestionTimeLimit,
  MAX_ADAPTIVE_SECONDS,
  MIN_ADAPTIVE_SECONDS,
  QuestionTimeEstimate
} from '../utils/quizTimer';
import { BOOKS_BY_ID, READY_BOOKS } from '../data/books';
import {
  EXAM_PACKS,
  EXAM_PACKS_BY_ID,
  ExamPackId,
  formatSelectedBooksLabel,
  getAllStarredConcepts,
  getAllWeakConcepts,
  getMultiBooksConcepts,
  getPackConcepts,
  isPackIncludedInBooks,
  isWeakRecord,
  togglePackInBooks
} from '../data/examPacks';
import { getAllDueConcepts, getDueConcepts } from '../utils/srsEngine';
import { MathFormula, MathText } from './MathText';

const SURVIVAL_MAX_LIVES = 3;
const TIMEOUT_CHOICE = '__TIMEOUT__';

type ScopeTab = 'book' | 'multi' | 'special';

interface QuizViewProps {
  bookId: ReadyBookId;
  concepts: ConceptItem[];
  units: BookUnitMeta[];
  examPresets: BookExamPreset[];
  launchConfig: QuizLaunchConfig | null;
  getRecord: (id: string) => ConceptUserRecord;
  onRecordResult: (id: string, isCorrect: boolean) => void;
  onQuizComplete?: (items: QuizAnswerBatchItem[], sessionMaxCombo: number) => void;
  getGlobalBookStats?: (bookId: ReadyBookId) => BookGlobalStatsDoc | null;
  ensureGlobalBookStats?: (bookIds: ReadyBookId[]) => void;
  onShareQuiz: (payload: Extract<ShareModalPayload, { kind: 'quiz' }>) => void;
  onStageChange?: (stage: 'setup' | 'playing' | 'summary') => void;
  onOpenBookPicker?: () => void;
  onOpenBattle?: () => void;
  onOpenGsatPractice?: (preset?: GsatPracticePreset) => void;
}

function toStatQuestionType(kind: BuiltQuestion['kind']): StatQuestionType {
  if (kind === 'cloze') return 'cloze';
  if (kind === 'tf') return 'tf';
  return 'mcq';
}

function statTypeLabel(type: StatQuestionType): string {
  switch (type) {
    case 'mcq':
      return '選擇題';
    case 'cloze':
      return '條件填空';
    case 'tf':
      return '觀念是非';
  }
}

interface BuiltQuestion {
  uid: string;
  concept: ConceptItem;
  kind: 'mcq' | 'reverse-mcq' | 'cloze' | 'tf';
  prompt: string;
  formulaHint?: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  timeEstimate: QuestionTimeEstimate;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildQuestionForConcept(
  concept: ConceptItem,
  mode: QuizMode,
  sameBookConcepts: ConceptItem[],
  idx: number
): BuiltQuestion {
  let pickedKind: BuiltQuestion['kind'];
  if (mode === 'mcq') {
    pickedKind = idx % 3 === 2 && sameBookConcepts.length >= 4 ? 'reverse-mcq' : 'mcq';
  } else if (mode === 'cloze') {
    pickedKind = 'cloze';
  } else if (mode === 'tf') {
    pickedKind = 'tf';
  } else {
    const pool: BuiltQuestion['kind'][] = ['mcq', 'cloze', 'tf', 'reverse-mcq'];
    pickedKind = pool[idx % pool.length];
  }

  let prompt: string;
  let formulaHint: string | undefined;
  let options: string[];
  let correctAnswer: string;
  let explanation: string;
  let uid: string;

  if (pickedKind === 'reverse-mcq') {
    const others = shuffle(sameBookConcepts.filter((c) => c.id !== concept.id))
      .slice(0, 3)
      .map((c) => c.name);
    uid = `${concept.id}-rev-${idx}`;
    prompt = `下列哪一個專有名詞或定理，對應到敘述：「${concept.statement}」？`;
    formulaHint = concept.symbol;
    options = shuffle([concept.name, ...others]);
    correctAnswer = concept.name;
    explanation = `正解為「${concept.name}」。前提提醒：${concept.conditions}`;
  } else if (pickedKind === 'cloze') {
    uid = `${concept.id}-cloze-${idx}`;
    prompt = concept.quiz.clozeTemplate;
    options = shuffle(concept.quiz.clozeOptions);
    correctAnswer = concept.quiz.clozeAnswer;
    explanation = `完整觀念：${concept.statement}`;
  } else if (pickedKind === 'tf') {
    uid = `${concept.id}-tf-${idx}`;
    prompt = concept.quiz.tfStatement;
    options = ['○ 正確', '× 錯誤'];
    correctAnswer = concept.quiz.tfAnswer ? '○ 正確' : '× 錯誤';
    explanation = concept.quiz.tfReason;
  } else {
    uid = `${concept.id}-mcq-${idx}`;
    prompt = concept.quiz.mcqPrompt;
    options = shuffle([concept.quiz.mcqCorrect, ...concept.quiz.mcqDistractors]);
    correctAnswer = concept.quiz.mcqCorrect;
    explanation = `核心定義：${concept.statement}（前提：${concept.conditions}）`;
  }

  const timeEstimate = estimateQuestionTimeLimit({
    kind: pickedKind,
    prompt,
    options,
    formulaHint,
    concept
  });

  return {
    uid,
    concept,
    kind: pickedKind,
    prompt,
    formulaHint,
    options,
    correctAnswer,
    explanation,
    timeEstimate
  };
}

function scopeToTab(scope: QuizScopeKind): ScopeTab {
  if (scope === 'books' || scope === 'pack') return 'multi';
  if (scope === 'due' || scope === 'allWeak' || scope === 'allStarred') return 'special';
  return 'book';
}

export const QuizView: React.FC<QuizViewProps> = ({
  bookId,
  concepts,
  units,
  examPresets,
  launchConfig,
  getRecord,
  onRecordResult,
  onQuizComplete,
  getGlobalBookStats,
  ensureGlobalBookStats,
  onShareQuiz,
  onStageChange,
  onOpenBookPicker
}) => {
  const allUnitNums = useMemo(() => units.map((u) => u.unitNumber), [units]);
  const [scopeKind, setScopeKind] = useState<QuizScopeKind>('units');
  const [scopeTab, setScopeTab] = useState<ScopeTab>('book');
  const [selectedUnits, setSelectedUnits] = useState<number[]>(allUnitNums);
  const [selectedBooks, setSelectedBooks] = useState<ReadyBookId[]>(() => [
    ...EXAM_PACKS_BY_ID.gsat_a.bookIds
  ]);
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  const [showBookPicker, setShowBookPicker] = useState(false);
  const [mode, setMode] = useState<QuizMode>('mixed');
  const [challengeMode, setChallengeMode] = useState<QuizChallengeMode>('normal');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());

  const [questions, setQuestions] = useState<BuiltQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [answers, setAnswers] = useState<
    Array<{ q: BuiltQuestion; chosen: string; ok: boolean; timedOut?: boolean }>
  >([]);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [lives, setLives] = useState(SURVIVAL_MAX_LIVES);
  const [isDefeated, setIsDefeated] = useState(false);
  const [timeLeftMs, setTimeLeftMs] = useState(MIN_ADAPTIVE_SECONDS * 1000);
  const [stage, setStage] = useState<'setup' | 'playing' | 'summary'>('setup');
  const consumedTokenRef = useRef<number | null>(null);
  const reportedCountRef = useRef<number>(0);
  const lastTickSecRef = useRef<number | null>(null);

  const isTimed = challengeMode === 'timed' || challengeMode === 'reaper';
  const isSurvival = challengeMode === 'survival' || challengeMode === 'reaper';

  // 回報測驗階段給外層（作答／結算中自動隱藏頂部多餘選單，專心答題）
  useEffect(() => {
    onStageChange?.(stage);
  }, [stage, onStageChange]);

  useEffect(() => {
    return () => {
      onStageChange?.('setup');
    };
  }, [onStageChange]);

  const handleToggleSound = () => {
    setSoundMutedState((prev) => setSoundMuted(!prev));
  };

  const flushQuizBatch = (
    allAnswers: Array<{ q: BuiltQuestion; chosen: string; ok: boolean }>,
    sessionMaxCombo: number
  ) => {
    if (!onQuizComplete) return;
    if (allAnswers.length <= reportedCountRef.current) return;
    const pending = allAnswers.slice(reportedCountRef.current);
    reportedCountRef.current = allAnswers.length;
    const batchItems: QuizAnswerBatchItem[] = pending.map((a) => ({
      conceptId: a.q.concept.id,
      bookId: (a.q.concept.bookId as ReadyBookId) || bookId,
      questionType: toStatQuestionType(a.q.kind),
      isCorrect: a.ok
    }));
    onQuizComplete(batchItems, sessionMaxCombo);
  };

  const resolvePool = (
    scope: QuizScopeKind,
    unitNums: number[],
    bookIds: ReadyBookId[],
    packId?: ExamPackId
  ): ConceptItem[] => {
    if (scope === 'books') return getMultiBooksConcepts(bookIds);
    if (scope === 'pack') return getPackConcepts(packId ?? 'gsat_a');
    if (scope === 'allWeak') return getAllWeakConcepts(getRecord);
    if (scope === 'allStarred') return getAllStarredConcepts(getRecord);
    if (scope === 'due') return getAllDueConcepts(getRecord);
    if (scope === 'bookDue') return getDueConcepts(concepts, getRecord);
    return concepts.filter((c) => {
      if (scope === 'starred') return getRecord(c.id).starred;
      if (scope === 'weak') return isWeakRecord(getRecord(c.id));
      return unitNums.includes(c.unitNumber);
    });
  };

  // 誘答選項一律取自同一冊，跨冊抽考時也不會出現他冊名詞；SRS 到期模式優先挑逾期最久題再洗牌
  const buildQuestions = (
    pool: ConceptItem[],
    quizMode: QuizMode,
    count: number,
    preservePriority = false
  ) => {
    const picked = preservePriority
      ? shuffle(pool.slice(0, Math.min(count, pool.length)))
      : shuffle(pool).slice(0, Math.min(count, pool.length));
    return picked.map((c, idx) =>
      buildQuestionForConcept(
        c,
        quizMode,
        BOOKS_BY_ID[c.bookId as ReadyBookId]?.concepts ?? concepts,
        idx
      )
    );
  };

  useEffect(() => {
    if (!launchConfig) return;
    if (consumedTokenRef.current === launchConfig.token) return;
    consumedTokenRef.current = launchConfig.token;

    const rawScope = launchConfig.scopeKind;
    const nextScope: QuizScopeKind = rawScope === 'pack' ? 'books' : rawScope;
    const validUnits = launchConfig.units?.filter((n) => allUnitNums.includes(n));
    const nextUnits = validUnits && validUnits.length > 0 ? validUnits : allUnitNums;
    const nextBooks: ReadyBookId[] =
      launchConfig.selectedBooks && launchConfig.selectedBooks.length > 0
        ? launchConfig.selectedBooks
        : launchConfig.packId
          ? [...EXAM_PACKS_BY_ID[launchConfig.packId].bookIds]
          : selectedBooks;
    const nextMode = launchConfig.mode ?? 'mixed';
    const nextChallenge = launchConfig.challenge ?? 'normal';
    const nextCount = launchConfig.count ?? 10;

    setScopeKind(nextScope);
    setScopeTab(scopeToTab(nextScope));
    setSelectedUnits(nextUnits);
    setSelectedBooks(nextBooks);
    // 已指定範圍進入測驗時，預設自動收合細部單元／冊別選單，版面更清爽
    setShowUnitPicker(false);
    setShowBookPicker(false);
    setMode(nextMode);
    setChallengeMode(nextChallenge);
    setQuestionCount(nextCount);

    if (launchConfig.autostart) {
      const pool = resolvePool(nextScope, nextUnits, nextBooks, launchConfig.packId);
      if (pool.length > 0) {
        const built = buildQuestions(
          pool,
          nextMode,
          nextCount,
          nextScope === 'due' || nextScope === 'bookDue'
        );
        reportedCountRef.current = 0;
        lastTickSecRef.current = null;
        ensureGlobalBookStats?.(
          built.map((item) => (item.concept.bookId as ReadyBookId) || bookId)
        );
        setQuestions(built);
        setCurrentIndex(0);
        setSelectedOption(null);
        setAnswers([]);
        setCombo(0);
        setMaxCombo(0);
        setLives(SURVIVAL_MAX_LIVES);
        setIsDefeated(false);
        setTimeLeftMs(built[0]?.timeEstimate.durationMs ?? MIN_ADAPTIVE_SECONDS * 1000);
        setStage('playing');
      } else {
        setStage('setup');
      }
    } else {
      setStage('setup');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchConfig, allUnitNums, concepts, getRecord]);

  const handleSwitchScopeTab = (nextTab: ScopeTab) => {
    setScopeTab(nextTab);
    if (nextTab === 'book') {
      if (
        scopeKind !== 'units' &&
        scopeKind !== 'weak' &&
        scopeKind !== 'starred' &&
        scopeKind !== 'bookDue'
      ) {
        setScopeKind('units');
      }
    } else if (nextTab === 'multi') {
      setScopeKind('books');
      if (selectedBooks.length === 0) {
        setSelectedBooks([...EXAM_PACKS_BY_ID.gsat_a.bookIds]);
      }
    } else {
      if (scopeKind !== 'due' && scopeKind !== 'allWeak' && scopeKind !== 'allStarred') {
        const allDueLen = getAllDueConcepts(getRecord).length;
        setScopeKind(allDueLen > 0 ? 'due' : 'allWeak');
      }
    }
  };

  const toggleUnit = (uNum: number) => {
    setScopeKind('units');
    setSelectedUnits((prev) =>
      prev.includes(uNum) ? prev.filter((x) => x !== uNum) : [...prev, uNum].sort((a, b) => a - b)
    );
  };

  const applyPresetUnits = (nums: number[]) => {
    setScopeKind('units');
    setSelectedUnits(nums);
    // 選好本冊全冊或段考範圍後自動收合細部單元清單，減少畫面干擾
    setShowUnitPicker(false);
  };

  const handleToggleExamPack = (packId: ExamPackId) => {
    setScopeTab('multi');
    setScopeKind('books');
    setSelectedBooks((prev) => togglePackInBooks(packId, prev));
  };

  const handleToggleBook = (targetId: ReadyBookId) => {
    setScopeTab('multi');
    setScopeKind('books');
    setSelectedBooks((prev) => {
      const set = new Set<ReadyBookId>(prev);
      if (set.has(targetId)) {
        set.delete(targetId);
      } else {
        set.add(targetId);
      }
      return READY_BOOKS.filter((b) => set.has(b.id)).map((b) => b.id);
    });
  };

  const scopedPool = useMemo(
    () => resolvePool(scopeKind, selectedUnits, selectedBooks),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [concepts, scopeKind, selectedUnits, selectedBooks, getRecord]
  );

  const startQuiz = (customPool?: ConceptItem[]) => {
    const source = customPool ?? scopedPool;
    if (source.length === 0) return;
    const built = buildQuestions(
      source,
      mode,
      questionCount,
      !customPool && (scopeKind === 'due' || scopeKind === 'bookDue')
    );
    reportedCountRef.current = 0;
    lastTickSecRef.current = null;
    ensureGlobalBookStats?.(
      built.map((item) => (item.concept.bookId as ReadyBookId) || bookId)
    );
    setQuestions(built);
    setCurrentIndex(0);
    setSelectedOption(null);
    setAnswers([]);
    setCombo(0);
    setMaxCombo(0);
    setLives(SURVIVAL_MAX_LIVES);
    setIsDefeated(false);
    setTimeLeftMs(built[0]?.timeEstimate.durationMs ?? MIN_ADAPTIVE_SECONDS * 1000);
    setStage('playing');
  };

  const handleSelectOption = (option: string) => {
    if (selectedOption !== null) return;
    const q = questions[currentIndex];
    if (!q) return;

    const timedOut = option === TIMEOUT_CHOICE;
    const ok = !timedOut && option === q.correctAnswer;
    const nextCombo = ok ? combo + 1 : 0;
    const nextMaxCombo = Math.max(maxCombo, nextCombo);
    const nextLives = !ok && isSurvival ? Math.max(0, lives - 1) : lives;
    const defeatedNow = !ok && isSurvival && nextLives <= 0;
    const nextAnswers = [...answers, { q, chosen: option, ok, timedOut }];

    setSelectedOption(option);
    onRecordResult(q.concept.id, ok);
    setAnswers(nextAnswers);
    setCombo(nextCombo);
    setMaxCombo(nextMaxCombo);
    if (!ok && isSurvival) {
      setLives(nextLives);
    }
    if (defeatedNow) {
      setIsDefeated(true);
    }

    if (ok) {
      playCorrectFeedback(nextCombo);
    } else if (timedOut) {
      playTimeoutFeedback();
    } else {
      playWrongFeedback();
    }

    if (currentIndex + 1 >= questions.length || defeatedNow) {
      flushQuizBatch(nextAnswers, nextMaxCombo);
    }
  };

  const handleSelectOptionRef = useRef(handleSelectOption);
  handleSelectOptionRef.current = handleSelectOption;

  // 智慧動態限時倒數計時器（每題依題目計算與公式複雜度自動配給 15–45 秒）
  useEffect(() => {
    if (stage !== 'playing' || !isTimed || selectedOption !== null) return;
    const currentQ = questions[currentIndex];
    const durationMs = currentQ?.timeEstimate.durationMs ?? MIN_ADAPTIVE_SECONDS * 1000;

    const deadline = Date.now() + durationMs;
    setTimeLeftMs(durationMs);
    lastTickSecRef.current = null;

    const timerId = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setTimeLeftMs(remaining);

      if (remaining > 0) {
        const secCeil = Math.ceil(remaining / 1000);
        if (secCeil <= 5 && secCeil >= 1 && lastTickSecRef.current !== secCeil) {
          lastTickSecRef.current = secCeil;
          playCountdownTick(secCeil <= 3);
        }
      } else {
        window.clearInterval(timerId);
        handleSelectOptionRef.current(TIMEOUT_CHOICE);
      }
    }, 80);

    return () => window.clearInterval(timerId);
  }, [stage, isTimed, currentIndex, selectedOption, questions]);

  const handleAbortQuiz = () => {
    flushQuizBatch(answers, maxCombo);
    setStage('setup');
  };

  const handleNext = () => {
    if (!isDefeated && currentIndex + 1 < questions.length) {
      const nextIdx = currentIndex + 1;
      const nextDuration =
        questions[nextIdx]?.timeEstimate.durationMs ?? MIN_ADAPTIVE_SECONDS * 1000;
      setCurrentIndex(nextIdx);
      setSelectedOption(null);
      setTimeLeftMs(nextDuration);
      lastTickSecRef.current = null;
    } else {
      flushQuizBatch(answers, maxCombo);
      if (isDefeated) {
        playDefeatFeedback();
      } else {
        playVictoryFeedback();
      }
      setStage('summary');
    }
  };

  const kindLabel = (kind: BuiltQuestion['kind']) => {
    switch (kind) {
      case 'mcq':
        return '名義選擇';
      case 'reverse-mcq':
        return '公式猜名詞';
      case 'cloze':
        return '關鍵條件填空';
      case 'tf':
        return '觀念抓錯是非';
    }
  };

  if (stage === 'setup') {
    const currentBook = BOOKS_BY_ID[bookId];
    const weakCount = concepts.filter((c) => isWeakRecord(getRecord(c.id))).length;
    const starredCount = concepts.filter((c) => getRecord(c.id).starred).length;
    const allWeakCount = getAllWeakConcepts(getRecord).length;
    const allStarredCount = getAllStarredConcepts(getRecord).length;
    const allDueCount = getAllDueConcepts(getRecord).length;
    const bookDueCount = getDueConcepts(concepts, getRecord).length;

    const bookScopeSummary =
      scopeKind === 'bookDue'
        ? `${currentBook.title}・今日待斬`
        : scopeKind === 'weak'
          ? `${currentBook.title}・不熟／錯題`
          : scopeKind === 'starred'
            ? `${currentBook.title}・星號收藏`
            : `${currentBook.title}・${formatUnitNumbersCompact(selectedUnits, units.length)}`;

    const multiScopeSummary = formatSelectedBooksLabel(selectedBooks);

    return (
      <div className="view-container">
        <div className="quiz-setup-card">
          <div className="setup-header setup-header-spread">
            <div className="setup-header-main">
              <Swords size={22} className="icon-red" />
              <div>
                <h2>死神觀念測驗</h2>
                <p className="section-sub">支援跨冊多選聯考、智慧動態限時與段考精準抽題</p>
              </div>
            </div>
            <button
              type="button"
              className={`sound-toggle-pill ${soundMuted ? 'muted' : 'active'}`}
              onClick={handleToggleSound}
              title={
                soundMuted
                  ? '目前靜音（點此開啟答題音效與微震動）'
                  : '目前開啟音效與微震動（點此靜音）'
              }
              aria-label={soundMuted ? '開啟音效與震動' : '靜音'}
            >
              {soundMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              <span>{soundMuted ? '已靜音' : '音效開'}</span>
            </button>
          </div>

          {/* 1. 測驗範圍（精簡三分頁，不雜亂） */}
          <div className="setup-group">
            <div className="setup-label-row">
              <label className="setup-label">1. 選擇測驗範圍</label>
              <span className="pool-count-pill">題庫池 {scopedPool.length} 則</span>
            </div>

            <div className="scope-mode-tabs" role="tablist" aria-label="選擇測驗範圍類型">
              <button
                type="button"
                role="tab"
                aria-selected={scopeTab === 'book'}
                className={`scope-mode-tab ${scopeTab === 'book' ? 'active' : ''}`}
                onClick={() => handleSwitchScopeTab('book')}
              >
                <BookOpen size={14} />
                <span>本冊／段考</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scopeTab === 'multi'}
                className={`scope-mode-tab ${scopeTab === 'multi' ? 'active' : ''}`}
                onClick={() => handleSwitchScopeTab('multi')}
              >
                <Layers size={14} />
                <span>跨冊多選</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scopeTab === 'special'}
                className={`scope-mode-tab ${scopeTab === 'special' ? 'active' : ''}`}
                onClick={() => handleSwitchScopeTab('special')}
              >
                <Sparkles size={14} />
                <span>專項複習</span>
              </button>
            </div>

            {/* 分頁 A：本冊／段考（單元選單預設收合隱藏，需微調再展開） */}
            {scopeTab === 'book' && (
              <div className="scope-panel">
                <div className="scope-book-bar">
                  <div className="scope-book-info">
                    <span className="scope-book-kicker">目前冊別</span>
                    <strong>{currentBook.shortTitle}</strong>
                  </div>
                  {onOpenBookPicker && (
                    <button
                      type="button"
                      className="ghost-btn compact"
                      onClick={onOpenBookPicker}
                    >
                      <span>更換冊別</span>
                      <ChevronDown size={14} />
                    </button>
                  )}
                </div>

                <div className="scope-grid">
                  <button
                    type="button"
                    className={`choice-pill ${
                      scopeKind === 'units' && selectedUnits.length === allUnitNums.length
                        ? 'active'
                        : ''
                    }`}
                    onClick={() => applyPresetUnits(allUnitNums)}
                  >
                    全冊 ({concepts.length})
                  </button>
                  {examPresets.map((preset) => {
                    const presetKey = preset.units.join(',');
                    const isActive =
                      scopeKind === 'units' && selectedUnits.join(',') === presetKey;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`choice-pill ${isActive ? 'active' : ''}`}
                        onClick={() => applyPresetUnits(preset.units)}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className={`choice-pill ${scopeKind === 'bookDue' ? 'active' : ''}`}
                    onClick={() => {
                      setScopeKind('bookDue');
                      setShowUnitPicker(false);
                    }}
                  >
                    ⏰ 待斬 ({bookDueCount})
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${scopeKind === 'weak' ? 'active' : ''}`}
                    onClick={() => {
                      setScopeKind('weak');
                      setShowUnitPicker(false);
                    }}
                  >
                    錯題 ({weakCount})
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${scopeKind === 'starred' ? 'active' : ''}`}
                    onClick={() => {
                      setScopeKind('starred');
                      setShowUnitPicker(false);
                    }}
                  >
                    ★ 收藏 ({starredCount})
                  </button>
                </div>

                {/* 可收合單元微調面板（預設隱藏，避免佔滿畫面） */}
                <div className="collapsible-picker-box">
                  <button
                    type="button"
                    className="collapsible-picker-toggle"
                    onClick={() => setShowUnitPicker((v) => !v)}
                    aria-expanded={showUnitPicker}
                  >
                    <span className="cpt-summary">
                      已選：<strong>{bookScopeSummary}</strong>
                    </span>
                    <span className="cpt-action">
                      <span>{showUnitPicker ? '隱藏單元選單' : '微調單元'}</span>
                      {showUnitPicker ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </span>
                  </button>

                  {showUnitPicker && (
                    <div className="collapsible-picker-body">
                      <div className="unit-picker-head">
                        <span className="setup-sub-label">可複選指定單元</span>
                        <div className="unit-picker-head-actions">
                          <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => {
                              setScopeKind('units');
                              setSelectedUnits(allUnitNums);
                            }}
                          >
                            全選
                          </button>
                          {scopeKind === 'units' && selectedUnits.length > 0 && (
                            <button
                              type="button"
                              className="text-link-btn"
                              onClick={() => setSelectedUnits([])}
                            >
                              清空
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="unit-multi-grid">
                        {units.map((u) => {
                          const count = concepts.filter(
                            (c) => c.unitNumber === u.unitNumber
                          ).length;
                          const active =
                            scopeKind === 'units' && selectedUnits.includes(u.unitNumber);
                          return (
                            <button
                              key={u.unitNumber}
                              type="button"
                              className={`unit-toggle-chip ${active ? 'active' : ''}`}
                              onClick={() => toggleUnit(u.unitNumber)}
                            >
                              <span className="ut-code">
                                U{String(u.unitNumber).padStart(2, '0')}
                              </span>
                              <span className="ut-title">{u.title}</span>
                              <span className="ut-count">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 分頁 B：跨冊多選（支援學測 A＋學測 B 複選、全 10 冊任意複選） */}
            {scopeTab === 'multi' && (
              <div className="scope-panel">
                <p className="multi-hint-line">
                  支援複選組合（例如同時勾選<strong>學測數 A ＋ 學測數 B</strong>），重複冊別將自動去重。
                </p>

                <div className="pack-grid">
                  {EXAM_PACKS.map((pack) => {
                    const active = isPackIncludedInBooks(pack.id, selectedBooks);
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        className={`pack-pill multi-check-pill ${active ? 'active' : ''}`}
                        onClick={() => handleToggleExamPack(pack.id)}
                        aria-pressed={active}
                      >
                        <div className="pack-pill-head">
                          <strong>{pack.label}</strong>
                          <span className={`pack-check-dot ${active ? 'checked' : ''}`}>
                            {active && <Check size={12} />}
                          </span>
                        </div>
                        <span>
                          {pack.desc}・{getPackConcepts(pack.id).length} 則
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="collapsible-picker-box">
                  <button
                    type="button"
                    className="collapsible-picker-toggle"
                    onClick={() => setShowBookPicker((v) => !v)}
                    aria-expanded={showBookPicker}
                  >
                    <span className="cpt-summary">
                      已選：<strong>{multiScopeSummary}</strong>（{selectedBooks.length} 冊）
                    </span>
                    <span className="cpt-action">
                      <span>{showBookPicker ? '收合各冊' : '自訂個別冊別'}</span>
                      {showBookPicker ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </span>
                  </button>

                  {showBookPicker && (
                    <div className="collapsible-picker-body">
                      <div className="unit-picker-head">
                        <span className="setup-sub-label">任意複選全 10 冊</span>
                        <div className="unit-picker-head-actions">
                          <button
                            type="button"
                            className="text-link-btn"
                            onClick={() => setSelectedBooks(READY_BOOKS.map((b) => b.id))}
                          >
                            全選 10 冊
                          </button>
                          {selectedBooks.length > 0 && (
                            <button
                              type="button"
                              className="text-link-btn"
                              onClick={() => setSelectedBooks([])}
                            >
                              清空
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="book-multi-grid">
                        {READY_BOOKS.map((book) => {
                          const checked = selectedBooks.includes(book.id);
                          return (
                            <button
                              key={book.id}
                              type="button"
                              className={`book-multi-chip ${checked ? 'active' : ''}`}
                              onClick={() => handleToggleBook(book.id)}
                              aria-pressed={checked}
                            >
                              <span className={`pack-check-dot small ${checked ? 'checked' : ''}`}>
                                {checked && <Check size={10} />}
                              </span>
                              <span className="bmc-name">{book.title}</span>
                              <span className="bmc-count">{book.concepts.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 分頁 C：全 10 冊專項複習 */}
            {scopeTab === 'special' && (
              <div className="scope-panel">
                <div className="pack-grid">
                  <button
                    type="button"
                    className={`pack-pill srs-due-pill ${scopeKind === 'due' ? 'active' : ''}`}
                    onClick={() => setScopeKind('due')}
                  >
                    <strong>⏰ 今日待斬（遺忘曲線）</strong>
                    <span>全 10 冊到期複習・{allDueCount} 則</span>
                  </button>
                  <button
                    type="button"
                    className={`pack-pill danger ${scopeKind === 'allWeak' ? 'active' : ''}`}
                    onClick={() => setScopeKind('allWeak')}
                  >
                    <strong>🔥 跨冊總錯題本</strong>
                    <span>全 10 冊不熟／曾答錯・{allWeakCount} 則</span>
                  </button>
                  <button
                    type="button"
                    className={`pack-pill ${scopeKind === 'allStarred' ? 'active' : ''}`}
                    onClick={() => setScopeKind('allStarred')}
                  >
                    <strong>★ 跨冊星號收藏</strong>
                    <span>全 10 冊星號重點・{allStarredCount} 則</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="setup-group">
            <label className="setup-label">2. 測驗模式</label>
            <div className="mode-grid">
              {[
                {
                  id: 'mixed' as QuizMode,
                  title: '綜合死神試煉',
                  desc: '混合選擇、填空與觀念抓錯是非題'
                },
                {
                  id: 'mcq' as QuizMode,
                  title: '名義互測（選擇）',
                  desc: '看名稱選精確定義，或看公式猜名詞'
                },
                {
                  id: 'cloze' as QuizMode,
                  title: '關鍵條件填空',
                  desc: '專練公式關鍵項與必要前提條件'
                },
                {
                  id: 'tf' as QuizMode,
                  title: '觀念抓錯是非',
                  desc: '故意挖掉前提陷阱，訓練精準判讀'
                }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`mode-card ${mode === m.id ? 'active' : ''}`}
                  onClick={() => setMode(m.id)}
                >
                  <strong>{m.title}</strong>
                  <span>{m.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="setup-group">
            <label className="setup-label">3. 挑戰規則（計算題自動加時）</label>
            <div className="challenge-grid">
              {[
                {
                  id: 'normal' as QuizChallengeMode,
                  title: '標準練習',
                  desc: '無時間限制・無限生命，專心練觀念',
                  icon: <Shield size={15} />
                },
                {
                  id: 'timed' as QuizChallengeMode,
                  title: '智慧限時',
                  desc: `觀念題 ${MIN_ADAPTIVE_SECONDS}–20 秒，計算題自動加至 30–${MAX_ADAPTIVE_SECONDS} 秒`,
                  icon: <Timer size={15} />
                },
                {
                  id: 'survival' as QuizChallengeMode,
                  title: '三命生存戰',
                  desc: `起始 ${SURVIVAL_MAX_LIVES} 顆愛心，答錯 3 題立即陣亡`,
                  icon: <Heart size={15} />
                },
                {
                  id: 'reaper' as QuizChallengeMode,
                  title: '死神地獄',
                  desc: `智慧限時（${MIN_ADAPTIVE_SECONDS}–${MAX_ADAPTIVE_SECONDS} 秒）＋ 三命生存雙重壓迫`,
                  icon: <Skull size={15} />
                }
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`challenge-card ${challengeMode === c.id ? 'active' : ''} ${
                    c.id === 'reaper' ? 'danger' : ''
                  }`}
                  onClick={() => setChallengeMode(c.id)}
                >
                  <div className="challenge-card-head">
                    {c.icon}
                    <strong>{c.title}</strong>
                  </div>
                  <span>{c.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="setup-group">
            <label className="setup-label">4. 題數設定</label>
            <div className="count-row">
              {([5, 10, 20, 999].includes(questionCount)
                ? [5, 10, 20, 999]
                : [5, 10, 20, questionCount, 999].sort((a, b) => a - b)
              ).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`choice-pill ${questionCount === n ? 'active' : ''}`}
                  onClick={() => setQuestionCount(n)}
                >
                  {n === 999 ? '全部' : `${n} 題`}
                </button>
              ))}
            </div>
          </div>

          <div className="quiz-setup-actions">
            <button
              type="button"
              className="primary-btn full-width large"
              disabled={scopedPool.length === 0}
              onClick={() => startQuiz()}
            >
              <Swords size={18} />
              <span>
                {scopedPool.length === 0
                  ? '請至少勾選一個冊別／單元，或確認範圍內有題目'
                  : challengeMode === 'normal'
                    ? `開始挑戰（共 ${Math.min(questionCount, scopedPool.length)} 題）`
                    : `開始「${QUIZ_CHALLENGE_LABELS[challengeMode]}」（共 ${Math.min(
                        questionCount,
                        scopedPool.length
                      )} 題）`}
              </span>
            </button>

            <button
              type="button"
              className="secondary-btn full-width"
              disabled={
                (scopeKind === 'units' && selectedUnits.length === 0) ||
                (scopeKind === 'books' && selectedBooks.length === 0)
              }
              onClick={() =>
                onShareQuiz({
                  kind: 'quiz',
                  bookId,
                  scopeKind,
                  selectedUnits,
                  selectedBooks: scopeKind === 'books' ? selectedBooks : undefined,
                  mode,
                  challenge: challengeMode,
                  questionCount
                })
              }
            >
              <QrCode size={17} />
              <span>分享這份測驗（連結／QR Code）</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'playing') {
    const q = questions[currentIndex];
    const isAnswered = selectedOption !== null;
    const isTimedOut = selectedOption === TIMEOUT_CHOICE;
    const isCorrect = !isTimedOut && selectedOption === q.correctAnswer;
    const pct = Math.round(((currentIndex + (isAnswered ? 1 : 0)) / questions.length) * 100);
    const totalDurationMs = q.timeEstimate.durationMs;
    const timePct = Math.max(0, Math.min(100, (timeLeftMs / totalDurationMs) * 100));
    const timeSecDisplay = (timeLeftMs / 1000).toFixed(1);
    const isTimeCritical = isTimed && !isAnswered && timeLeftMs <= 5000;
    const statType = toStatQuestionType(q.kind);
    const publicAccuracy = isAnswered
      ? extractPublicAccuracy(
          getGlobalBookStats?.((q.concept.bookId as ReadyBookId) || bookId),
          q.concept.id,
          statType
        )
      : null;

    return (
      <div className="view-container">
        <div className="quiz-topbar">
          <div className="quiz-topbar-left">
            <button type="button" className="ghost-btn compact" onClick={handleAbortQuiz}>
              <X size={15} />
              <span>結束</span>
            </button>
            <button
              type="button"
              className={`mini-icon-btn ${soundMuted ? '' : 'sound-on'}`}
              onClick={handleToggleSound}
              title={soundMuted ? '已靜音（點此開啟音效與震動）' : '音效開（點此靜音）'}
              aria-label={soundMuted ? '開啟音效' : '靜音'}
            >
              {soundMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
          <span className="quiz-counter">
            {currentIndex + 1} / {questions.length}
          </span>
          <span className={`combo-pill ${combo >= 5 ? 'blazing' : combo >= 2 ? 'hot' : ''}`}>
            <Flame size={14} />
            <span>{combo} 連斬</span>
          </span>
        </div>

        <div className="progress-track thin">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>

        {(isTimed || isSurvival) && (
          <div className={`challenge-hud ${isTimeCritical ? 'critical' : ''}`}>
            <div className="challenge-hud-row">
              {isSurvival ? (
                <div className="lives-row" aria-label={`剩餘生命 ${lives} / ${SURVIVAL_MAX_LIVES}`}>
                  {Array.from({ length: SURVIVAL_MAX_LIVES }).map((_, idx) => {
                    const alive = idx < lives;
                    return (
                      <Heart
                        key={idx}
                        size={17}
                        className={`life-heart ${alive ? 'alive' : 'lost'}`}
                        fill={alive ? 'currentColor' : 'none'}
                      />
                    );
                  })}
                  <span className="lives-label">
                    {lives > 0 ? `剩 ${lives} 命` : '生命歸零'}
                  </span>
                </div>
              ) : (
                <span className={`hud-mode-tag tier-${q.timeEstimate.tier}`}>
                  <Timer size={13} />
                  <span>
                    {q.timeEstimate.label}・本題 {q.timeEstimate.seconds}s
                  </span>
                </span>
              )}

              {isTimed && (
                <span className={`timer-readout ${isTimeCritical ? 'urgent' : ''}`}>
                  {isSurvival && (
                    <span className={`timer-tier-mini tier-${q.timeEstimate.tier}`}>
                      {q.timeEstimate.label} {q.timeEstimate.seconds}s
                    </span>
                  )}
                  <Timer size={14} />
                  <span>
                    {isAnswered
                      ? isTimedOut
                        ? '0.0s 超時'
                        : `${timeSecDisplay}s 鎖定`
                      : `${timeSecDisplay}s`}
                  </span>
                </span>
              )}
            </div>

            {isTimed && (
              <div className="timer-bar-track">
                <div
                  className={`timer-bar-fill ${isTimeCritical ? 'urgent' : ''}`}
                  style={{ width: `${timePct}%` }}
                />
              </div>
            )}
          </div>
        )}

        <div className="quiz-card">
          <div className="quiz-q-badges">
            <span className="kind-badge">{kindLabel(q.kind)}</span>
            <span className="unit-mini-tag">
              {q.concept.bookId !== bookId ? `${q.concept.book}・` : ''}U
              {String(q.concept.unitNumber).padStart(2, '0')}・{q.concept.category}
            </span>
          </div>

          <div className="quiz-prompt">
            <MathText
              text={q.prompt}
              blankSlot={
                <span className={`cloze-blank ${isAnswered ? 'filled' : ''}`}>
                  {isAnswered ? <MathText text={q.correctAnswer} /> : '（　？　）'}
                </span>
              }
            />
          </div>

          {q.formulaHint && (
            <div className="quiz-formula-hint">
              <MathFormula latex={q.formulaHint} displayMode />
            </div>
          )}

          <div className={`options-list ${q.kind === 'tf' ? 'tf-grid' : ''}`}>
            {q.options.map((opt, i) => {
              const isChosen = selectedOption === opt;
              const isRightOpt = opt === q.correctAnswer;
              let stateClass = '';
              if (isAnswered) {
                if (isRightOpt) stateClass = 'correct';
                else if (isChosen) stateClass = 'wrong';
                else stateClass = 'dimmed';
              }

              return (
                <button
                  key={i}
                  type="button"
                  className={`option-btn ${stateClass}`}
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(opt)}
                >
                  <span className="opt-letter">
                    {q.kind === 'tf' ? (i === 0 ? '○' : '×') : String.fromCharCode(65 + i)}
                  </span>
                  <span className="opt-content">
                    <MathText text={opt} />
                  </span>
                  {isAnswered && isRightOpt && <Check size={18} className="opt-status-icon" />}
                  {isAnswered && isChosen && !isRightOpt && (
                    <X size={18} className="opt-status-icon" />
                  )}
                </button>
              );
            })}
          </div>

          {isAnswered && (
            <div className={`feedback-panel ${isCorrect ? 'ok' : 'bad'}`}>
              <div className="feedback-head">
                {isCorrect ? (
                  <>
                    <CheckCircle2 size={18} />
                    <span>
                      {combo >= 3 ? `斬獲成功！${combo} 連斬發威！` : '斬獲成功！觀念精準'}
                    </span>
                  </>
                ) : isTimedOut ? (
                  <>
                    <Timer size={18} />
                    <span>
                      時間到！已自動加入不熟複習清單
                      {isDefeated ? '（生命歸零）' : isSurvival ? `（剩餘 ${lives} 命）` : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle size={18} />
                    <span>
                      中陷阱了！已自動加入不熟複習清單
                      {isDefeated ? '（生命歸零）' : isSurvival ? `（剩餘 ${lives} 命）` : ''}
                    </span>
                  </>
                )}
              </div>
              <p className="feedback-exp">
                <MathText text={q.explanation} />
              </p>
              <div className="feedback-pitfall">
                <AlertTriangle size={14} />
                <span>
                  <MathText text={q.concept.pitfall} />
                </span>
              </div>
              {publicAccuracy && (
                <div className="feedback-public-stat">
                  <div className="feedback-stat-head">
                    <span className="feedback-stat-title">
                      <BarChart3 size={14} />
                      <span>
                        {publicAccuracy.scope === 'type'
                          ? `全體${statTypeLabel(statType)}答對率`
                          : '此觀念全體答對率'}
                      </span>
                    </span>
                    <span className="feedback-stat-nums">
                      <strong>{publicAccuracy.rate}%</strong>
                      <small>（共 {publicAccuracy.answered} 人次作答）</small>
                    </span>
                  </div>
                  <div className="progress-track thin">
                    <div
                      className={`progress-fill ${publicAccuracy.rate < 50 ? 'warn-fill' : ''}`}
                      style={{ width: `${publicAccuracy.rate}%` }}
                    />
                  </div>
                </div>
              )}
              <button type="button" className="primary-btn full-width" onClick={handleNext}>
                <span>
                  {isDefeated
                    ? '💀 生命歸零・查看戰報'
                    : currentIndex + 1 < questions.length
                      ? '下一題'
                      : '查看測驗成績單'}
                </span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 結算畫面
  const correctTotal = answers.filter((a) => a.ok).length;
  const wrongItems = answers.filter((a) => !a.ok);
  const timeoutTotal = answers.filter((a) => a.timedOut).length;
  const denom = isDefeated ? Math.max(1, answers.length) : Math.max(1, questions.length);
  const score = Math.round((correctTotal / denom) * 100);

  return (
    <div className="view-container">
      <div className={`summary-card ${isDefeated ? 'defeated' : ''}`}>
        {isDefeated ? (
          <Skull size={46} className="icon-red" />
        ) : (
          <Award size={44} className={score >= 80 ? 'icon-amber' : 'icon-indigo'} />
        )}
        {challengeMode !== 'normal' && (
          <span className={`summary-challenge-pill ${isDefeated ? 'defeated' : ''}`}>
            {QUIZ_CHALLENGE_LABELS[challengeMode]}
            {isSurvival && !isDefeated ? `・剩餘 ${lives} 命過關` : ''}
          </span>
        )}
        <h2>{isDefeated ? '三命耗盡・挑戰陣亡！' : '試煉完成！'}</h2>
        <div className="summary-score">{score} 分</div>
        <p className="section-sub">
          {isDefeated
            ? `撐過 ${answers.length} / ${questions.length} 題（答對 ${correctTotal} 題）・最高連斬 ${maxCombo} 題`
            : `答對 ${correctTotal} / ${questions.length} 題・最高連斬 ${maxCombo} 題`}
          {timeoutTotal > 0 ? `・超時 ${timeoutTotal} 題` : ''}
        </p>

        <div className="summary-actions">
          {wrongItems.length > 0 && (
            <button
              type="button"
              className="primary-btn"
              onClick={() => startQuiz(wrongItems.map((w) => w.q.concept))}
            >
              <Flame size={16} />
              <span>只重練這 {wrongItems.length} 題錯題</span>
            </button>
          )}
          <button type="button" className="secondary-btn" onClick={() => setStage('setup')}>
            <RotateCcw size={16} />
            <span>重新設定測驗</span>
          </button>
        </div>
      </div>

      <section className="section-block">
        <div className="section-header">
          <h3>逐題檢討</h3>
        </div>
        <div className="review-list">
          {answers.map((item, idx) => (
            <div key={idx} className={`review-item ${item.ok ? 'ok' : 'bad'}`}>
              <div className="review-top">
                <span className="review-name">
                  {idx + 1}. <MathText text={item.q.concept.name} />
                </span>
                <span className={`review-badge ${item.ok ? 'ok' : 'bad'}`}>
                  {item.ok ? '正確' : item.timedOut ? '超時' : '錯誤'}
                </span>
              </div>
              <p className="review-exp">
                <MathText text={item.q.explanation} />
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
