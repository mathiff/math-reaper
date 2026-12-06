import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Keyboard,
  RotateCcw,
  ShieldAlert,
  Shuffle,
  Star
} from 'lucide-react';
import { BookUnitMeta, ConceptItem, ConceptUserRecord, MasteryLevel } from '../types';
import {
  EXAM_PACKS,
  ExamPackId,
  getAllWeakConcepts,
  getPackConcepts,
  isExamPackId
} from '../data/examPacks';
import {
  playCardFlipFeedback,
  playCorrectFeedback,
  playStarToggleFeedback,
  playWrongFeedback
} from '../utils/soundFeedback';
import {
  computeSrsFromMastery,
  formatSrsBadge,
  getAllDueConcepts,
  getDueConcepts
} from '../utils/srsEngine';
import { MathFormula, MathText } from './MathText';

interface FlashcardViewProps {
  bookId: string;
  concepts: ConceptItem[];
  units: BookUnitMeta[];
  initialScope: string;
  getRecord: (id: string) => ConceptUserRecord;
  onToggleStar: (id: string) => void;
  onSetMastery: (id: string, mastery: MasteryLevel) => void;
}

const SWIPE_COMMIT_PX = 86;
const SWIPE_VELOCITY_COMMIT = 0.55; // px/ms 快速甩卡也能判定
const EXIT_ANIMATION_MS = 190;

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  bookId,
  concepts,
  units,
  initialScope,
  getRecord,
  onToggleStar,
  onSetMastery
}) => {
  const [scope, setScope] = useState<string>(initialScope);
  const [direction, setDirection] = useState<'name-to-def' | 'formula-to-name'>('name-to-def');
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // F05：滑動手勢與飛出動畫狀態
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [exitingDir, setExitingDir] = useState<'left' | 'right' | null>(null);
  const [quickToast, setQuickToast] = useState<string | null>(null);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    lockedAxis: 'none',
    moved: false
  });
  const suppressClickRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setScope(initialScope);
    setIndex(0);
    setFlipped(false);
    setDragX(0);
    setIsDragging(false);
    setExitingDir(null);
  }, [initialScope]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showQuickToast = useCallback((msg: string) => {
    setQuickToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setQuickToast(null);
      toastTimerRef.current = null;
    }, 1100);
  }, []);

  const deck = useMemo(() => {
    let base: ConceptItem[];
    const packId = scope.startsWith('pack-') ? scope.slice(5) : null;
    if (isExamPackId(packId)) {
      base = getPackConcepts(packId as ExamPackId);
    } else if (scope === 'due') {
      base = getAllDueConcepts(getRecord);
    } else if (scope === 'bookDue') {
      base = getDueConcepts(concepts, getRecord);
    } else if (scope === 'allWeak') {
      base = getAllWeakConcepts(getRecord);
    } else {
      base = concepts.filter((c) => {
        if (scope.startsWith('unit-')) {
          const uNum = Number(scope.replace('unit-', ''));
          return c.unitNumber === uNum;
        }
        if (scope === 'starred') return getRecord(c.id).starred;
        if (scope === 'weak') {
          const rec = getRecord(c.id);
          return rec.mastery !== 'mastered';
        }
        return true;
      });
    }

    if (shuffleSeed === 0) return base;
    const copy = [...base];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [concepts, scope, shuffleSeed]);

  const current = deck[index];

  const handleFlip = useCallback(() => {
    if (exitingDir !== null) return;
    setFlipped((f) => !f);
    playCardFlipFeedback();
  }, [exitingDir]);

  const handleGrade = useCallback(
    (mastery: MasteryLevel) => {
      if (!current || exitingDir !== null) return;
      const dir: 'left' | 'right' = mastery === 'mastered' ? 'right' : 'left';
      setExitingDir(dir);
      setIsDragging(false);
      setDragX(0);

      if (mastery === 'mastered') {
        playCorrectFeedback(1);
      } else {
        playWrongFeedback();
      }

      const nextSrs = computeSrsFromMastery(getRecord(current.id), mastery);
      if (mastery === 'mastered') {
        showQuickToast(
          `✓ 已斬獲・${nextSrs.intervalDays} 天後複習（Lv.${nextSrs.srsBox ?? 1}）`
        );
      } else {
        showQuickToast('排回今日待斬・稍後再練');
      }

      const targetId = current.id;
      const deckLen = deck.length;

      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = window.setTimeout(() => {
        onSetMastery(targetId, mastery);
        setFlipped(false);
        setIndex((prev) => (prev + 1 < deckLen ? prev + 1 : 0));
        setExitingDir(null);
        exitTimerRef.current = null;
      }, EXIT_ANIMATION_MS);
    },
    [current, deck.length, exitingDir, getRecord, onSetMastery, showQuickToast]
  );

  const handleToggleCurrentStar = useCallback(() => {
    if (!current) return;
    const nextStarred = !getRecord(current.id).starred;
    onToggleStar(current.id);
    playStarToggleFeedback(nextStarred);
    showQuickToast(nextStarred ? '★ 已加入星號收藏' : '已取消星號收藏');
  }, [current, getRecord, onToggleStar, showQuickToast]);

  const handleShuffle = useCallback(() => {
    setShuffleSeed((s) => s + 1);
    setIndex(0);
    setFlipped(false);
    setDragX(0);
    setExitingDir(null);
    showQuickToast('已重新洗牌');
  }, [showQuickToast]);

  // F05：電腦鍵盤快捷鍵（Space 翻面、← 不熟、→ 已斬獲、S 星號、R 洗牌）
  useEffect(() => {
    if (!current) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // 有任何彈窗開啟時不攔截鍵盤
      if (document.querySelector('.modal-backdrop')) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space' || e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleFlip();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGrade('learning');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleGrade('mastered');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleToggleCurrentStar();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleShuffle();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [current, handleFlip, handleGrade, handleShuffle, handleToggleCurrentStar]);

  // F05：統一 Pointer 觸控／拖曳手勢（支援手機單手左右滑與滑鼠拖曳，不干擾垂直捲動與可橫捲公式）
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (exitingDir !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // 若手指落在可橫向捲動的長公式區塊內，保留原本捲動體驗不搶手勢
    const el = e.target as HTMLElement | null;
    const formulaScroll = el?.closest('.fc-big-formula, .symbol-pill') as HTMLElement | null;
    if (formulaScroll && formulaScroll.scrollWidth > formulaScroll.clientWidth + 4) {
      return;
    }

    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      lockedAxis: 'none',
      moved: false
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (st.pointerId !== e.pointerId || exitingDir !== null) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (st.lockedAxis === 'none') {
      if (absX < 10 && absY < 10) return;
      if (absX > absY * 1.15) {
        st.lockedAxis = 'horizontal';
        st.moved = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // 忽略部分瀏覽器不支援捕獲
        }
      } else {
        st.lockedAxis = 'vertical';
        return;
      }
    }

    if (st.lockedAxis === 'horizontal') {
      // 阻尼限制避免拖出過遠
      const clamped = Math.max(-220, Math.min(220, dx));
      setDragX(clamped);
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = dragStateRef.current;
    if (st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const elapsed = Math.max(16, performance.now() - st.startTime);
    const velocity = Math.abs(dx) / elapsed;
    const wasHorizontal = st.lockedAxis === 'horizontal';

    dragStateRef.current.pointerId = null;
    dragStateRef.current.lockedAxis = 'none';

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略
    }

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);

      if (!cancelled && (Math.abs(dx) >= SWIPE_COMMIT_PX || (Math.abs(dx) >= 48 && velocity >= SWIPE_VELOCITY_COMMIT))) {
        handleGrade(dx > 0 ? 'mastered' : 'learning');
        return;
      }
    }

    setIsDragging(false);
    setDragX(0);
  };

  const handleCardClick = () => {
    if (suppressClickRef.current) return;
    handleFlip();
  };

  // 計算卡片即時位移、旋轉與左右印章透明度
  const swipeRatio = Math.min(1, Math.abs(dragX) / SWIPE_COMMIT_PX);
  const swipeDir: 'left' | 'right' | null =
    exitingDir ?? (dragX > 18 ? 'right' : dragX < -18 ? 'left' : null);

  const cardInlineStyle: React.CSSProperties | undefined =
    exitingDir !== null
      ? {
          transform: `translate3d(${exitingDir === 'right' ? '115%' : '-115%'}, -16px, 0) rotate(${
            exitingDir === 'right' ? 14 : -14
          }deg)`,
          opacity: 0
        }
      : dragX !== 0
        ? {
            transform: `translate3d(${dragX}px, ${-Math.abs(dragX) * 0.04}px, 0) rotate(${
              dragX * 0.048
            }deg)`
          }
        : undefined;

  return (
    <div className="view-container flashcard-view">
      <div className="fc-controls">
        <select
          className="unit-select"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            setIndex(0);
            setFlipped(false);
            setDragX(0);
            setExitingDir(null);
          }}
        >
          <option value="all">全部觀念（{concepts.length}）</option>
          <option value="bookDue">⏰ 本冊今日待斬（SRS）</option>
          {units.map((u) => (
            <option key={u.unitNumber} value={`unit-${u.unitNumber}`}>
              U{String(u.unitNumber).padStart(2, '0')} {u.title}
            </option>
          ))}
          <option value="weak">尚未斬獲</option>
          <option value="starred">★ 星號收藏</option>
          <optgroup label="跨冊大考與遺忘曲線">
            <option value="due">⏰ 今日待斬（全 10 冊 SRS）</option>
            {EXAM_PACKS.map((pack) => (
              <option key={pack.id} value={`pack-${pack.id}`}>
                {pack.label}（{pack.desc}）
              </option>
            ))}
            <option value="allWeak">跨冊總錯題本（全 10 冊）</option>
          </optgroup>
        </select>

        <button
          className="ghost-btn"
          onClick={() => {
            setDirection((d) => (d === 'name-to-def' ? 'formula-to-name' : 'name-to-def'));
            setFlipped(false);
          }}
        >
          <RotateCcw size={14} />
          <span>{direction === 'name-to-def' ? '看名想定義' : '看式猜名稱'}</span>
        </button>

        <button className="ghost-btn" onClick={handleShuffle}>
          <Shuffle size={14} />
          <span>洗牌</span>
        </button>
      </div>

      {!current ? (
        <div className="empty-state">
          <CheckCircle2 size={40} className="icon-green" />
          <p>這個範圍內目前沒有待複習卡片！</p>
          <button className="secondary-btn" onClick={() => setScope('all')}>
            切換回全部觀念
          </button>
        </div>
      ) : (
        <>
          <div className="fc-progress-row">
            <span>
              第 <strong>{index + 1}</strong> / {deck.length} 張
            </span>
            <div className="fc-progress-right">
              {quickToast && <span className="fc-quick-toast">{quickToast}</span>}
              <button
                className={`star-btn ${getRecord(current.id).starred ? 'starred' : ''}`}
                onClick={handleToggleCurrentStar}
                title="切換星號收藏（快捷鍵 S）"
                aria-label="切換星號收藏"
              >
                <Star size={18} fill={getRecord(current.id).starred ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          <div className="fc-swipe-stage">
            <div
              className={`flashcard ${flipped ? 'is-flipped' : ''} ${
                isDragging ? 'is-dragging' : ''
              } ${exitingDir ? 'is-exiting' : ''} ${
                swipeDir === 'right' ? 'swipe-right' : swipeDir === 'left' ? 'swipe-left' : ''
              }`}
              style={cardInlineStyle}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointerDrag(e, false)}
              onPointerCancel={(e) => finishPointerDrag(e, true)}
              onClick={handleCardClick}
            >
              {/* 滑動即時印章回饋 */}
              {swipeDir === 'right' && (
                <div
                  className="fc-swipe-stamp right"
                  style={{ opacity: exitingDir ? 1 : Math.max(0.2, swipeRatio) }}
                >
                  <CheckCircle2 size={16} />
                  <span>已斬獲</span>
                </div>
              )}
              {swipeDir === 'left' && (
                <div
                  className="fc-swipe-stamp left"
                  style={{ opacity: exitingDir ? 1 : Math.max(0.2, swipeRatio) }}
                >
                  <Flame size={16} />
                  <span>不熟，再練</span>
                </div>
              )}

              {!flipped ? (
                <div className="fc-face fc-front">
                  <div className="fc-badges">
                    <span className={`cat-badge cat-${current.category}`}>{current.category}</span>
                    <span className="unit-mini-tag">
                      {current.bookId !== bookId ? `${current.book}・` : ''}U
                      {String(current.unitNumber).padStart(2, '0')} {current.unitTitle}
                    </span>
                    {(() => {
                      const badge = formatSrsBadge(getRecord(current.id));
                      return badge.tone !== 'none' ? (
                        <span className={`srs-pill tone-${badge.tone}`}>{badge.label}</span>
                      ) : null;
                    })()}
                  </div>

                  {direction === 'name-to-def' ? (
                    <div className="fc-prompt-center">
                      <h2 className="fc-big-title">
                        <MathText text={current.name} />
                      </h2>
                      <p className="fc-sub-en">{current.enName}</p>
                      <p className="fc-hint">請在腦中默背定義、公式與適用前提條件</p>
                    </div>
                  ) : (
                    <div className="fc-prompt-center">
                      <div className="fc-big-formula">
                        <MathFormula latex={current.symbol} displayMode />
                      </div>
                      <p className="fc-hint">這是哪一個定義、定理或性質？</p>
                    </div>
                  )}

                  <span className="tap-cue">點擊翻面檢核・左右滑動快刷評分</span>
                </div>
              ) : (
                <div className="fc-face fc-back">
                  <div className="fc-back-head">
                    <h3>
                      <MathText text={current.name} />
                    </h3>
                    <div className="symbol-pill">
                      <MathFormula latex={current.symbol} />
                    </div>
                  </div>

                  <div className="fc-back-section">
                    <div className="detail-label">嚴謹敘述</div>
                    <p>
                      <MathText text={current.statement} />
                    </p>
                  </div>

                  <div className="detail-box condition-box compact">
                    <div className="detail-label">
                      <ShieldAlert size={14} />
                      <span>適用前提</span>
                    </div>
                    <p>
                      <MathText text={current.conditions} />
                    </p>
                  </div>

                  <div className="detail-box pitfall-box compact">
                    <div className="detail-label">
                      <AlertTriangle size={14} />
                      <span>死神陷阱</span>
                    </div>
                    <p>
                      <MathText text={current.pitfall} />
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="fc-grade-bar">
            <button
              className="grade-btn danger"
              onClick={() => handleGrade('learning')}
            >
              <Flame size={17} />
              <span>不熟，再練</span>
              <kbd className="fc-kbd">←</kbd>
            </button>
            <button
              className="grade-btn success"
              onClick={() => handleGrade('mastered')}
            >
              <CheckCircle2 size={17} />
              <span>已斬獲！</span>
              <kbd className="fc-kbd">→</kbd>
            </button>
          </div>

          <div className="fc-shortcut-hint" aria-label="操作提示">
            <span className="fc-hint-mobile">👈 左滑「不熟」・點擊翻面・右滑「已斬獲」👉</span>
            <span className="fc-hint-desktop">
              <Keyboard size={13} />
              <span>
                <kbd>Space</kbd> 翻面 · <kbd>←</kbd> 不熟 · <kbd>→</kbd> 已斬獲 · <kbd>S</kbd> 星號 ·{' '}
                <kbd>R</kbd> 洗牌（亦支援滑鼠左右拖曳）
              </span>
            </span>
          </div>
        </>
      )}
    </div>
  );
};
