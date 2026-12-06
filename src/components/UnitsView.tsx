import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  Flame,
  Info,
  Lock,
  Printer,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  Swords,
  X
} from 'lucide-react';
import { allConcepts, READY_BOOKS, ReadyBookBundle } from '../data/books';
import {
  EXAM_PACKS,
  ExamPackId,
  getAllWeakConcepts,
  getPackConcepts
} from '../data/examPacks';
import {
  ConceptUserRecord,
  CurriculumData,
  GsatPracticePreset,
  ReadyBookId,
  StudyStore
} from '../types';
import { ExportLaunchPreset } from '../utils/exportBuilder';
import { PwaStatus } from '../hooks/usePwaStatus';
import {
  getAllDueConcepts,
  getDueConcepts,
  getStreakStatus,
  getUpcomingDueCounts
} from '../utils/srsEngine';

interface UnitsViewProps {
  activeBook: ReadyBookBundle;
  curriculum: CurriculumData;
  studyStore: StudyStore;
  pwa: PwaStatus;
  getRecord: (id: string) => ConceptUserRecord;
  totalQuizAnswered: number;
  totalQuizCorrect: number;
  onOpenUnitList: (unitNumber: number | 'all') => void;
  onStartUnitQuiz: (scope: string) => void;
  onStartUnitFlashcard: (unitNumber: number | 'all') => void;
  onShareUnit: (unitNumber: number) => void;
  onSelectBook: (bookId: ReadyBookId) => void;
  onStartPackQuiz: (target: ExamPackId | 'allWeak') => void;
  onStartPackFlashcard: (scope: string) => void;
  onOpenExport: (preset?: ExportLaunchPreset) => void;
  onStartDueQuiz: (scope: 'due' | 'bookDue') => void;
  onStartDueFlashcard: (scope: 'due' | 'bookDue') => void;
  onOpenDueList: () => void;
  onOpenGsatPractice: (preset?: GsatPracticePreset) => void;
}

