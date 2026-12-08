import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  List,
  Shuffle,
  Swords,
  X,
  XCircle
} from 'lucide-react';
import { allConcepts } from '../data/books';
import {
  ConceptItem,
  GsatPracticePreset,
  GsatQuestion,
  GsatSubject,
  ReadyBookId
} from '../types';
import { useGsatBank, useGsatProgress } from '../hooks/useGsatBank';
import { playCorrectFeedback, playWrongFeedback } from '../utils/soundFeedback';
import { GsatFigure, GsatMathText } from './GsatMathText';
import { MathText } from './MathText';

interface GsatPracticeModalProps {
  open: boolean;
  onClose: () => void;
  preset: GsatPracticePreset | null;
  onJumpToConcept: (concept: ConceptItem) => void;
}

type TypeFilter = 'all' | 'single' | 'multi' | 'fillin' | 'hybrid';
type StatusFilter = 'all' | 'todo' | 'wrong';

interface GradeResult {
  isPerfect: boolean;
  label: string;
  tone: 'correct' | 'partial' | 'wrong' | 'info';
  detail?: string;
}

const OPTION_CIRCLES = ['(1)', '(2)', '(3)', '(4)', '(5)'];

function normalizeFillinChar(raw: string): string {
  const s = raw.trim().replace(/[－−]/g, '-').replace(/＋/g, '+');
  if (s === '±' || s === '+-' || s === '-+') return '±';
  return s.slice(-1);
}

function getFillinRowLabels(question: GsatQuestion | null): string[] {
  if (!question) return [];
  if (question.rows && question.rows.length > 0) return question.rows;
  const count = question.ans
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0).length;
  return Array.from({ length: count }, (_, i) => String(i + 1));
}

function classifyQuestionKind(type: string): 'single' | 'multi' | 'fillin' | 'nonchoice' {
  if (type.includes('非選')) return 'nonchoice';
  if (type.includes('選填')) return 'fillin';
  if (type.includes('多選')) return 'multi';
  return 'single';
}

