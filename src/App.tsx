import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Download,
  HelpCircle,
  Layers,
  Moon,
  Printer,
  RotateCcw,
  Save,
  Skull,
  Smartphone,
  Sparkles,
  Sun,
  Swords,
  Trophy,
  Upload,
  UserCircle2,
  X,
  Zap
} from 'lucide-react';
import { BOOKS_BY_ID, curriculumData, READY_BOOKS } from './data/books';
import { ConceptItem, GsatPracticePreset, QuizAnswerBatchItem, ReadyBookId, TabId } from './types';
import { useStudyProgress } from './hooks/useStudyProgress';
import { useCloudSync } from './hooks/useCloudSync';
import { useGlobalBookStats } from './hooks/useGlobalBookStats';
import { usePwaStatus } from './hooks/usePwaStatus';
import { UnitsView } from './components/UnitsView';
import { StudyListView } from './components/StudyListView';
import { QuizView } from './components/QuizView';
import { FlashcardView } from './components/FlashcardView';
import { ShareModal } from './components/ShareModal';
import { HelpModal } from './components/HelpModal';
import { AccountModal } from './components/AccountModal';
import { TeacherDashboardModal } from './components/TeacherDashboardModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { BattleModal } from './components/BattleModal';
import { ExportModal } from './components/ExportModal';
import { GsatPracticeModal } from './components/GsatPracticeModal';
import { PwaOfflineBanner, PwaUpdateToast } from './components/PwaStatusBar';
import { ExamPackId } from './data/examPacks';
import { ExportLaunchPreset } from './utils/exportBuilder';
import {
  clearUrlSearchParams,
  parseDeepLinkFromSearch,
  QuizLaunchConfig,
  ShareModalPayload
} from './utils/shareLink';

const ACTIVE_BOOK_STORAGE_KEY = 'math_reaper_active_book_v1';

function loadSavedBookId(): ReadyBookId {
  try {
    const saved = window.localStorage.getItem(ACTIVE_BOOK_STORAGE_KEY);
    if (saved && saved in BOOKS_BY_ID) {
      return saved as ReadyBookId;
    }
  } catch {
    // 忽略隱私模式或禁用儲存空間的例外
  }
  return 'math2';
}

