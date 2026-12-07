import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileCheck2,
  Flame,
  Info,
  Layers,
  Lock,
  Printer,
  Share2,
  Smartphone,
  Sparkles,
  Swords,
  Trophy,
  X,
  Zap
} from 'lucide-react';
import { allConcepts, ReadyBookBundle } from '../data/books';
import { ExamPackId, getAllWeakConcepts } from '../data/examPacks';
import {
  ConceptUserRecord,
  CurriculumData,
  GsatPracticePreset,
  ReadyBookId,
  StudyStore,
  UserCompetitiveMeta
} from '../types';
import { ExportLaunchPreset } from '../utils/exportBuilder';
import { PwaStatus } from '../hooks/usePwaStatus';
import { getRankTierMeta, INITIAL_ELO } from '../utils/rankedElo';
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
  competitive?: UserCompetitiveMeta | null;
  isSignedIn: boolean;
  getRecord: (id: string) => ConceptUserRecord;
  totalQuizAnswered: number;
  totalQuizCorrect: number;
  onOpenUnitList: (unitNumber: number | 'all') => void;
  onStartUnitQuiz: (scope: string) => void;
  onStartUnitFlashcard: (unitNumber: number | 'all') => void;
  onShareUnit: (unitNumber: number) => void;
  onSelectBook: (bookId: ReadyBookId) => void;
  onStartPackQuiz: (target: ExamPackId | 'allWeak') => void;
  onStartMultiQuiz: () => void;
  onStartPackFlashcard: (scope: string) => void;
  onOpenExport: (preset?: ExportLaunchPreset) => void;
  onStartDueQuiz: (scope: 'due' | 'bookDue') => void;
  onStartDueFlashcard: (scope: 'due' | 'bookDue') => void;
  onOpenDueList: () => void;
  onOpenGsatPractice: (preset?: GsatPracticePreset) => void;
  onOpenBattle: (tab?: 'join' | 'create' | 'ranked') => void;
  onOpenBookPicker: () => void;
}