function evaluateMultiChoice(chosen: string[], correctAnsStr: string): GradeResult {
  const chosenSet = new Set(chosen);
  const correctSet = new Set(
    correctAnsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  let wrongOptions = 0;
  for (const k of ['1', '2', '3', '4', '5']) {
    if (chosenSet.has(k) !== correctSet.has(k)) wrongOptions += 1;
  }
  if (wrongOptions === 0) {
    return {
      isPerfect: true,
      label: '完全答對（滿分 5/5）',
      tone: 'correct'
    };
  }
  if (wrongOptions === 1) {
    return {
      isPerfect: false,
      label: '部分答對（錯 1 選項，依學測計分得 3/5 分）',
      tone: 'partial'
    };
  }
  if (wrongOptions === 2) {
    return {
      isPerfect: false,
      label: '部分答對（錯 2 選項，依學測計分得 1/5 分）',
      tone: 'partial'
    };
  }
  return {
    isPerfect: false,
    label: `答錯 ${wrongOptions} 個選項（0 分）`,
    tone: 'wrong'
  };
}

export const GsatPracticeModal: React.FC<GsatPracticeModalProps> = ({
  open,
  onClose,
  preset,
  onJumpToConcept
}) => {
  const { bank, loading, error, ensureLoaded } = useGsatBank(open);
  const { records, recordGsatAttempt } = useGsatProgress();

  const [viewMode, setViewMode] = useState<'practice' | 'browse'>('practice');
  const [subjFilter, setSubjFilter] = useState<'all' | GsatSubject>('all');
  const [yearFilter, setYearFilter] = useState<number | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [codeFilter, setCodeFilter] = useState<string[] | null>(null);
  const [codeLabel, setCodeLabel] = useState<string>('');
  const [currentIdx, setCurrentIdx] = useState<number>(0);

  // 當前題作答狀態
  const [singleChoice, setSingleChoice] = useState<string | null>(null);
  const [multiChoices, setMultiChoices] = useState<string[]>([]);
  const [fillinInputs, setFillinInputs] = useState<string[]>([]);
  const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);
  const [showAllRelatedConcepts, setShowAllRelatedConcepts] = useState(false);

  const fillinRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pendingFocusIdRef = useRef<string | null>(null);

  // 開啟時套用 preset
  useEffect(() => {
    if (!open) return;
    setViewMode('practice');
    setTypeFilter('all');
    setStatusFilter('all');
    setSubjFilter(preset?.subj ?? 'all');
    setYearFilter(preset?.year ?? 'all');
    setCodeFilter(preset?.codes && preset.codes.length > 0 ? preset.codes : null);
    setCodeLabel(preset?.codeLabel ?? '');
    pendingFocusIdRef.current = preset?.focusQuestionId ?? null;
    setCurrentIdx(0);
    setSingleChoice(null);
    setMultiChoices([]);
    setFillinInputs([]);
    setGradeResult(null);
    setShowAllRelatedConcepts(false);
  }, [open, preset]);

  // 篩選符合條件之歷屆學測真題
  const filteredQuestions = useMemo(() => {
    if (!bank) return [];
    const codeSet = codeFilter && codeFilter.length > 0 ? new Set(codeFilter) : null;

    return bank.items.filter((q) => {
      if (subjFilter !== 'all' && q.subj !== subjFilter) return false;
      if (yearFilter !== 'all' && q.year !== yearFilter) return false;
      if (codeSet && !q.codes.some((c) => codeSet.has(c))) return false;

      if (typeFilter !== 'all') {
        const kind = classifyQuestionKind(q.type);
        if (typeFilter === 'hybrid' && !q.type.includes('混合')) return false;
        if (typeFilter === 'single' && kind !== 'single') return false;
        if (typeFilter === 'multi' && kind !== 'multi') return false;
        if (typeFilter === 'fillin' && kind !== 'fillin') return false;
      }

      if (statusFilter !== 'all') {
        const rec = records[q.id];
        if (statusFilter === 'todo' && rec?.status === 'correct') return false;
        if (statusFilter === 'wrong' && (!rec || rec.wrongCount === 0)) return false;
      }
      return true;
    });
  }, [bank, subjFilter, yearFilter, typeFilter, statusFilter, codeFilter, records]);

  // 若帶入指定題號 focusQuestionId，載入後定位至該題
  useEffect(() => {
    if (!open || !pendingFocusIdRef.current || filteredQuestions.length === 0) return;
    const idx = filteredQuestions.findIndex((q) => q.id === pendingFocusIdRef.current);
    if (idx >= 0) {
      setCurrentIdx(idx);
    }
    pendingFocusIdRef.current = null;
  }, [open, filteredQuestions]);

  // 確保 currentIdx 不越界
  const safeIndex =
    filteredQuestions.length > 0 ? Math.min(currentIdx, filteredQuestions.length - 1) : 0;
  const currentQuestion: GsatQuestion | null = filteredQuestions[safeIndex] ?? null;

  // 換題時重設單題輸入狀態
  useEffect(() => {
    setSingleChoice(null);
    setMultiChoices([]);
    const fillinCount =
      currentQuestion && classifyQuestionKind(currentQuestion.type) === 'fillin'
        ? getFillinRowLabels(currentQuestion).length
        : 0;
    setFillinInputs(fillinCount > 0 ? new Array(fillinCount).fill('') : []);
    setGradeResult(null);
    setShowAllRelatedConcepts(false);
  }, [currentQuestion?.id]);

  // 依當前題 108 課綱代碼反查《死神數學》觀念卡
  const relatedConcepts = useMemo(() => {
    if (!currentQuestion || currentQuestion.codes.length === 0) return [];
    const codeSet = new Set(currentQuestion.codes);
    const preferA = currentQuestion.subj === '數A';
    const preferB = currentQuestion.subj === '數B';

    const matched = allConcepts.filter((c) => c.curriculumCodes.some((code) => codeSet.has(code)));
    return matched.sort((a, b) => {
      const rankTrack = (c: ConceptItem) => {
        if (preferA) return c.track.includes('數A') || c.track.includes('必修') ? 0 : 1;
        if (preferB) return c.track.includes('數B') || c.track.includes('必修') ? 0 : 1;
        return c.track.includes('必修') ? 0 : 1;
      };
      const ra = rankTrack(a);
      const rb = rankTrack(b);
      if (ra !== rb) return ra - rb;
      if (b.importance !== a.importance) return b.importance - a.importance;
      return a.id.localeCompare(b.id);
    });
  }, [currentQuestion]);

  // 統計已完成／曾錯題數
  const stats = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    for (const r of Object.values(records)) {
      if (r.status === 'correct') correct += 1;
      if (r.wrongCount > 0) wrong += 1;
    }
    return { correct, wrong };
  }, [records]);

  // Esc 關閉彈窗
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const qKind = currentQuestion ? classifyQuestionKind(currentQuestion.type) : 'single';
  const currentGroup =
    currentQuestion?.group && bank ? bank.groups[currentQuestion.group] : undefined;

  const handleSelectSingle = (choiceNum: string) => {
    if (!currentQuestion || gradeResult) return;
    setSingleChoice(choiceNum);
    const ok = choiceNum === currentQuestion.ans.trim();
    if (ok) {
      playCorrectFeedback(1);
      recordGsatAttempt(currentQuestion.id, 'correct');
      setGradeResult({ isPerfect: true, label: '答對了！', tone: 'correct' });
    } else {
      playWrongFeedback();
      recordGsatAttempt(currentQuestion.id, 'wrong');
      setGradeResult({
        isPerfect: false,
        label: `答錯了（你選 (${choiceNum})，正解為 (${currentQuestion.ans})）`,
        tone: 'wrong'
      });
    }
  };

  const handleToggleMulti = (choiceNum: string) => {
    if (gradeResult) return;
    setMultiChoices((prev) =>
      prev.includes(choiceNum) ? prev.filter((x) => x !== choiceNum) : [...prev, choiceNum].sort()
    );
  };

  const handleSubmitMulti = () => {
    if (!currentQuestion || gradeResult || multiChoices.length === 0) return;
    const res = evaluateMultiChoice(multiChoices, currentQuestion.ans);
    if (res.isPerfect) {
      playCorrectFeedback(2);
      recordGsatAttempt(currentQuestion.id, 'correct');
    } else {
      playWrongFeedback();
      recordGsatAttempt(currentQuestion.id, 'wrong');
    }
    setGradeResult(res);
  };

  const handleSubmitFillin = () => {
    if (!currentQuestion || gradeResult) return;
    const expected = currentQuestion.ans
      .split(',')
      .map((s) => normalizeFillinChar(s))
      .filter((s) => s.length > 0);
    const userVals = fillinInputs.map((s) => normalizeFillinChar(s));
    if (userVals.length !== expected.length || userVals.some((v) => v === '')) return;

    const ok =
      expected.length === userVals.length &&
      expected.every((exp, idx) => exp === userVals[idx]);

    if (ok) {
      playCorrectFeedback(2);
      recordGsatAttempt(currentQuestion.id, 'correct');
      setGradeResult({ isPerfect: true, label: '選填全對！', tone: 'correct' });
    } else {
      playWrongFeedback();
      recordGsatAttempt(currentQuestion.id, 'wrong');
      const ansFormatted = getFillinRowLabels(currentQuestion)
        .map((r, i) => `[${r}] ${expected[i] ?? ''}`)
        .join('　');
      setGradeResult({
        isPerfect: false,
        label: `有空格不符，官方正解：${ansFormatted}`,
        tone: 'wrong'
      });
    }
  };

  const handleMarkNonChoice = () => {
    if (!currentQuestion) return;
    recordGsatAttempt(currentQuestion.id, 'viewed');
    setGradeResult({
      isPerfect: true,
      label: '已檢閱非選擇題（請對照題幹要求與下方相關觀念檢核推導步驟）',
      tone: 'info'
    });
  };

  const handleRandomQuestion = () => {
    if (filteredQuestions.length <= 1) return;
    let next = Math.floor(Math.random() * filteredQuestions.length);
    if (next === safeIndex) next = (next + 1) % filteredQuestions.length;
    setCurrentIdx(next);
  };

  const correctAnsSet = new Set(
    (currentQuestion?.ans ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const visibleRelatedConcepts = showAllRelatedConcepts
    ? relatedConcepts
    : relatedConcepts.slice(0, 6);

  const yearSpanLabel =
    bank && bank.years.length > 0
      ? `${bank.years[bank.years.length - 1]}–${bank.years[0]} 年`
      : '83–115 年';
  const totalCountLabel = bank?.totalQuestions ?? 800;
  const fillinRowLabels = getFillinRowLabels(currentQuestion);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet gsat-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              <FileCheck2 size={19} className="icon-indigo" />
              <h3>歷屆學測真題實戰室（{yearSpanLabel}）</h3>
            </div>
            <p className="modal-sub">
              純淨大考中心官方試題與 TikZ 重繪圖・已精熟 {stats.correct} 題・曾錯 {stats.wrong} 題
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="關閉學測真題室">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body gsat-modal-body">
          {/* 篩選列 */}
          <div className="gsat-filter-bar">
            <div className="gsat-filter-selects">
              <select
                className="select-input"
                value={subjFilter}
                onChange={(e) => {
                  setSubjFilter(e.target.value as 'all' | GsatSubject);
                  setCurrentIdx(0);
                }}
              >
                <option value="all">全部考科</option>
                <option value="數A">數A（111–115）</option>
                <option value="數B">數B（111–115）</option>
                <option value="數學">學測數學（83–110・含補考）</option>
              </select>

              <select
                className="select-input"
                value={yearFilter === 'all' ? 'all' : String(yearFilter)}
                onChange={(e) => {
                  setYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value));
                  setCurrentIdx(0);
                }}
              >
                <option value="all">全部年份</option>
                {(bank?.years ?? []).map((y) => (
                  <option key={y} value={String(y)}>
                    {y} 學年度
                  </option>
                ))}
              </select>

              <select
                className="select-input"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as TypeFilter);
                  setCurrentIdx(0);
                }}
              >
                <option value="all">全部題型</option>
                <option value="single">單選題</option>
                <option value="multi">多選題</option>
                <option value="fillin">選填題</option>
                <option value="hybrid">混合題組</option>
              </select>

              <select
                className="select-input"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setCurrentIdx(0);
                }}
              >
                <option value="all">全部狀態</option>
                <option value="todo">尚未答對</option>
                <option value="wrong">曾答錯重練</option>
              </select>
            </div>

            <div className="gsat-mode-switch">
              <button
                type="button"
                className={`mini-tab ${viewMode === 'practice' ? 'active' : ''}`}
                onClick={() => setViewMode('practice')}
              >
                <Swords size={12} />
                <span>實戰刷題</span>
              </button>
              <button
                type="button"
                className={`mini-tab ${viewMode === 'browse' ? 'active' : ''}`}
                onClick={() => setViewMode('browse')}
              >
                <List size={12} />
                <span>總覽 ({filteredQuestions.length})</span>
              </button>
            </div>
          </div>

          {codeFilter && codeFilter.length > 0 && (
            <div className="gsat-code-lock-banner">
              <span>
                🎯 已鎖定觀念課綱：<strong>{codeLabel || codeFilter.join('、')}</strong>（共{' '}
                {filteredQuestions.length} 題）
              </span>
              <button
                type="button"
                className="text-link-btn"
                onClick={() => {
                  setCodeFilter(null);
                  setCodeLabel('');
                  setCurrentIdx(0);
                }}
              >
                顯示全 {totalCountLabel} 題
              </button>
            </div>
          )}

          {loading ? (
            <div className="empty-state">正在動態載入歷屆學測真題（83–115 年・800 題）...</div>
          ) : error ? (
            <div className="empty-state">
              <p>{error}</p>
              <button type="button" className="secondary-btn" onClick={() => void ensureLoaded()}>
                重新載入
              </button>
            </div>
          ) : filteredQuestions.length === 0 ? (
            <div className="empty-state">
              <p>目前篩選條件下沒有符合的學測真題。</p>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setSubjFilter('all');
                  setYearFilter('all');
                  setTypeFilter('all');
                  setStatusFilter('all');
                  setCodeFilter(null);
                  setCodeLabel('');
                }}
              >
                重設篩選條件
              </button>
            </div>
          ) : viewMode === 'browse' ? (
            <div className="gsat-browse-list">
              {filteredQuestions.map((q, idx) => {
                const rec = records[q.id];
                return (
                  <button
                    key={q.id}
                    type="button"
                    className={`gsat-browse-row ${idx === safeIndex ? 'active' : ''}`}
                    onClick={() => {
                      setCurrentIdx(idx);
                      setViewMode('practice');
                    }}
                  >
                    <div className="gsat-browse-left">
                      <span className={`gsat-subj-tag subj-${q.subj}`}>
                        {q.year}
                        {q.makeup ? '補' : ''} {q.subj}・#{q.q}
                      </span>
                      <span className="gsat-type-tag">{q.type}</span>
                      <span className="gsat-browse-kw">{q.kw || q.cat}</span>
                    </div>
                    <div className="gsat-browse-right">
                      {typeof q.P === 'number' && (
                        <span className="gsat-stat-tag">P={q.P}%</span>
                      )}
                      {rec?.status === 'correct' && (
                        <CheckCircle2 size={15} className="icon-green" />
                      )}
                      {rec && rec.wrongCount > 0 && rec.status !== 'correct' && (
                        <XCircle size={15} className="icon-danger" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            currentQuestion && (
              <div className="gsat-practice-stage">
                {/* 題目導覽列 */}
                <div className="gsat-nav-bar">
                  <button
                    type="button"
                    className="ghost-btn compact-btn"
                    disabled={safeIndex <= 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  >
                    <ArrowLeft size={14} />
                    <span>上一題</span>
                  </button>

                  <span className="gsat-nav-counter">
                    第 <strong>{safeIndex + 1}</strong> / {filteredQuestions.length} 題
                  </span>

                  <div className="gsat-nav-right">
                    <button
                      type="button"
                      className="ghost-btn compact-btn"
                      onClick={handleRandomQuestion}
                      disabled={filteredQuestions.length <= 1}
                      title="從目前範圍隨機抽一題"
                    >
                      <Shuffle size={13} />
                      <span>隨機</span>
                    </button>
                    <button
                      type="button"
                      className="ghost-btn compact-btn"
                      disabled={safeIndex >= filteredQuestions.length - 1}
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(filteredQuestions.length - 1, i + 1))
                      }
                    >
                      <span>下一題</span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>

                {/* 試題卡片 */}
                <article className="gsat-question-card">
                  <div className="gsat-preview-meta">
                    <span className={`gsat-subj-tag subj-${currentQuestion.subj}`}>
                      {currentQuestion.year}
                      {currentQuestion.makeup ? ' 補考' : ''} 學測 {currentQuestion.subj}・第{' '}
                      {currentQuestion.q} 題
                    </span>
                    <span className="gsat-type-tag">
                      {currentQuestion.type}
                      {currentQuestion.pts ? `（${currentQuestion.pts} 分）` : ''}
                    </span>
                    {currentQuestion.codes.map((c) => (
                      <span key={c} className="code-chip">
                        {c}
                      </span>
                    ))}
                    {records[currentQuestion.id]?.status === 'correct' && (
                      <span className="gsat-done-pill">✓ 曾答對</span>
                    )}
                  </div>

                  {currentGroup && (
                    <div className="gsat-group-box">
                      <span className="gsat-group-label">題組共同敘述</span>
                      <GsatMathText text={currentGroup.stem} />
                      {currentGroup.fig && (
                        <GsatFigure
                          src={currentGroup.fig}
                          width={currentGroup.figw}
                          alt={`${currentGroup.id} 題組圖`}
                        />
                      )}
                      {currentGroup.after && <GsatMathText text={currentGroup.after} />}
                    </div>
                  )}

                  <div className="gsat-q-stem">
                    <GsatMathText text={currentQuestion.stem} />
                  </div>

                  {currentQuestion.fig && (
                    <GsatFigure
                      src={currentQuestion.fig}
                      width={currentQuestion.figw}
                      alt={`${currentQuestion.id} 試題附圖`}
                    />
                  )}

                  {currentQuestion.after && (
                    <div className="gsat-q-after">
                      <GsatMathText text={currentQuestion.after} />
                    </div>
                  )}

                  {/* 互動答題區：單選 */}
                  {qKind === 'single' && currentQuestion.opts && (
                    <div className="gsat-options-list">
                      {currentQuestion.opts.map((opt, idx) => {
                        const numStr = String(idx + 1);
                        const isPicked = singleChoice === numStr;
                        const isAns = correctAnsSet.has(numStr);
                        let stateClass = '';
                        if (gradeResult) {
                          if (isAns) stateClass = 'correct';
                          else if (isPicked) stateClass = 'wrong';
                        }
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={`gsat-opt-btn ${stateClass}`}
                            disabled={Boolean(gradeResult)}
                            onClick={() => handleSelectSingle(numStr)}
                          >
                            <span className="gsat-opt-num">{OPTION_CIRCLES[idx] ?? `(${numStr})`}</span>
                            <span className="gsat-opt-content">
                              <GsatMathText text={opt} compactFigure />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 互動答題區：多選 */}
                  {qKind === 'multi' && currentQuestion.opts && (
                    <div className="gsat-multi-area">
                      <div className="gsat-multi-hint">
                        多選題：請勾選所有正確選項後點擊「確認交卷」
                      </div>
                      <div className="gsat-options-list">
                        {currentQuestion.opts.map((opt, idx) => {
                          const numStr = String(idx + 1);
                          const isPicked = multiChoices.includes(numStr);
                          const isAns = correctAnsSet.has(numStr);
                          let stateClass = isPicked ? 'selected' : '';
                          if (gradeResult) {
                            if (isAns && isPicked) stateClass = 'correct';
                            else if (isAns && !isPicked) stateClass = 'missed';
                            else if (!isAns && isPicked) stateClass = 'wrong';
                            else stateClass = '';
                          }
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`gsat-opt-btn ${stateClass}`}
                              disabled={Boolean(gradeResult)}
                              onClick={() => handleToggleMulti(numStr)}
                            >
                              <span className="gsat-opt-num">
                                {OPTION_CIRCLES[idx] ?? `(${numStr})`}
                              </span>
                              <span className="gsat-opt-content">
                                <GsatMathText text={opt} compactFigure />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {!gradeResult && (
                        <button
                          type="button"
                          className="primary-btn full-width"
                          disabled={multiChoices.length === 0}
                          onClick={handleSubmitMulti}
                        >
                          確認交卷（已選：{multiChoices.join(', ') || '無'}）
                        </button>
                      )}
                    </div>
                  )}

                  {/* 互動答題區：選填 */}
                  {qKind === 'fillin' && (
                    <div className="gsat-fillin-area">
                      <div className="gsat-multi-hint">
                        選填題：請依題幹編號每格填入 1 個字元（數字 0–9、負號 - 或 ±）
                      </div>
                      <div className="gsat-fillin-grid">
                        {fillinRowLabels.map((rowLabel, idx) => {
                          const expectedParts = currentQuestion.ans
                            .split(',')
                            .map((s) => normalizeFillinChar(s));
                          const val = fillinInputs[idx] ?? '';
                          const cellState = gradeResult
                            ? normalizeFillinChar(val) === expectedParts[idx]
                              ? 'correct'
                              : 'wrong'
                            : '';
                          return (
                            <label key={rowLabel} className={`gsat-fillin-cell ${cellState}`}>
                              <span className="gsat-fillin-label">{rowLabel}</span>
                              <input
                                ref={(el) => {
                                  fillinRefs.current[idx] = el;
                                }}
                                type="text"
                                inputMode="text"
                                maxLength={2}
                                disabled={Boolean(gradeResult)}
                                value={val}
                                onChange={(e) => {
                                  const ch = normalizeFillinChar(e.target.value);
                                  setFillinInputs((prev) => {
                                    const next = [...prev];
                                    next[idx] = ch;
                                    return next;
                                  });
                                  if (ch && idx + 1 < fillinRowLabels.length) {
                                    fillinRefs.current[idx + 1]?.focus();
                                  }
                                }}
                                placeholder="?"
                              />
                            </label>
                          );
                        })}
                      </div>
                      {!gradeResult && (
                        <button
                          type="button"
                          className="primary-btn full-width"
                          disabled={
                            fillinRowLabels.length === 0 ||
                            fillinInputs.length < fillinRowLabels.length ||
                            fillinInputs.some((v) => !v.trim())
                          }
                          onClick={handleSubmitFillin}
                        >
                          送出選填答案
                        </button>
                      )}
                    </div>
                  )}

                  {/* 互動答題區：混合題非選 */}
                  {qKind === 'nonchoice' && !gradeResult && (
                    <button
                      type="button"
                      className="secondary-btn full-width"
                      onClick={handleMarkNonChoice}
                    >
                      手算完成・檢視大考統計與對應觀念
                    </button>
                  )}

                  {/* 交卷回饋與大考中心統計分布 */}
                  {gradeResult && (
                    <div className={`gsat-feedback-box tone-${gradeResult.tone}`}>
                      <div className="gsat-feedback-head">
                        <strong>{gradeResult.label}</strong>
                        {currentQuestion.ans && currentQuestion.ans !== '/' && (
                          <span className="gsat-ans-pill">官方答案：{currentQuestion.ans}</span>
                        )}
                      </div>

                      {typeof currentQuestion.P === 'number' && (
                        <div className="gsat-official-stats">
                          <div className="gsat-stats-head">
                            <BarChart3 size={14} />
                            <span>大考中心官方答題統計</span>
                          </div>
                          <div className="gsat-stats-chips">
                            <span>
                              全體答對率 <strong>{currentQuestion.P}%</strong>
                            </span>
                            {typeof currentQuestion.Ph === 'number' && (
                              <span>
                                高分組 <strong>{currentQuestion.Ph}%</strong>
                              </span>
                            )}
                            {typeof currentQuestion.Pl === 'number' && (
                              <span>
                                低分組 <strong>{currentQuestion.Pl}%</strong>
                              </span>
                            )}
                            {typeof currentQuestion.D === 'number' && (
                              <span>
                                鑑別度 <strong>{currentQuestion.D}</strong>
                              </span>
                            )}
                          </div>

                          {currentQuestion.optStats && currentQuestion.optStats.length > 0 && (
                            <div className="gsat-opt-bars">
                              {currentQuestion.optStats.map((st) => (
                                <div
                                  key={st.k}
                                  className={`gsat-opt-bar-row ${st.ok ? 'is-ok' : ''}`}
                                >
                                  <span className="gob-key">({st.k})</span>
                                  <span className="gob-track">
                                    <span
                                      className="gob-fill"
                                      style={{ width: `${Math.min(100, st.T ?? 0)}%` }}
                                    />
                                  </span>
                                  <span className="gob-pct">{st.T ?? 0}%</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* 對應《死神數學》觀念卡反查連結 */}
                      {relatedConcepts.length > 0 && (
                        <div className="gsat-related-concepts">
                          <div className="gsat-stats-head">
                            <BookOpen size={14} />
                            <span>對應核心觀念卡（點擊直達背誦詳解）</span>
                          </div>
                          <div className="gsat-concept-chips">
                            {visibleRelatedConcepts.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                className="gsat-concept-link"
                                onClick={() => onJumpToConcept(c)}
                              >
                                <span className="gcl-code">{c.id}</span>
                                <span className="gcl-name">
                                  <MathText text={c.name} />
                                </span>
                              </button>
                            ))}
                          </div>
                          {relatedConcepts.length > 6 && (
                            <button
                              type="button"
                              className="text-link-btn"
                              onClick={() => setShowAllRelatedConcepts((v) => !v)}
                            >
                              {showAllRelatedConcepts
                                ? '收起部分觀念'
                                : `顯示全部 ${relatedConcepts.length} 則相關觀念`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