export const App: React.FC = () => {
  const initialDeepLink = useMemo(
    () => (typeof window !== 'undefined' ? parseDeepLinkFromSearch(window.location.search) : null),
    []
  );

  const [activeBookId, setActiveBookId] = useState<ReadyBookId>(
    () => initialDeepLink?.bookId ?? loadSavedBookId()
  );
  const [activeTab, setActiveTab] = useState<TabId>(() => initialDeepLink?.tab ?? 'units');
  const [listUnitFilter, setListUnitFilter] = useState<number | 'all'>(
    () => initialDeepLink?.listUnitFilter ?? 'all'
  );
  const [listStatusFilter, setListStatusFilter] = useState<
    'all' | 'starred' | 'weak' | 'new' | 'due'
  >('all');
  const [flashcardScope, setFlashcardScope] = useState<string>(() => {
    if (initialDeepLink?.flashcardScope) return initialDeepLink.flashcardScope;
    const f = initialDeepLink?.flashcardUnitFilter;
    return f === undefined || f === 'all' ? 'all' : `unit-${f}`;
  });
  const [focusConceptId, setFocusConceptId] = useState<string | null>(
    () => initialDeepLink?.focusConceptId ?? null
  );
  const [quizLaunchConfig, setQuizLaunchConfig] = useState<QuizLaunchConfig | null>(
    () => initialDeepLink?.quizConfig ?? null
  );
  const [sharePayload, setSharePayload] = useState<ShareModalPayload | null>(null);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [showLeaderboardModal, setShowLeaderboardModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportPreset, setExportPreset] = useState<ExportLaunchPreset | null>(null);
  const [showGsatModal, setShowGsatModal] = useState(false);
  const [gsatPreset, setGsatPreset] = useState<GsatPracticePreset | null>(null);
  const [showBattleModal, setShowBattleModal] = useState<boolean>(() =>
    Boolean(initialDeepLink?.roomCode)
  );
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(
    () => initialDeepLink?.roomCode ?? null
  );
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeBook = BOOKS_BY_ID[activeBookId];

  const {
    store,
    getRecord,
    toggleStar,
    setMastery,
    saveNote,
    recordQuizResult,
    recordSessionMaxCombo,
    replaceStore,
    toggleTheme,
    resetProgress,
    exportProgressJson,
    importProgressJson
  } = useStudyProgress();

  const cloud = useCloudSync({
    store,
    onMergedStore: replaceStore
  });

  const globalBookStats = useGlobalBookStats();
  const pwa = usePwaStatus();

  const handleQuizComplete = (items: QuizAnswerBatchItem[], sessionMaxCombo: number) => {
    recordSessionMaxCombo(sessionMaxCombo);
    void cloud.reportQuizCompletion(items, sessionMaxCombo);
  };

  const handleSelectBook = (nextBookId: ReadyBookId) => {
    if (nextBookId === activeBookId) return;
    clearUrlSearchParams();
    setActiveBookId(nextBookId);
    setListUnitFilter('all');
    setFlashcardScope('all');
    setFocusConceptId(null);
    setQuizLaunchConfig(null);
    try {
      window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, nextBookId);
    } catch {
      // 忽略儲存例外
    }
  };

  const handleSwitchTab = (tab: TabId) => {
    clearUrlSearchParams();
    if (tab !== 'list') {
      setFocusConceptId(null);
    }
    setActiveTab(tab);
  };

  const handleOpenUnitList = (unitNumber: number | 'all') => {
    clearUrlSearchParams();
    setFocusConceptId(null);
    setListUnitFilter(unitNumber);
    setListStatusFilter('all');
    setActiveTab('list');
  };

  const handleOpenDueList = () => {
    clearUrlSearchParams();
    setFocusConceptId(null);
    setListUnitFilter('all');
    setListStatusFilter('due');
    setActiveTab('list');
  };

  const handleStartDueQuiz = (scope: 'due' | 'bookDue') => {
    clearUrlSearchParams();
    setQuizLaunchConfig({
      token: Date.now(),
      scopeKind: scope,
      count: 15,
      autostart: false
    });
    setActiveTab('quiz');
  };

  const handleStartDueFlashcard = (scope: 'due' | 'bookDue') => {
    clearUrlSearchParams();
    setFlashcardScope(scope);
    setActiveTab('flashcard');
  };

  const handleStartUnitQuiz = (scope: string) => {
    clearUrlSearchParams();
    const token = Date.now();
    if (scope === 'weak') {
      setQuizLaunchConfig({ token, scopeKind: 'weak', autostart: false });
    } else if (scope === 'starred') {
      setQuizLaunchConfig({ token, scopeKind: 'starred', autostart: false });
    } else if (scope.startsWith('unit-')) {
      const uNum = Number(scope.replace('unit-', ''));
      setQuizLaunchConfig({
        token,
        scopeKind: 'units',
        units: Number.isInteger(uNum) ? [uNum] : undefined,
        autostart: false
      });
    } else {
      setQuizLaunchConfig({ token, scopeKind: 'units', autostart: false });
    }
    setActiveTab('quiz');
  };

  const handleStartUnitFlashcard = (unitNumber: number | 'all') => {
    clearUrlSearchParams();
    setFlashcardScope(unitNumber === 'all' ? 'all' : `unit-${unitNumber}`);
    setActiveTab('flashcard');
  };

  const handleStartPackQuiz = (target: ExamPackId | 'allWeak') => {
    clearUrlSearchParams();
    setQuizLaunchConfig(
      target === 'allWeak'
        ? { token: Date.now(), scopeKind: 'allWeak', autostart: false }
        : { token: Date.now(), scopeKind: 'pack', packId: target, autostart: false }
    );
    setActiveTab('quiz');
  };

  const handleStartPackFlashcard = (scope: string) => {
    clearUrlSearchParams();
    setFlashcardScope(scope);
    setActiveTab('flashcard');
  };

  const handleShareUnit = (unitNumber: number) => {
    setSharePayload({
      kind: 'unit',
      bookId: activeBookId,
      unitNumber
    });
  };

  const handleShareConcept = (concept: ConceptItem) => {
    setSharePayload({
      kind: 'concept',
      concept
    });
  };

  const handleShareQuiz = (payload: Extract<ShareModalPayload, { kind: 'quiz' }>) => {
    setSharePayload(payload);
  };

  const handleOpenExport = (preset?: ExportLaunchPreset) => {
    setExportPreset(preset ?? null);
    setShowExportModal(true);
  };

  const handleOpenGsatPractice = (preset?: GsatPracticePreset) => {
    setGsatPreset(preset ?? null);
    setShowGsatModal(true);
  };

  const handleJumpToConceptFromGsat = (concept: ConceptItem) => {
    setShowGsatModal(false);
    clearUrlSearchParams();
    const targetBookId = concept.bookId as ReadyBookId;
    if (targetBookId in BOOKS_BY_ID && targetBookId !== activeBookId) {
      setActiveBookId(targetBookId);
      try {
        window.localStorage.setItem(ACTIVE_BOOK_STORAGE_KEY, targetBookId);
      } catch {
        // 忽略儲存例外
      }
    }
    setListUnitFilter(concept.unitNumber);
    setListStatusFilter('all');
    setFocusConceptId(concept.id);
    setActiveTab('list');
  };

  const handleReset = () => {
    if (window.confirm('確定要清除所有學習進度、星號收藏與個人筆記嗎？')) {
      resetProgress();
      setBackupNotice('已清除全部學習進度。');
    }
  };

  const handleDownloadBackup = () => {
    const content = exportProgressJson();
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `math-reaper-backup-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('已下載學習進度備份檔（JSON）。');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importProgressJson(text);
    setBackupNotice(res.message);
    e.target.value = '';
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand" onClick={() => handleSwitchTab('units')}>
          <div className="brand-icon">
            <Skull size={19} />
          </div>
          <div>
            <h1>死神數學</h1>
            <span className="brand-sub">
              {activeBook.title} 全 {activeBook.units.length} 單元・{activeBook.concepts.length} 則觀念
            </span>
          </div>
        </div>

        <div className="header-actions">
          {cloud.isTeacher && (
            <button
              className="icon-btn teacher-entry-btn"
              onClick={() => setShowTeacherModal(true)}
              title="教師後台：全班答對率統計與名冊歸班"
              aria-label="教師後台"
            >
              <BarChart3 size={17} />
            </button>
          )}
          <button
            className="icon-btn battle-entry-btn"
            onClick={() => setShowBattleModal(true)}
            title="死神即時對戰（1v1 單挑・多人混戰・紅藍分隊・老師投影）"
            aria-label="即時對戰"
          >
            <Zap size={17} />
          </button>
          <button
            className="icon-btn leaderboard-entry-btn"
            onClick={() => setShowLeaderboardModal(true)}
            title="班級／全站排行榜（週榜・最高連斬・總斬獲・精準勝率）"
            aria-label="排行榜"
          >
            <Trophy size={17} />
          </button>
          <button
            className={`icon-btn account-entry-btn ${cloud.user ? 'signed-in' : ''}`}
            onClick={() => setShowAccountModal(true)}
            title={
              cloud.user
                ? `帳號與雲端同步（${cloud.profile?.nickname ?? cloud.user.email ?? '已登入'}）`
                : '帳號與雲端同步'
            }
            aria-label="帳號與雲端同步"
          >
            {cloud.user ? (
              <span className="header-avatar-emoji">
                {cloud.profile?.avatarEmoji ?? '💀'}
              </span>
            ) : (
              <UserCircle2 size={18} />
            )}
            {cloud.configured && cloud.user && (
              <span className={`header-sync-dot ${cloud.syncState}`} />
            )}
          </button>
          <button
            className="icon-btn export-entry-btn"
            onClick={() => handleOpenExport()}
            title="列印 A4 小考卷／匯出 Obsidian Markdown 複習單"
            aria-label="列印小考卷與匯出 Markdown"
          >
            <Printer size={17} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setShowHelpModal(true)}
            title="使用說明與課堂派題指南"
            aria-label="使用說明與課堂派題指南"
          >
            <HelpCircle size={18} />
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              setBackupNotice(null);
              setShowBackupModal(true);
            }}
            title="學習紀錄備份／還原"
            aria-label="學習紀錄備份與還原"
          >
            <Save size={17} />
          </button>
          <button
            className="icon-btn"
            onClick={toggleTheme}
            title={store.theme === 'dark' ? '切換亮色筆記模式' : '切換暗黑死神模式'}
            aria-label="切換主題"
          >
            {store.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {/* 全域一鍵切換冊別列 */}
      <div className="book-switcher-bar" role="tablist" aria-label="切換高中數學冊別">
        {READY_BOOKS.map((book) => {
          const isActive = book.id === activeBook.id;
          return (
            <button
              key={book.id}
              role="tab"
              aria-selected={isActive}
              className={`book-tab-btn ${isActive ? 'active' : ''}`}
              onClick={() => handleSelectBook(book.id)}
            >
              <span className="book-tab-name">{book.shortTitle}</span>
              <span className="book-tab-count">{book.concepts.length} 則</span>
            </button>
          );
        })}
      </div>

      <PwaOfflineBanner isOffline={pwa.isOffline} />

      <main className="app-main">
        {activeTab === 'units' && (
          <UnitsView
            activeBook={activeBook}
            curriculum={curriculumData}
            studyStore={store}
            pwa={pwa}
            getRecord={getRecord}
            totalQuizAnswered={store.totalQuizAnswered}
            totalQuizCorrect={store.totalQuizCorrect}
            onOpenUnitList={handleOpenUnitList}
            onStartUnitQuiz={handleStartUnitQuiz}
            onStartUnitFlashcard={handleStartUnitFlashcard}
            onShareUnit={handleShareUnit}
            onSelectBook={handleSelectBook}
            onStartPackQuiz={handleStartPackQuiz}
            onStartPackFlashcard={handleStartPackFlashcard}
            onOpenExport={handleOpenExport}
            onStartDueQuiz={handleStartDueQuiz}
            onStartDueFlashcard={handleStartDueFlashcard}
            onOpenDueList={handleOpenDueList}
            onOpenGsatPractice={handleOpenGsatPractice}
          />
        )}

        {activeTab === 'list' && (
          <StudyListView
            key={activeBook.id}
            bookTitle={activeBook.title}
            concepts={activeBook.concepts}
            units={activeBook.units}
            initialUnitFilter={listUnitFilter}
            initialStatusFilter={listStatusFilter}
            focusConceptId={focusConceptId}
            onClearFocusConcept={() => setFocusConceptId(null)}
            getRecord={getRecord}
            onToggleStar={toggleStar}
            onSetMastery={setMastery}
            onSaveNote={saveNote}
            onShareConcept={handleShareConcept}
            onOpenExport={handleOpenExport}
            onOpenGsatPractice={handleOpenGsatPractice}
          />
        )}

        {activeTab === 'quiz' && (
          <QuizView
            key={activeBook.id}
            bookId={activeBook.id}
            concepts={activeBook.concepts}
            units={activeBook.units}
            examPresets={activeBook.examPresets}
            launchConfig={quizLaunchConfig}
            getRecord={getRecord}
            onRecordResult={recordQuizResult}
            onQuizComplete={handleQuizComplete}
            getGlobalBookStats={globalBookStats.getBookStats}
            ensureGlobalBookStats={globalBookStats.ensureBooksLoaded}
            onShareQuiz={handleShareQuiz}
            onOpenBattle={() => setShowBattleModal(true)}
            onOpenGsatPractice={handleOpenGsatPractice}
          />
        )}

        {activeTab === 'flashcard' && (
          <FlashcardView
            key={activeBook.id}
            bookId={activeBook.id}
            concepts={activeBook.concepts}
            units={activeBook.units}
            initialScope={flashcardScope}
            getRecord={getRecord}
            onToggleStar={toggleStar}
            onSetMastery={setMastery}
          />
        )}
      </main>

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
      <ExportModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        activeBookId={activeBookId}
        preset={exportPreset}
        getRecord={getRecord}
      />
      <GsatPracticeModal
        open={showGsatModal}
        onClose={() => setShowGsatModal(false)}
        preset={gsatPreset}
        onJumpToConcept={handleJumpToConceptFromGsat}
      />
      <HelpModal open={showHelpModal} onClose={() => setShowHelpModal(false)} />
      <AccountModal
        open={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        cloud={cloud}
        onOpenBackup={() => {
          setBackupNotice(null);
          setShowBackupModal(true);
        }}
        onOpenTeacherDashboard={() => setShowTeacherModal(true)}
        onOpenLeaderboard={() => setShowLeaderboardModal(true)}
      />
      <LeaderboardModal
        open={showLeaderboardModal}
        onClose={() => setShowLeaderboardModal(false)}
        cloud={cloud}
        onOpenAccountSettings={() => setShowAccountModal(true)}
      />
      <BattleModal
        open={showBattleModal}
        onClose={() => {
          setShowBattleModal(false);
          clearUrlSearchParams();
        }}
        cloud={cloud}
        activeBookId={activeBookId}
        initialRoomCode={pendingRoomCode}
        onClearInitialRoomCode={() => {
          setPendingRoomCode(null);
          clearUrlSearchParams();
        }}
        onOpenAccountSettings={() => setShowAccountModal(true)}
        onRecordResult={recordQuizResult}
        onQuizComplete={handleQuizComplete}
      />
      {cloud.isTeacher && cloud.user?.email && (
        <TeacherDashboardModal
          open={showTeacherModal}
          onClose={() => setShowTeacherModal(false)}
          teacherEmail={cloud.user.email}
          activeBookId={activeBookId}
          onShareConcept={(concept) => {
            setShowTeacherModal(false);
            handleShareConcept(concept);
          }}
          onExportConcepts={(concepts, customTitle) => {
            setShowTeacherModal(false);
            handleOpenExport({
              scopeKind: 'custom',
              bookId: activeBookId,
              customConcepts: concepts,
              customTitle
            });
          }}
          onOpenBattle={() => setShowBattleModal(true)}
        />
      )}

      {showBackupModal && (
        <div className="modal-backdrop" onClick={() => setShowBackupModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>學習紀錄備份與管理</h3>
                <p className="modal-sub">進度與個人筆記儲存在本機瀏覽器，可隨時匯出備份</p>
              </div>
              <button className="icon-btn" onClick={() => setShowBackupModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="backup-actions">
                <div className="pwa-install-box">
                  <div className="pwa-install-box-head">
                    <Smartphone size={16} className="icon-indigo" />
                    <strong>離線 App 主畫面安裝（PWA）</strong>
                  </div>
                  {pwa.isStandalone ? (
                    <p className="pwa-install-desc">
                      ✅ 目前已以獨立 App 模式運行，全 10 冊題庫與本機紀錄支援完整斷網離線刷題。
                    </p>
                  ) : pwa.canInstallPrompt ? (
                    <>
                      <p className="pwa-install-desc">
                        安裝到手機或電腦桌面，啟動免開瀏覽器分頁，斷網教室與通勤照常刷全 10 冊！
                      </p>
                      <button
                        type="button"
                        className="secondary-btn full-width"
                        onClick={async () => {
                          const outcome = await pwa.promptInstall();
                          if (outcome === 'accepted') {
                            setBackupNotice('已送出安裝請求，稍候片刻即可從主畫面開啟《死神數學》！');
                          }
                        }}
                      >
                        <Smartphone size={15} />
                        <span>一鍵安裝《死神數學》到主畫面</span>
                      </button>
                    </>
                  ) : pwa.isIosSafari ? (
                    <p className="pwa-install-desc">
                      iPhone／iPad 請點 Safari 底部「<strong>分享（方框向上箭頭）</strong>」→ 選擇「<strong>加入主畫面</strong>」，即可建立專屬圖示並離線刷題。
                    </p>
                  ) : (
                    <p className="pwa-install-desc">
                      本機離線快取已啟用。可使用瀏覽器網址列或選單的「<strong>安裝應用程式 / 加入主畫面</strong>」建立桌面圖示。
                    </p>
                  )}
                </div>

                <button className="primary-btn full-width" onClick={handleDownloadBackup}>
                  <Download size={16} />
                  <span>匯出學習紀錄（下載 .json 備份檔）</span>
                </button>
                <button
                  className="secondary-btn full-width"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={16} />
                  <span>匯入備份檔還原進度</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleImportFile}
                />
                <button className="ghost-btn danger-ghost" onClick={handleReset}>
                  <RotateCcw size={15} />
                  <span>清除全部學習進度與筆記</span>
                </button>
              </div>
              {backupNotice && <div className="backup-notice">{backupNotice}</div>}
            </div>
          </div>
        </div>
      )}

      <PwaUpdateToast pwa={pwa} />

      <nav className="bottom-nav" aria-label="主導覽列">
        <button
          className={`nav-item ${activeTab === 'units' ? 'active' : ''}`}
          onClick={() => handleSwitchTab('units')}
        >
          <Layers size={20} />
          <span>單元庫</span>
        </button>
        <button
          className={`nav-item ${activeTab === 'list' ? 'active' : ''}`}
          onClick={() => handleSwitchTab('list')}
        >
          <BookOpen size={20} />
          <span>背誦清單</span>
        </button>
        <button
          className={`nav-item ${activeTab === 'quiz' ? 'active' : ''}`}
          onClick={() => handleSwitchTab('quiz')}
        >
          <Swords size={20} />
          <span>死神測驗</span>
        </button>
        <button
          className={`nav-item ${activeTab === 'flashcard' ? 'active' : ''}`}
          onClick={() => handleSwitchTab('flashcard')}
        >
          <Sparkles size={20} />
          <span>閃卡快刷</span>
        </button>
      </nav>
    </div>
  );
};

export default App;