export const UnitsView: React.FC<UnitsViewProps> = ({
  activeBook,
  curriculum,
  studyStore,
  pwa,
  getRecord,
  totalQuizAnswered,
  totalQuizCorrect,
  onOpenUnitList,
  onStartUnitQuiz,
  onStartUnitFlashcard,
  onShareUnit,
  onSelectBook,
  onStartPackQuiz,
  onStartPackFlashcard,
  onOpenExport,
  onStartDueQuiz,
  onStartDueFlashcard,
  onOpenDueList,
  onOpenGsatPractice
}) => {
  const [showCurriculumModal, setShowCurriculumModal] = useState(false);
  const [installHintDismissed, setInstallHintDismissed] = useState(false);

  const concepts = activeBook.concepts;
  const totalCount = concepts.length;
  const masteredCount = concepts.filter((c) => getRecord(c.id).mastery === 'mastered').length;
  const learningCount = concepts.filter(
    (c) => getRecord(c.id).mastery === 'learning' || getRecord(c.id).wrongCount > 0
  ).length;
  const starredCount = concepts.filter((c) => getRecord(c.id).starred).length;
  const masteryPct = totalCount ? Math.round((masteredCount / totalCount) * 100) : 0;
  const accuracyPct = totalQuizAnswered
    ? Math.round((totalQuizCorrect / totalQuizAnswered) * 100)
    : 0;

  const overallMastered = allConcepts.filter(
    (c) => getRecord(c.id).mastery === 'mastered'
  ).length;
  const overallPct = allConcepts.length
    ? Math.round((overallMastered / allConcepts.length) * 100)
    : 0;
  const allWeakCount = getAllWeakConcepts(getRecord).length;
  const allDueConcepts = useMemo(() => getAllDueConcepts(getRecord), [getRecord]);
  const bookDueConcepts = useMemo(
    () => getDueConcepts(concepts, getRecord),
    [concepts, getRecord]
  );
  const upcomingDue = useMemo(
    () => getUpcomingDueCounts(allConcepts, getRecord),
    [getRecord]
  );
  const streak = useMemo(() => getStreakStatus(studyStore), [studyStore]);
  const dailyPct = Math.min(100, Math.round((streak.dailyReviewedCount / streak.dailyGoal) * 100));

  const activeBookCurriculumEntries = useMemo(() => {
    const codeSet = new Set<string>();
    activeBook.units.forEach((u) => u.codes.forEach((code) => codeSet.add(code)));
    return Array.from(codeSet)
      .filter((code) => Boolean(curriculum.curriculumItems[code]))
      .map((code) => [code, curriculum.curriculumItems[code]] as const);
  }, [activeBook, curriculum]);

  return (
    <div className="view-container">
      {/* 總覽儀表板 */}
      <section className="hero-card">
        <div className="hero-top">
          <div>
            <span className="eyebrow">108 課綱・{activeBook.gradeLabel}</span>
            <h2 className="hero-title">{activeBook.title} 收割進度</h2>
          </div>
          <div className="hero-top-actions">
            <button
              className="ghost-btn"
              onClick={() =>
                onOpenExport({
                  scopeKind: 'units',
                  bookId: activeBook.id
                })
              }
              title="列印 A4 小考卷或匯出 Obsidian Markdown 複習單"
            >
              <Printer size={15} />
              <span>印卷／MD</span>
            </button>
            <button
              className="ghost-btn"
              onClick={() => setShowCurriculumModal(true)}
              title="查看 108 課綱對照表"
            >
              <Info size={16} />
              <span>課綱</span>
            </button>
          </div>
        </div>

        <div className="progress-bar-wrap">
          <div className="progress-meta">
            <span>
              本冊已斬獲 <strong>{masteredCount}</strong> / {totalCount} 則觀念
            </span>
            <span className="pct-badge">{masteryPct}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${masteryPct}%` }} />
          </div>
        </div>

        <div className="stats-grid">
          <button className="stat-box" onClick={() => onOpenUnitList('all')}>
            <CheckCircle2 size={18} className="icon-green" />
            <div className="stat-val">{masteredCount}</div>
            <div className="stat-lbl">已斬獲</div>
          </button>
          <button
            className="stat-box"
            onClick={() => onStartUnitQuiz('weak')}
            disabled={learningCount === 0}
          >
            <Flame size={18} className="icon-red" />
            <div className="stat-val">{learningCount}</div>
            <div className="stat-lbl">不熟／錯題</div>
          </button>
          <button
            className="stat-box"
            onClick={() => onStartUnitQuiz('starred')}
            disabled={starredCount === 0}
          >
            <Star size={18} className="icon-amber" />
            <div className="stat-val">{starredCount}</div>
            <div className="stat-lbl">星號收藏</div>
          </button>
          <div className="stat-box static">
            <Swords size={18} className="icon-indigo" />
            <div className="stat-val">{totalQuizAnswered > 0 ? `${accuracyPct}%` : '--'}</div>
            <div className="stat-lbl">累計勝率</div>
          </div>
        </div>

        <div className="hero-actions">
          <button className="primary-btn" onClick={() => onStartUnitQuiz('all')}>
            <Swords size={17} />
            <span>全冊死神試煉</span>
          </button>
          <button className="secondary-btn" onClick={() => onStartUnitFlashcard('all')}>
            <Sparkles size={17} />
            <span>隨機閃卡快刷</span>
          </button>
        </div>
      </section>

      {/* F07：每日連勝打卡 ＋ SRS 遺忘曲線今日待斬 */}
      <section className="srs-hub-grid" aria-label="每日連勝與今日待斬複習">
        <div className={`srs-card streak-card ${streak.studiedToday ? 'checked' : ''}`}>
          <div className="srs-card-top">
            <span className="srs-kicker">
              <Flame size={14} className={streak.studiedToday ? 'icon-amber' : 'muted-icon'} />
              <span>每日連勝打卡</span>
            </span>
            <span
              className={`srs-status-chip ${
                streak.studiedToday ? 'done' : streak.needsTodayCheckIn ? 'warn' : 'idle'
              }`}
            >
              {streak.studiedToday
                ? '今日已打卡 ✓'
                : streak.needsTodayCheckIn
                  ? '今日練 1 則續命'
                  : '等待今日起跑'}
            </span>
          </div>
          <div className="streak-main-row">
            <div className="streak-big-num">
              <strong>{streak.currentStreak}</strong>
              <span>天連續收割</span>
            </div>
            <div className="streak-best">歷史最長：{streak.bestStreak} 天</div>
          </div>
          <div className="daily-goal-wrap">
            <div className="daily-goal-meta">
              <span>今日已練 {streak.dailyReviewedCount} 則</span>
              <span>目標 {streak.dailyGoal} 則</span>
            </div>
            <div className="mini-progress-track">
              <div className="mini-progress-fill streak-fill" style={{ width: `${dailyPct}%` }} />
            </div>
          </div>
        </div>

        <div className={`srs-card due-card ${allDueConcepts.length > 0 ? 'has-due' : 'cleared'}`}>
          <div className="srs-card-top">
            <span className="srs-kicker">
              <CalendarClock
                size={14}
                className={allDueConcepts.length > 0 ? 'icon-red' : 'icon-green'}
              />
              <span>遺忘曲線・今日待斬</span>
            </span>
            <span className="srs-curve-hint">1→3→7→14→30 天</span>
          </div>

          <div className="due-main-row">
            {allDueConcepts.length > 0 ? (
              <>
                <div className="due-big-num">
                  <strong>{allDueConcepts.length}</strong>
                  <span>則觀念到期</span>
                </div>
                <span className="due-sub-note">
                  含本冊 {bookDueConcepts.length} 則・明天預計 {upcomingDue.tomorrowCount} 則
                </span>
              </>
            ) : (
              <>
                <div className="due-cleared-title">
                  <CheckCircle2 size={18} className="icon-green" />
                  <strong>今日待斬已清空！</strong>
                </div>
                <span className="due-sub-note">
                  明天到期 {upcomingDue.tomorrowCount} 則・未來 7 天共 {upcomingDue.weekCount} 則
                </span>
              </>
            )}
          </div>

          <div className="due-actions">
            <button
              type="button"
              className="chip-action accent"
              disabled={allDueConcepts.length === 0}
              onClick={() => onStartDueQuiz('due')}
            >
              <Swords size={13} />
              <span>今日待斬測驗</span>
            </button>
            <button
              type="button"
              className="chip-action"
              disabled={allDueConcepts.length === 0}
              onClick={() => onStartDueFlashcard('due')}
            >
              <Sparkles size={13} />
              <span>待斬閃卡</span>
            </button>
            <button
              type="button"
              className="chip-action"
              disabled={bookDueConcepts.length === 0}
              onClick={onOpenDueList}
              title="於背誦清單檢視本冊今日到期觀念"
            >
              <BookOpen size={13} />
              <span>本冊清單 ({bookDueConcepts.length})</span>
            </button>
            <button
              type="button"
              className="chip-action"
              disabled={allDueConcepts.length === 0}
              onClick={() =>
                onOpenExport({
                  scopeKind: 'due',
                  bookId: activeBook.id
                })
              }
              title="將今日到期觀念印成 A4 小考卷或匯出 Obsidian Markdown"
            >
              <Printer size={13} />
              <span>印卷</span>
            </button>
          </div>
        </div>
      </section>

      {/* 目前冊別單元清單 */}
      <section className="section-block">
        <div className="section-header">
          <div>
            <h3>{activeBook.title}</h3>
            <p className="section-sub">{activeBook.gradeLabel}</p>
          </div>
          <span className="pill pill-active">
            已開放 {activeBook.units.filter((u) => u.ready).length} / {activeBook.units.length} 單元
          </span>
        </div>

        <div className="unit-list">
          {activeBook.units.map((unit) => {
            const unitConcepts = concepts.filter((c) => c.unitNumber === unit.unitNumber);
            const unitMastered = unitConcepts.filter(
              (c) => getRecord(c.id).mastery === 'mastered'
            ).length;
            const unitPct = unitConcepts.length
              ? Math.round((unitMastered / unitConcepts.length) * 100)
              : 0;

            if (!unit.ready) {
              return (
                <div key={unit.unitNumber} className="unit-card locked">
                  <div className="unit-card-main">
                    <div className="unit-num locked">U{String(unit.unitNumber).padStart(2, '0')}</div>
                    <div className="unit-info">
                      <div className="unit-title-row">
                        <span className="unit-name">{unit.title}</span>
                        <Lock size={14} className="muted-icon" />
                      </div>
                      <div className="unit-codes">
                        {unit.codes.map((code) => (
                          <span key={code} className="code-chip muted">
                            {code}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span className="locked-tag">待匯入</span>
                </div>
              );
            }

            return (
              <div key={unit.unitNumber} className="unit-card ready">
                <div
                  className="unit-card-main clickable"
                  onClick={() => onOpenUnitList(unit.unitNumber)}
                >
                  <div className="unit-num">U{String(unit.unitNumber).padStart(2, '0')}</div>
                  <div className="unit-info">
                    <div className="unit-title-row">
                      <span className="unit-name">{unit.title}</span>
                      <span className="unit-count">{unitConcepts.length} 則觀念</span>
                    </div>
                    <div className="unit-codes">
                      {unit.codes.map((code) => (
                        <span key={code} className="code-chip">
                          {code}
                        </span>
                      ))}
                    </div>
                    <div className="mini-progress-track">
                      <div className="mini-progress-fill" style={{ width: `${unitPct}%` }} />
                    </div>
                  </div>
                  <ChevronRight size={18} className="muted-icon" />
                </div>

                <div className="unit-card-actions">
                  <button
                    className="chip-action"
                    onClick={() => onOpenUnitList(unit.unitNumber)}
                  >
                    <BookOpen size={14} />
                    <span>背誦清單</span>
                  </button>
                  <button
                    className="chip-action"
                    onClick={() => onStartUnitFlashcard(unit.unitNumber)}
                  >
                    <Sparkles size={14} />
                    <span>閃卡</span>
                  </button>
                  <button
                    className="chip-action accent"
                    onClick={() => onStartUnitQuiz(`unit-${unit.unitNumber}`)}
                  >
                    <Swords size={14} />
                    <span>單元測驗</span>
                  </button>
                  <button
                    className="chip-action share-unit-btn"
                    onClick={() => onShareUnit(unit.unitNumber)}
                    title="分享此單元連結與 QR Code"
                    aria-label={`分享 U${String(unit.unitNumber).padStart(2, '0')} 連結與 QR Code`}
                  >
                    <Share2 size={14} />
                    <span>分享</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 全 10 冊收割總覽與跨冊大考 */}
      <section className="section-block">
        <div className="section-header">
          <div>
            <h3>全 10 冊收割總覽</h3>
            <p className="section-sub">
              共 {allConcepts.length} 則觀念・已斬獲 {overallMastered} 則（{overallPct}%）
            </p>
          </div>
        </div>

        <div className="pack-dash-grid">
          {EXAM_PACKS.map((pack) => {
            const list = getPackConcepts(pack.id);
            const done = list.filter((c) => getRecord(c.id).mastery === 'mastered').length;
            const pct = list.length ? Math.round((done / list.length) * 100) : 0;
            return (
              <div key={pack.id} className="pack-dash-card">
                <div className="pack-dash-top">
                  <strong>{pack.label}</strong>
                  <span className="pct-badge">{pct}%</span>
                </div>
                <span className="roadmap-meta">
                  {pack.desc}・{done}/{list.length} 則
                </span>
                <div className="mini-progress-track">
                  <div className="mini-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="pack-dash-actions">
                  <button className="chip-action accent" onClick={() => onStartPackQuiz(pack.id)}>
                    <Swords size={13} />
                    <span>大考抽考</span>
                  </button>
                  <button
                    className="chip-action"
                    onClick={() => onStartPackFlashcard(`pack-${pack.id}`)}
                  >
                    <Sparkles size={13} />
                    <span>閃卡</span>
                  </button>
                </div>
              </div>
            );
          })}
          <div className="pack-dash-card gsat-dash-card">
            <div className="pack-dash-top">
              <strong>📜 歷屆學測真題實戰</strong>
              <span className="pct-badge">420 題</span>
            </div>
            <span className="roadmap-meta">
              100–115 年數 A／數 B／學測數學・純淨 TikZ 圖＋官方答對率
            </span>
            <div className="pack-dash-actions">
              <button
                className="chip-action accent"
                onClick={() => onOpenGsatPractice({ subj: '數A' })}
              >
                <FileCheck2 size={13} />
                <span>數 A 真題</span>
              </button>
              <button
                className="chip-action"
                onClick={() => onOpenGsatPractice({ subj: '數B' })}
              >
                <FileCheck2 size={13} />
                <span>數 B 真題</span>
              </button>
              <button
                className="chip-action"
                onClick={() => onOpenGsatPractice({ subj: 'all' })}
              >
                <Swords size={13} />
                <span>全 16 年</span>
              </button>
            </div>
          </div>

          <div className="pack-dash-card danger">
            <div className="pack-dash-top">
              <strong>跨冊總錯題本</strong>
              <span className="wrong-tag">{allWeakCount} 則</span>
            </div>
            <span className="roadmap-meta">全 10 冊所有「不熟／曾答錯」觀念一次狙擊</span>
            <div className="pack-dash-actions">
              <button
                className="chip-action accent"
                disabled={allWeakCount === 0}
                onClick={() => onStartPackQuiz('allWeak')}
              >
                <Flame size={13} />
                <span>錯題重練</span>
              </button>
              <button
                className="chip-action"
                disabled={allWeakCount === 0}
                onClick={() => onStartPackFlashcard('allWeak')}
              >
                <Sparkles size={13} />
                <span>閃卡</span>
              </button>
              <button
                className="chip-action"
                disabled={allWeakCount === 0}
                onClick={() =>
                  onOpenExport({
                    scopeKind: 'allWeak',
                    bookId: activeBook.id
                  })
                }
                title="匯出跨冊總錯題本為 A4 小考卷或 Obsidian Markdown"
              >
                <Printer size={13} />
                <span>印卷／MD</span>
              </button>
            </div>
          </div>
        </div>

        <div className="book-dash-list">
          {READY_BOOKS.map((book) => {
            const done = book.concepts.filter(
              (c) => getRecord(c.id).mastery === 'mastered'
            ).length;
            const pct = book.concepts.length
              ? Math.round((done / book.concepts.length) * 100)
              : 0;
            const isActive = book.id === activeBook.id;
            return (
              <button
                key={book.id}
                type="button"
                className={`book-dash-row ${isActive ? 'active' : ''}`}
                onClick={() => onSelectBook(book.id)}
                title={`切換至 ${book.title}`}
              >
                <span className="book-dash-name">{book.shortTitle}</span>
                <span className="book-dash-bar">
                  <span className="mini-progress-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="book-dash-pct">
                  {done}/{book.concepts.length}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* F08：離線 PWA 主畫面安裝快捷引導（已安裝為獨立 App 或手動關閉時自動隱藏） */}
      {!pwa.isStandalone &&
        !installHintDismissed &&
        (pwa.canInstallPrompt || pwa.isIosSafari) && (
          <section className="pwa-home-card" aria-label="安裝離線主畫面 App">
            <div className="pwa-home-left">
              <div className="pwa-home-icon">
                <Smartphone size={18} />
              </div>
              <div className="pwa-home-text">
                <strong>安裝為離線主畫面 App（斷網也能刷全 10 冊）</strong>
                <span>
                  {pwa.canInstallPrompt
                    ? '一鍵建立專屬桌面圖示，捷運、通勤與無網路教室皆可秒開刷題。'
                    : '點 Safari 底部「分享」→「加入主畫面」，即成專屬離線 App。'}
                </span>
              </div>
            </div>
            <div className="pwa-home-actions">
              {pwa.canInstallPrompt && (
                <button
                  type="button"
                  className="primary-btn compact"
                  onClick={() => void pwa.promptInstall()}
                >
                  立即安裝
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={() => setInstallHintDismissed(true)}
                aria-label="暫時隱藏安裝提示"
                title="暫時隱藏"
              >
                <X size={15} />
              </button>
            </div>
          </section>
        )}

      {/* 108 課綱條目檢視彈窗 */}
      {showCurriculumModal && (
        <div className="modal-backdrop" onClick={() => setShowCurriculumModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{activeBook.title}｜108 課綱對照</h3>
                <p className="modal-sub">本冊所有單元對應之 108 課綱學習內容與表現</p>
              </div>
              <button className="icon-btn" onClick={() => setShowCurriculumModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              {activeBookCurriculumEntries.map(([code, meta]) => (
                <div key={code} className="curriculum-row">
                  <div className="curriculum-code-row">
                    <span className="code-chip large">{code}</span>
                    <strong>{meta.title}</strong>
                    <span className="perf-tag">表現：{meta.performance.join(', ')}</span>
                  </div>
                  <p className="curriculum-desc">{meta.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