export const UnitsView: React.FC<UnitsViewProps> = ({
  activeBook,
  curriculum,
  studyStore,
  pwa,
  competitive,
  isSignedIn,
  getRecord,
  totalQuizAnswered,
  totalQuizCorrect,
  onOpenUnitList,
  onStartUnitQuiz,
  onStartUnitFlashcard,
  onShareUnit,
  onStartPackQuiz,
  onStartMultiQuiz,
  onOpenExport,
  onStartDueQuiz,
  onStartDueFlashcard,
  onOpenDueList,
  onOpenGsatPractice,
  onOpenBattle,
  onOpenBookPicker
}) => {
  const [showCurriculumModal, setShowCurriculumModal] = useState(false);
  const [showStreakDetail, setShowStreakDetail] = useState(false);
  const [showUnitsList, setShowUnitsList] = useState(false);
  const [expandedUnitNum, setExpandedUnitNum] = useState<number | null>(null);
  const [installHintDismissed, setInstallHintDismissed] = useState(false);

  const concepts = activeBook.concepts;
  const totalCount = concepts.length;
  const masteredCount = concepts.filter((c) => getRecord(c.id).mastery === 'mastered').length;
  const masteryPct = totalCount ? Math.round((masteredCount / totalCount) * 100) : 0;
  const accuracyPct = totalQuizAnswered
    ? Math.round((totalQuizCorrect / totalQuizAnswered) * 100)
    : null;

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

  const currentElo = competitive?.eloRating ?? INITIAL_ELO;
  const rankMeta = getRankTierMeta(competitive?.rankTier ?? currentElo);

  const activeBookCurriculumEntries = useMemo(() => {
    const codeSet = new Set<string>();
    activeBook.units.forEach((u) => u.codes.forEach((code) => codeSet.add(code)));
    return Array.from(codeSet)
      .filter((code) => Boolean(curriculum.curriculumItems[code]))
      .map((code) => [code, curriculum.curriculumItems[code]] as const);
  }, [activeBook, curriculum]);

  return (
    <div className="view-container home-view">
      {/* 1. 精簡頂部狀態列：連勝打卡 ＋ 目前練習冊別切換 */}
      <section className="home-status-strip" aria-label="學習狀態與冊別切換">
        <button
          type="button"
          className={`home-streak-pill ${streak.studiedToday ? 'checked' : ''}`}
          onClick={() => setShowStreakDetail((v) => !v)}
          aria-expanded={showStreakDetail}
          title="檢視每日連勝與遺忘曲線排程"
        >
          <Flame size={15} className={streak.studiedToday ? 'icon-amber' : 'muted-icon'} />
          <span className="hsp-num">{streak.currentStreak} 天</span>
          <span className="hsp-sep">・</span>
          <span className="hsp-sub">
            今日 {streak.dailyReviewedCount}/{streak.dailyGoal}
          </span>
        </button>

        <button
          type="button"
          className="home-book-pill"
          onClick={onOpenBookPicker}
          title="切換高中數學冊別或檢視全 10 冊總進度"
        >
          <BookOpen size={14} className="icon-red" />
          <span className="hbp-title">{activeBook.title}</span>
          <span className="hbp-pct">{masteryPct}%</span>
          <ChevronDown size={14} className="muted-icon" />
        </button>
      </section>

      {/* 點擊連勝膠囊時展開：每日目標與 SRS 詳情 */}
      {showStreakDetail && (
        <section className="home-streak-drawer" aria-label="每日連勝與記憶曲線細節">
          <div className="hsd-top">
            <div>
              <strong>
                {streak.studiedToday
                  ? '今日已完成打卡 ✓'
                  : streak.needsTodayCheckIn
                    ? '今日練 1 則即可延續連勝！'
                    : '開始今天的第一則觀念吧'}
              </strong>
              <span className="hsd-meta">
                歷史最長連勝 {streak.bestStreak} 天
                {accuracyPct !== null ? `・累計勝率 ${accuracyPct}%` : ''}
              </span>
            </div>
            <button
              type="button"
              className="mini-icon-btn"
              onClick={() => setShowStreakDetail(false)}
              aria-label="收合連勝詳情"
            >
              <X size={14} />
            </button>
          </div>
          <div className="mini-progress-track">
            <div className="mini-progress-fill streak-fill" style={{ width: `${dailyPct}%` }} />
          </div>
          <div className="hsd-srs-row">
            <span>
              <CalendarClock size={13} className="muted-icon" /> 遺忘曲線：明天預計{' '}
              <strong>{upcomingDue.tomorrowCount}</strong> 則・7 天內{' '}
              <strong>{upcomingDue.weekCount}</strong> 則
            </span>
            {allDueConcepts.length > 0 && (
              <div className="hsd-srs-actions">
                <button
                  type="button"
                  className="chip-action"
                  onClick={() => onStartDueFlashcard('due')}
                >
                  待斬閃卡
                </button>
                {bookDueConcepts.length > 0 && (
                  <button type="button" className="chip-action" onClick={onOpenDueList}>
                    本冊待斬 ({bookDueConcepts.length})
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 2. 主打特訓區：一眼聚焦最重要入口 */}
      <section className="home-core-section" aria-label="主要學習入口">
        {/* 主推大卡：全冊練習 */}
        <div className="home-hero-card">
          <button
            type="button"
            className="home-hero-main"
            onClick={() => onStartUnitQuiz('all')}
          >
            <div className="hhm-top">
              <span className="hhm-kicker">
                <Swords size={14} />
                <span>{activeBook.shortTitle}</span>
              </span>
              <span className="hhm-arrow">
                <ArrowRight size={18} />
              </span>
            </div>
            <h2 className="hhm-title">全冊死神試煉</h2>
            <p className="hhm-desc">
              本冊已斬獲 <strong>{masteredCount}</strong> / {totalCount} 則觀念（{masteryPct}%）
            </p>
            <div className="progress-track thin">
              <div className="progress-fill" style={{ width: `${masteryPct}%` }} />
            </div>
          </button>

          {/* 有 SRS 到期題時，直接在主卡下方提供一鍵複習條 */}
          {allDueConcepts.length > 0 ? (
            <button
              type="button"
              className="home-due-bar"
              onClick={() => onStartDueQuiz('due')}
            >
              <span className="hdb-left">
                <CalendarClock size={15} className="icon-amber" />
                <span>
                  遺忘曲線・今日待斬 <strong>{allDueConcepts.length}</strong> 則到期
                </span>
              </span>
              <span className="hdb-cta">
                立即複習 <ChevronRight size={14} />
              </span>
            </button>
          ) : (
            <div className="home-due-bar cleared">
              <span className="hdb-left">
                <CheckCircle2 size={14} className="icon-green" />
                <span>今日待斬已清空・明天預計 {upcomingDue.tomorrowCount} 則</span>
              </span>
            </div>
          )}
        </div>

        {/* 雙欄主打：排位賽 ＋ 歷屆學測真題 */}
        <div className="home-featured-grid">
          <button
            type="button"
            className="home-feature-card ranked"
            onClick={() => onOpenBattle('ranked')}
          >
            <div className="hfc-head">
              <span className="hfc-icon ranked">
                <Trophy size={18} />
              </span>
              <ChevronRight size={16} className="muted-icon" />
            </div>
            <strong>段位排位賽</strong>
            <span className="hfc-sub">
              {isSignedIn
                ? `${rankMeta.emoji} ${rankMeta.shortLabel}・${currentElo} 分`
                : 'Elo 五階積分對決'}
            </span>
          </button>

          <button
            type="button"
            className="home-feature-card gsat"
            onClick={() => onOpenGsatPractice({ subj: 'all' })}
          >
            <div className="hfc-head">
              <span className="hfc-icon gsat">
                <FileCheck2 size={18} />
              </span>
              <ChevronRight size={16} className="muted-icon" />
            </div>
            <strong>歷屆學測真題</strong>
            <span className="hfc-sub">100–115 年・420 題</span>
          </button>
        </div>

        {/* 雙欄輕量快刷：閃卡快刷 ＋ 跨冊總錯題 */}
        <div className="home-quick-grid">
          <button
            type="button"
            className="home-quick-card"
            onClick={() => onStartUnitFlashcard('all')}
          >
            <Sparkles size={17} className="icon-indigo" />
            <div className="hqc-text">
              <strong>閃卡快刷</strong>
              <span>單手滑卡記憶</span>
            </div>
          </button>

          <button
            type="button"
            className="home-quick-card"
            onClick={() =>
              allWeakCount > 0 ? onStartPackQuiz('allWeak') : onStartUnitQuiz('starred')
            }
          >
            <Flame size={17} className="icon-red" />
            <div className="hqc-text">
              <strong>跨冊總錯題</strong>
              <span>
                {allWeakCount > 0 ? `${allWeakCount} 則待狙擊` : '目前零錯題 ✓'}
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* 3. 精簡工具列（4 格單行） */}
      <section className="home-tools-section" aria-label="快捷工具">
        <div className="home-section-label">快捷工具</div>
        <div className="home-tools-grid">
          <button
            type="button"
            className="home-tool-tile"
            onClick={() => onOpenBattle('join')}
          >
            <span className="htt-icon battle">
              <Zap size={18} />
            </span>
            <span>即時對戰</span>
          </button>

          <button
            type="button"
            className="home-tool-tile"
            onClick={onStartMultiQuiz}
          >
            <span className="htt-icon multi">
              <Layers size={18} />
            </span>
            <span>跨冊多選</span>
          </button>

          <button
            type="button"
            className="home-tool-tile"
            onClick={() =>
              onOpenExport({
                scopeKind: 'units',
                bookId: activeBook.id
              })
            }
          >
            <span className="htt-icon export">
              <Printer size={18} />
            </span>
            <span>印卷／MD</span>
          </button>

          <button
            type="button"
            className="home-tool-tile"
            onClick={onOpenBookPicker}
          >
            <span className="htt-icon overview">
              <BookOpen size={18} />
            </span>
            <span>全 10 冊 ({overallPct}%)</span>
          </button>
        </div>
      </section>

      {/* 4. 本冊單元目錄（預設收合清爽呈現，點擊才展開精簡列表） */}
      <section className="home-units-section" aria-label="本冊單元目錄">
        <div className="home-units-bar">
          <button
            type="button"
            className="home-units-toggle"
            onClick={() => setShowUnitsList((v) => !v)}
            aria-expanded={showUnitsList}
          >
            <div className="hut-left">
              <strong>{activeBook.title}・各單元目錄</strong>
              <span>
                全 {activeBook.units.length} 單元・{totalCount} 則觀念
              </span>
            </div>
            <span className="hut-right">
              <span>{showUnitsList ? '收合' : '展開'}</span>
              {showUnitsList ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </span>
          </button>

          <button
            type="button"
            className="ghost-btn compact"
            onClick={() => setShowCurriculumModal(true)}
            title="查看本冊 108 課綱對照表"
          >
            <Info size={14} />
            <span>課綱</span>
          </button>
        </div>

        {showUnitsList && (
          <div className="compact-unit-list">
            {activeBook.units.map((unit) => {
              const unitConcepts = concepts.filter((c) => c.unitNumber === unit.unitNumber);
              const unitMastered = unitConcepts.filter(
                (c) => getRecord(c.id).mastery === 'mastered'
              ).length;
              const unitPct = unitConcepts.length
                ? Math.round((unitMastered / unitConcepts.length) * 100)
                : 0;
              const isExpanded = expandedUnitNum === unit.unitNumber;

              if (!unit.ready) {
                return (
                  <div key={unit.unitNumber} className="compact-unit-item locked">
                    <span className="cui-code">U{String(unit.unitNumber).padStart(2, '0')}</span>
                    <span className="cui-title">{unit.title}</span>
                    <Lock size={14} className="muted-icon" />
                  </div>
                );
              }

              return (
                <div
                  key={unit.unitNumber}
                  className={`compact-unit-item ${isExpanded ? 'expanded' : ''}`}
                >
                  <div className="cui-main">
                    <button
                      type="button"
                      className="cui-trigger"
                      onClick={() =>
                        setExpandedUnitNum((prev) =>
                          prev === unit.unitNumber ? null : unit.unitNumber
                        )
                      }
                      aria-expanded={isExpanded}
                    >
                      <span className="cui-code">
                        U{String(unit.unitNumber).padStart(2, '0')}
                      </span>
                      <div className="cui-info">
                        <div className="cui-title-row">
                          <span className="cui-title">{unit.title}</span>
                          <span className="cui-pct">
                            {unitMastered}/{unitConcepts.length}
                          </span>
                        </div>
                        <div className="mini-progress-track">
                          <div className="mini-progress-fill" style={{ width: `${unitPct}%` }} />
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="chip-action accent cui-quiz-btn"
                      onClick={() => onStartUnitQuiz(`unit-${unit.unitNumber}`)}
                      title={`測驗 U${String(unit.unitNumber).padStart(2, '0')}`}
                    >
                      <Swords size={13} />
                      <span>測驗</span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="cui-actions">
                      <button
                        type="button"
                        className="chip-action"
                        onClick={() => onOpenUnitList(unit.unitNumber)}
                      >
                        <BookOpen size={13} />
                        <span>背誦清單</span>
                      </button>
                      <button
                        type="button"
                        className="chip-action"
                        onClick={() => onStartUnitFlashcard(unit.unitNumber)}
                      >
                        <Sparkles size={13} />
                        <span>閃卡</span>
                      </button>
                      <button
                        type="button"
                        className="chip-action"
                        onClick={() => onShareUnit(unit.unitNumber)}
                      >
                        <Share2 size={13} />
                        <span>分享 QR</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* F08：離線 PWA 主畫面安裝快捷引導 */}
      {!pwa.isStandalone &&
        !installHintDismissed &&
        (pwa.canInstallPrompt || pwa.isIosSafari) && (
          <section className="pwa-home-card" aria-label="安裝離線主畫面 App">
            <div className="pwa-home-left">
              <div className="pwa-home-icon">
                <Smartphone size={18} />
              </div>
              <div className="pwa-home-text">
                <strong>安裝為離線 App（斷網也能刷全 10 冊）</strong>
                <span>
                  {pwa.canInstallPrompt
                    ? '一鍵建立桌面圖示，通勤與無網路教室皆可秒開刷題。'
                    : '點 Safari 底部「分享」→「加入主畫面」，即成離線 App。'}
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
                  安裝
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
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCurriculumModal(false)}
              >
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
