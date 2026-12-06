import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Download,
  Flag,
  Printer,
  RefreshCw,
  Share2,
  Shield,
  Trash2,
  Upload,
  Users,
  X,
  Zap
} from 'lucide-react';
import { BOOKS_BY_ID, READY_BOOKS } from '../data/books';
import {
  BattleAccessPolicy,
  BattleAppConfig,
  BookGlobalStatsDoc,
  ClassStatsDoc,
  ConceptItem,
  ModerationReportDoc,
  ReadyBookId,
  RosterClassMeta,
  RosterEntry,
  StatQuestionType
} from '../types';
import {
  batchImportRoster,
  deleteRosterEntry,
  fetchBattleAppConfig,
  fetchBookGlobalStats,
  fetchClassStats,
  fetchModerationReports,
  fetchRestrictedLeaderboardProfiles,
  fetchRosterByClass,
  fetchRosterClasses,
  moderateUserAccount,
  resolveModerationReport,
  updateBattleAppConfig
} from '../firebase/cloudService';
import { normalizeCounters, parseRosterText } from '../firebase/helpers';
import { REPORT_REASON_LABELS } from '../utils/moderation';
import { MathText } from './MathText';

interface TeacherDashboardModalProps {
  open: boolean;
  onClose: () => void;
  teacherEmail: string;
  activeBookId: ReadyBookId;
  onShareConcept: (concept: ConceptItem) => void;
  onExportConcepts?: (concepts: ConceptItem[], customTitle: string) => void;
  onOpenBattle?: () => void;
}

type StatsFilterType = 'all' | StatQuestionType;
type StatsSortMode = 'hardest' | 'easiest' | 'most';

interface StatRowItem {
  concept: ConceptItem;
  answered: number;
  correct: number;
  rate: number;
}

export const TeacherDashboardModal: React.FC<TeacherDashboardModalProps> = ({
  open,
  onClose,
  teacherEmail,
  activeBookId,
  onShareConcept,
  onExportConcepts,
  onOpenBattle
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'stats' | 'roster' | 'battle' | 'moderation'>('stats');

  // F13 檢舉與安全審核狀態
  const [modReports, setModReports] = useState<ModerationReportDoc[]>([]);
  const [restrictedUsers, setRestrictedUsers] = useState<
    Array<{
      uid: string;
      nickname: string;
      classId: string | null;
      isBannedFromLeaderboard: boolean;
      nicknameLocked: boolean;
      updatedAt: string;
    }>
  >([]);
  const [reportFilter, setReportFilter] = useState<'pending' | 'all'>('pending');
  const [loadingMod, setLoadingMod] = useState(false);
  const [modNotice, setModNotice] = useState<string | null>(null);
  const [modActionBusyId, setModActionBusyId] = useState<string | null>(null);

  // F12 即時對戰防外流權限控制
  const [battleConfig, setBattleConfig] = useState<BattleAppConfig>({
    accessPolicy: 'open',
    updatedAt: ''
  });
  const [savingBattlePolicy, setSavingBattlePolicy] = useState(false);
  const [battlePolicyNotice, setBattlePolicyNotice] = useState<string | null>(null);

  // 統計檢視狀態
  const [statsScope, setStatsScope] = useState<'class' | 'global'>('class');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [customClassInput, setCustomClassInput] = useState<string>('');
  const [selectedBookFilter, setSelectedBookFilter] = useState<ReadyBookId | 'all'>(activeBookId);
  const [questionTypeFilter, setQuestionTypeFilter] = useState<StatsFilterType>('all');
  const [sortMode, setSortMode] = useState<StatsSortMode>('hardest');
  const [minSamples, setMinSamples] = useState<number>(1);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [classStatsDoc, setClassStatsDoc] = useState<ClassStatsDoc | null>(null);
  const [globalStatsDoc, setGlobalStatsDoc] = useState<BookGlobalStatsDoc | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 名冊管理狀態
  const [rosterClasses, setRosterClasses] = useState<RosterClassMeta[]>([]);
  const [rosterText, setRosterText] = useState('');
  const [importingRoster, setImportingRoster] = useState(false);
  const [rosterNotice, setRosterNotice] = useState<string | null>(null);
  const [inspectClassId, setInspectClassId] = useState<string>('');
  const [inspectRows, setInspectRows] = useState<RosterEntry[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  // 建立全 10 冊觀念索引 Map（供快速對照顯示觀念名稱與單元）
  const conceptMap = useMemo(() => {
    const map = new Map<string, ConceptItem>();
    for (const book of READY_BOOKS) {
      for (const c of book.concepts) {
        map.set(c.id, c);
      }
    }
    return map;
  }, []);

  const parsedRosterPreview = useMemo(() => parseRosterText(rosterText), [rosterText]);

  const loadRosterClasses = async () => {
    try {
      const classes = await fetchRosterClasses();
      setRosterClasses(classes);
      if (classes.length > 0 && !selectedClassId) {
        setSelectedClassId(classes[0].classId);
      }
      if (classes.length > 0 && !inspectClassId) {
        setInspectClassId(classes[0].classId);
      }
    } catch (err) {
      console.error('[TeacherDashboard] 讀取班級清單失敗', err);
    }
  };

  const loadModerationData = async () => {
    setLoadingMod(true);
    setModNotice(null);
    try {
      const [reports, restricted] = await Promise.all([
        fetchModerationReports(),
        fetchRestrictedLeaderboardProfiles()
      ]);
      setModReports(reports);
      setRestrictedUsers(restricted);
    } catch (err) {
      console.error('[TeacherDashboard] 讀取審核佇列失敗', err);
      setModNotice('無法讀取檢舉審核佇列，請確認教師帳號權限。');
    } finally {
      setLoadingMod(false);
    }
  };

  useEffect(() => {
    if (!open || activeSubTab !== 'moderation') return;
    void loadModerationData();
  }, [open, activeSubTab]);

  useEffect(() => {
    if (!open) return;
    loadRosterClasses();
    fetchBattleAppConfig(true)
      .then((cfg) => setBattleConfig(cfg))
      .catch(() => {});
    // 預載待處理檢舉數顯示紅點徽章
    fetchModerationReports()
      .then((r) => setModReports(r))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const loadStats = async (forceRefresh = false) => {
    setLoadingStats(true);
    setStatsError(null);
    try {
      if (statsScope === 'global') {
        const targetBook: ReadyBookId =
          selectedBookFilter === 'all' ? activeBookId : selectedBookFilter;
        const docData = await fetchBookGlobalStats(targetBook, forceRefresh);
        setGlobalStatsDoc(docData);
      } else {
        const targetClass = (selectedClassId || customClassInput).trim();
        if (!targetClass) {
          setClassStatsDoc(null);
          setLoadingStats(false);
          return;
        }
        const docData = await fetchClassStats(targetClass);
        setClassStatsDoc(docData);
      }
    } catch (err) {
      console.error('[TeacherDashboard] 讀取統計失敗', err);
      setStatsError('讀取統計資料失敗，請確認已設定正確的教師白名單與 Firestore Rules。');
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    if (!open || activeSubTab !== 'stats') return;
    loadStats(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeSubTab, statsScope, selectedClassId, selectedBookFilter]);

  useEffect(() => {
    if (!open || activeSubTab !== 'roster' || !inspectClassId) {
      setInspectRows([]);
      return;
    }
    setLoadingRoster(true);
    fetchRosterByClass(inspectClassId)
      .then((rows) => setInspectRows(rows))
      .catch(() => setInspectRows([]))
      .finally(() => setLoadingRoster(false));
  }, [open, activeSubTab, inspectClassId]);

  const statRows: StatRowItem[] = useMemo(() => {
    const sourceConcepts =
      statsScope === 'global' ? globalStatsDoc?.concepts : classStatsDoc?.concepts;
    if (!sourceConcepts) return [];

    const rows: StatRowItem[] = [];
    for (const [conceptId, rawCounters] of Object.entries(sourceConcepts)) {
      const concept = conceptMap.get(conceptId);
      if (!concept) continue;
      if (
        statsScope === 'class' &&
        selectedBookFilter !== 'all' &&
        concept.bookId !== selectedBookFilter
      ) {
        continue;
      }

      const c = normalizeCounters(rawCounters);
      const answered =
        questionTypeFilter === 'mcq'
          ? c.mcqA
          : questionTypeFilter === 'cloze'
            ? c.clozeA
            : questionTypeFilter === 'tf'
              ? c.tfA
              : c.totalA;
      const correct =
        questionTypeFilter === 'mcq'
          ? c.mcqC
          : questionTypeFilter === 'cloze'
            ? c.clozeC
            : questionTypeFilter === 'tf'
              ? c.tfC
              : c.totalC;

      if (answered < minSamples) continue;

      rows.push({
        concept,
        answered,
        correct,
        rate: answered > 0 ? Math.round((correct / answered) * 100) : 0
      });
    }

    rows.sort((a, b) => {
      if (sortMode === 'hardest') return a.rate - b.rate || b.answered - a.answered;
      if (sortMode === 'easiest') return b.rate - a.rate || b.answered - a.answered;
      return b.answered - a.answered || a.rate - b.rate;
    });

    return rows;
  }, [
    classStatsDoc,
    conceptMap,
    globalStatsDoc,
    minSamples,
    questionTypeFilter,
    selectedBookFilter,
    sortMode,
    statsScope
  ]);

  const summaryStats = useMemo(() => {
    let totalA = 0;
    let totalC = 0;
    for (const r of statRows) {
      totalA += r.answered;
      totalC += r.correct;
    }
    return {
      conceptsCovered: statRows.length,
      totalAnswered: totalA,
      avgRate: totalA > 0 ? Math.round((totalC / totalA) * 100) : 0
    };
  }, [statRows]);

  if (!open) return null;

  const handleCopyConceptId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // 忽略
    }
  };

  const handleExportCsv = () => {
    const header = ['觀念編號', '冊別', '單元', '觀念名稱', '作答人次', '答對人次', '答對率(%)'];
    const lines = [
      header.join(','),
      ...statRows.map((r) =>
        [
          r.concept.id,
          r.concept.book,
          `U${String(r.concept.unitNumber).padStart(2, '0')} ${r.concept.unitTitle}`,
          `"${r.concept.name.replace(/"/g, '""')}"`,
          r.answered,
          r.correct,
          r.rate
        ].join(',')
      )
    ];
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const tag = statsScope === 'class' ? selectedClassId || 'class' : `global-${selectedBookFilter}`;
    a.href = url;
    a.download = `math-reaper-stats-${tag}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportRoster = async () => {
    if (parsedRosterPreview.rows.length === 0) return;
    setImportingRoster(true);
    setRosterNotice(null);
    try {
      const res = await batchImportRoster(parsedRosterPreview.rows, teacherEmail);
      setRosterNotice(
        `已成功匯入 ${res.imported} 筆名冊（更新班級：${res.touchedClasses.join('、')}）！學生登入後將自動歸班。`
      );
      setRosterText('');
      await loadRosterClasses();
      if (res.touchedClasses.length > 0) {
        setInspectClassId(res.touchedClasses[0]);
        setSelectedClassId(res.touchedClasses[0]);
      }
    } catch (err) {
      console.error('[TeacherDashboard] 匯入名冊失敗', err);
      setRosterNotice('匯入失敗，請確認你的教師 Email 已加入 firestore.rules 白名單。');
    } finally {
      setImportingRoster(false);
    }
  };

  const handleDeleteRosterRow = async (entry: RosterEntry) => {
    if (!window.confirm(`確定要從 ${entry.classId} 名冊中移除 ${entry.email} 嗎？`)) return;
    try {
      await deleteRosterEntry(entry.email, entry.classId);
      setInspectRows((prev) => prev.filter((r) => r.email !== entry.email));
      await loadRosterClasses();
    } catch (err) {
      console.error('[TeacherDashboard] 刪除名冊失敗', err);
    }
  };

  const handleSelectBattlePolicy = async (policy: BattleAccessPolicy) => {
    if (savingBattlePolicy) return;
    setSavingBattlePolicy(true);
    setBattlePolicyNotice(null);
    try {
      const saved = await updateBattleAppConfig(policy, teacherEmail);
      setBattleConfig(saved);
      setBattlePolicyNotice('已更新全站即時對戰權限設定（立即生效）。');
    } catch (err) {
      console.error('[TeacherDashboard] 更新對戰權限失敗', err);
      setBattlePolicyNotice(
        '儲存失敗！請確認 Firestore Rules 已補上 app_config/{docId} 並發佈至 Firebase Console。'
      );
    } finally {
      setSavingBattlePolicy(false);
    }
  };

  const pendingReportCount = modReports.filter((r) => r.status === 'pending').length;
  const visibleModReports =
    reportFilter === 'pending'
      ? modReports.filter((r) => r.status === 'pending')
      : modReports;

  const handleResolveReportWithAction = async (
    report: ModerationReportDoc,
    opts: { resetNickname?: boolean; lockNickname?: boolean; banFromLeaderboard?: boolean }
  ) => {
    setModActionBusyId(report.id);
    setModNotice(null);
    try {
      const res = await moderateUserAccount({
        targetUid: report.targetUid,
        teacherEmail,
        reportId: report.id,
        ...opts
      });
      setModNotice(
        `已處置「${report.targetNickname}」→ 目前暱稱「${res.nickname}」${
          res.nicknameLocked ? '（已鎖定）' : ''
        }${res.isBannedFromLeaderboard ? '・已暫停上榜' : ''}`
      );
      await loadModerationData();
    } catch {
      setModNotice('處置失敗，請稍後再試。');
    } finally {
      setModActionBusyId(null);
    }
  };

  const handleDismissReport = async (report: ModerationReportDoc) => {
    setModActionBusyId(report.id);
    setModNotice(null);
    try {
      await resolveModerationReport(report.id, 'dismissed', teacherEmail, '教師核駁結案');
      setModNotice(`已將檢舉案件（${report.targetNickname}）標記為核駁結案。`);
      await loadModerationData();
    } catch {
      setModNotice('結案更新失敗，請稍後再試。');
    } finally {
      setModActionBusyId(null);
    }
  };

  const handleRestoreRestrictedUser = async (
    targetUid: string,
    updates: { lockNickname?: boolean; banFromLeaderboard?: boolean }
  ) => {
    setModActionBusyId(targetUid);
    setModNotice(null);
    try {
      await moderateUserAccount({
        targetUid,
        teacherEmail,
        ...updates
      });
      setModNotice('已更新該帳號的限制狀態。');
      await loadModerationData();
    } catch {
      setModNotice('解除限制失敗，請稍後再試。');
    } finally {
      setModActionBusyId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet teacher-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              <BarChart3 size={19} className="icon-red" />
              <h3>教師後台｜班級統計與自動歸班</h3>
            </div>
            <p className="modal-sub">登入身分：{teacherEmail}（教師白名單驗證通過）</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="關閉教師後台">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="help-role-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'stats'}
              className={`share-mode-btn ${activeSubTab === 'stats' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('stats')}
            >
              <BarChart3 size={15} />
              <span>全班答對率排行</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'roster'}
              className={`share-mode-btn ${activeSubTab === 'roster' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('roster')}
            >
              <Users size={15} />
              <span>班級名冊管理</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'battle'}
              className={`share-mode-btn ${activeSubTab === 'battle' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('battle')}
            >
              <Zap size={15} />
              <span>對戰權限</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'moderation'}
              className={`share-mode-btn ${activeSubTab === 'moderation' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('moderation')}
            >
              <Flag size={15} />
              <span>
                安全審核{pendingReportCount > 0 ? ` (${pendingReportCount})` : ''}
              </span>
            </button>
          </div>

          {activeSubTab === 'stats' ? (
            <div className="teacher-panel-stack">
              {/* 來源與篩選列 */}
              <div className="teacher-filter-card">
                <div className="teacher-filter-row">
                  <button
                    type="button"
                    className={`choice-pill ${statsScope === 'class' ? 'active' : ''}`}
                    onClick={() => setStatsScope('class')}
                  >
                    班級統計
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${statsScope === 'global' ? 'active' : ''}`}
                    onClick={() => {
                      setStatsScope('global');
                      if (selectedBookFilter === 'all') setSelectedBookFilter(activeBookId);
                    }}
                  >
                    全站匿名統計
                  </button>
                  <button
                    type="button"
                    className="ghost-btn compact"
                    onClick={() => loadStats(true)}
                    disabled={loadingStats}
                  >
                    <RefreshCw size={13} />
                    <span>重整</span>
                  </button>
                </div>

                {statsScope === 'class' && (
                  <div className="teacher-select-row">
                    <select
                      className="select-input"
                      value={selectedClassId}
                      onChange={(e) => setSelectedClassId(e.target.value)}
                    >
                      <option value="">-- 選擇已匯入班級 --</option>
                      {rosterClasses.map((c) => (
                        <option key={c.classId} value={c.classId}>
                          {c.classId}（{c.count} 人）
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      className="text-input compact-input"
                      placeholder="或手動輸入班級碼如 115-313"
                      value={customClassInput}
                      onChange={(e) => setCustomClassInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && customClassInput.trim()) {
                          setSelectedClassId(customClassInput.trim());
                        }
                      }}
                    />
                  </div>
                )}

                <div className="teacher-select-row">
                  <select
                    className="select-input"
                    value={selectedBookFilter}
                    onChange={(e) =>
                      setSelectedBookFilter(e.target.value as ReadyBookId | 'all')
                    }
                  >
                    {statsScope === 'class' && <option value="all">全部 10 冊</option>}
                    {READY_BOOKS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>

                  <select
                    className="select-input"
                    value={questionTypeFilter}
                    onChange={(e) => setQuestionTypeFilter(e.target.value as StatsFilterType)}
                  >
                    <option value="all">全部題型</option>
                    <option value="mcq">名義／公式選擇</option>
                    <option value="cloze">關鍵條件填空</option>
                    <option value="tf">觀念抓錯是非</option>
                  </select>

                  <select
                    className="select-input"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as StatsSortMode)}
                  >
                    <option value="hardest">最易錯優先</option>
                    <option value="most">作答人次最多</option>
                    <option value="easiest">答對率最高</option>
                  </select>

                  <select
                    className="select-input"
                    value={minSamples}
                    onChange={(e) => setMinSamples(Number(e.target.value))}
                  >
                    <option value={1}>不限人次</option>
                    <option value={3}>≥ 3 人次</option>
                    <option value={10}>≥ 10 人次</option>
                  </select>
                </div>
              </div>

              {statsError && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{statsError}</span>
                </div>
              )}

              {/* 摘要與匯出 */}
              <div className="teacher-summary-bar">
                <div className="teacher-summary-nums">
                  <span>涵蓋觀念：{summaryStats.conceptsCovered} 則</span>
                  <span>累計作答：{summaryStats.totalAnswered} 人次</span>
                  <span>平均答對率：{summaryStats.avgRate}%</span>
                </div>
                {statRows.length > 0 && (
                  <div className="teacher-summary-actions">
                    {onExportConcepts && (
                      <button
                        type="button"
                        className="primary-btn compact"
                        onClick={() => {
                          const targetRows = statRows.slice(0, 20);
                          const scopeTag =
                            statsScope === 'class'
                              ? `${selectedClassId || customClassInput || '班級'} 易錯補救`
                              : `${selectedBookFilter === 'all' ? '全站' : BOOKS_BY_ID[selectedBookFilter].title} 易錯補救`;
                          onExportConcepts(
                            targetRows.map((r) => r.concept),
                            `${scopeTag} TOP ${targetRows.length}`
                          );
                        }}
                        title="將目前排行前 20 題匯出為 A4 補救小考卷或 Obsidian Markdown"
                      >
                        <Printer size={14} />
                        <span>印易錯卷／MD</span>
                      </button>
                    )}
                    <button type="button" className="secondary-btn compact" onClick={handleExportCsv}>
                      <Download size={14} />
                      <span>匯出 CSV</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 統計排行列表 */}
              {loadingStats ? (
                <div className="empty-state">讀取雲端統計中...</div>
              ) : statRows.length === 0 ? (
                <div className="empty-state">
                  {statsScope === 'class' && !selectedClassId && !customClassInput
                    ? '請先選擇班級，或至「班級名冊管理」匯入學生名單。'
                    : '目前篩選條件下尚無作答紀錄（學生完成測驗結算後會自動累計於此）。'}
                </div>
              ) : (
                <div className="teacher-stat-list">
                  {statRows.slice(0, 80).map((row) => {
                    const tone = row.rate < 50 ? 'low' : row.rate < 75 ? 'mid' : 'high';
                    return (
                      <div key={row.concept.id} className="teacher-stat-row">
                        <div className="tsr-top">
                          <div className="tsr-meta">
                            <span className="tsr-id">{row.concept.id}</span>
                            <span className="tsr-book">
                              {BOOKS_BY_ID[row.concept.bookId as ReadyBookId]?.shortTitle ??
                                row.concept.book}
                              ・U{String(row.concept.unitNumber).padStart(2, '0')}
                            </span>
                          </div>
                          <div className="tsr-actions">
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="複製觀念編號"
                              onClick={() => handleCopyConceptId(row.concept.id)}
                            >
                              {copiedId === row.concept.id ? (
                                <Check size={13} />
                              ) : (
                                <Copy size={13} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="分享此觀念 QR Code"
                              onClick={() => onShareConcept(row.concept)}
                            >
                              <Share2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="tsr-name">
                          <MathText text={row.concept.name} />
                        </div>

                        <div className="tsr-meter-row">
                          <div className="progress-track thin">
                            <div
                              className={`progress-fill rate-${tone}`}
                              style={{ width: `${row.rate}%` }}
                            />
                          </div>
                          <span className={`tsr-rate rate-${tone}`}>
                            {row.rate}%（{row.correct}/{row.answered}）
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeSubTab === 'roster' ? (
            <div className="teacher-panel-stack">
              <div className="cloud-info-box">
                <div className="cloud-info-head">
                  <Users size={16} />
                  <strong>批次匯入班級名冊（嚴格不存真實姓名）</strong>
                </div>
                <p>
                  每行一筆，支援逗號或直接從 Excel／試算表貼上（Tab 分隔），格式為：
                  <code>學校Email, 班級代碼, 座號</code>。例如：
                  <code>s1150001@ylsh.ilc.edu.tw, 115-313, 01</code>。學生以該 Email 登入 Google 時即自動歸班。
                </p>
              </div>

              <textarea
                className="roster-textarea"
                rows={6}
                placeholder={
                  's1150001@ylsh.ilc.edu.tw, 115-313, 01\ns1150002@ylsh.ilc.edu.tw, 115-313, 02'
                }
                value={rosterText}
                onChange={(e) => setRosterText(e.target.value)}
              />

              <div className="roster-import-bar">
                <span className="roster-preview-text">
                  已解析 {parsedRosterPreview.rows.length} 筆有效名單
                  {parsedRosterPreview.skippedLines > 0
                    ? `（略過 ${parsedRosterPreview.skippedLines} 行表頭或空白）`
                    : ''}
                </span>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={parsedRosterPreview.rows.length === 0 || importingRoster}
                  onClick={handleImportRoster}
                >
                  <Upload size={15} />
                  <span>{importingRoster ? '匯入中...' : '寫入雲端名冊'}</span>
                </button>
              </div>

              {rosterNotice && <div className="backup-notice">{rosterNotice}</div>}

              {/* 已匯入班級檢視 */}
              <div className="roster-inspect-block">
                <div className="roster-inspect-head">
                  <strong>已匯入班級清單</strong>
                  <select
                    className="select-input"
                    value={inspectClassId}
                    onChange={(e) => setInspectClassId(e.target.value)}
                  >
                    <option value="">-- 選擇班級檢視 --</option>
                    {rosterClasses.map((c) => (
                      <option key={c.classId} value={c.classId}>
                        {c.classId}（{c.count} 人）
                      </option>
                    ))}
                  </select>
                </div>

                {loadingRoster ? (
                  <div className="empty-state">讀取名冊中...</div>
                ) : inspectRows.length === 0 ? (
                  <div className="empty-state">尚未選擇班級，或該班尚無名冊紀錄。</div>
                ) : (
                  <div className="roster-list">
                    {inspectRows.map((entry) => (
                      <div key={entry.email} className="roster-row">
                        <span className="roster-seat">{entry.seatNo || '--'} 號</span>
                        <span className="roster-email">{entry.email}</span>
                        <button
                          type="button"
                          className="mini-icon-btn danger"
                          title="移出此班名冊"
                          onClick={() => handleDeleteRosterRow(entry)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : activeSubTab === 'battle' ? (
            <div className="teacher-panel-stack">
              <div className="cloud-info-box">
                <div className="cloud-info-head">
                  <Shield size={16} />
                  <strong>F12 即時對戰防外流權限控管（Spark 100 同時連線保護）</strong>
                </div>
                <p>
                  若網址外流至校外，外校生仍可免登入於本機離線刷題（0 消耗 Firebase
                  額度）；透過下方開關可隨時控管誰能使用即時對戰，確保上課帶班開團戰永遠暢通。
                </p>
              </div>

              <div className="battle-policy-grid">
                {[
                  {
                    id: 'open' as BattleAccessPolicy,
                    title: '🌐 全站開放對戰',
                    desc: '任何 Google 登入帳號皆可自由建立房間與加入對戰（適合課外自由推坑與跨班 PK）。'
                  },
                  {
                    id: 'host_roster_only' as BattleAccessPolicy,
                    title: '🏫 房主限名冊內（推薦平衡）',
                    desc: '僅教師與名冊內學生可建立房間；拿到 6 碼房號或 QR Code 的朋友登入即可加入（方便學生用私人 Gmail 或約友同樂）。'
                  },
                  {
                    id: 'roster_only' as BattleAccessPolicy,
                    title: '🔒 僅限名冊內對戰（最嚴格防外流）',
                    desc: '建立與加入房間皆限教師及已歸班名冊學生，將 100 同時連線免費額度 100% 保留給校內學生。'
                  }
                ].map((opt) => {
                  const active = battleConfig.accessPolicy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={savingBattlePolicy}
                      className={`battle-policy-option ${active ? 'active' : ''}`}
                      onClick={() => handleSelectBattlePolicy(opt.id)}
                    >
                      <div className="bpo-head">
                        <strong>{opt.title}</strong>
                        {active && <span className="bpo-active-tag">目前啟用</span>}
                      </div>
                      <p>{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {battlePolicyNotice && <div className="backup-notice">{battlePolicyNotice}</div>}

              {onOpenBattle && (
                <button
                  type="button"
                  className="primary-btn full-width"
                  onClick={() => {
                    onClose();
                    onOpenBattle();
                  }}
                >
                  <Zap size={16} />
                  <span>前往死神即時對戰（開啟老師主持投影房）</span>
                </button>
              )}
            </div>
          ) : (
            <div className="teacher-panel-stack">
              <div className="cloud-info-box">
                <div className="cloud-info-head">
                  <Shield size={16} />
                  <strong>F13 不雅暱稱／異常作弊審核佇列</strong>
                </div>
                <p>
                  除了此處審核學生檢舉外，老師在「🏆 死神排行榜」中點任意玩家旁的「🛡️ 管理」也能當場改名、鎖定暱稱或踢出排行榜，即時生效！
                </p>
              </div>

              <div className="teacher-summary-bar">
                <div className="teacher-filter-row">
                  <button
                    type="button"
                    className={`choice-pill ${reportFilter === 'pending' ? 'active' : ''}`}
                    onClick={() => setReportFilter('pending')}
                  >
                    待處理（{pendingReportCount}）
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${reportFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setReportFilter('all')}
                  >
                    全部案件（{modReports.length}）
                  </button>
                </div>
                <button
                  type="button"
                  className="secondary-btn compact"
                  disabled={loadingMod}
                  onClick={() => void loadModerationData()}
                >
                  <RefreshCw size={13} className={loadingMod ? 'spin-icon' : ''} />
                  <span>重整佇列</span>
                </button>
              </div>

              {modNotice && <div className="backup-notice">{modNotice}</div>}

              {loadingMod ? (
                <div className="empty-state">讀取審核資料中...</div>
              ) : visibleModReports.length === 0 ? (
                <div className="empty-state">
                  {reportFilter === 'pending'
                    ? '目前沒有待處理的檢舉案件，校園排行榜一切乾淨！'
                    : '尚無任何檢舉紀錄。'}
                </div>
              ) : (
                <div className="mod-report-list">
                  {visibleModReports.map((rpt) => {
                    const busyRow = modActionBusyId === rpt.id;
                    return (
                      <div key={rpt.id} className={`mod-report-card status-${rpt.status}`}>
                        <div className="mrc-head">
                          <div>
                            <strong>被檢舉：{rpt.targetNickname}</strong>
                            {rpt.targetClassId && (
                              <span className="lb-class-pill">{rpt.targetClassId}</span>
                            )}
                          </div>
                          <span className={`mrc-status ${rpt.status}`}>
                            {rpt.status === 'pending'
                              ? '待處理'
                              : rpt.status === 'resolved'
                                ? '已處置'
                                : '已核駁'}
                          </span>
                        </div>
                        <div className="mrc-meta">
                          <span>原因：{REPORT_REASON_LABELS[rpt.reason]}</span>
                          <span>來源：{rpt.source === 'battle' ? '即時對戰' : '排行榜'}</span>
                          <span>檢舉人：{rpt.reporterNickname}</span>
                        </div>
                        {rpt.note && <p className="mrc-note">補充說明：{rpt.note}</p>}
                        {rpt.actionTaken && (
                          <p className="mrc-action-log">處置結果：{rpt.actionTaken}</p>
                        )}
                        {rpt.status === 'pending' && (
                          <div className="lb-mod-actions">
                            <button
                              type="button"
                              className="secondary-btn compact"
                              disabled={busyRow}
                              onClick={() =>
                                void handleResolveReportWithAction(rpt, {
                                  resetNickname: true,
                                  lockNickname: true
                                })
                              }
                            >
                              重置暱稱＋鎖定
                            </button>
                            <button
                              type="button"
                              className="ghost-btn danger-ghost compact-btn"
                              disabled={busyRow}
                              onClick={() =>
                                void handleResolveReportWithAction(rpt, {
                                  banFromLeaderboard: true
                                })
                              }
                            >
                              暫停上榜
                            </button>
                            <button
                              type="button"
                              className="primary-btn compact"
                              disabled={busyRow}
                              onClick={() =>
                                void handleResolveReportWithAction(rpt, {
                                  resetNickname: true,
                                  lockNickname: true,
                                  banFromLeaderboard: true
                                })
                              }
                            >
                              重置＋鎖定＋踢榜
                            </button>
                            <button
                              type="button"
                              className="ghost-btn compact-btn"
                              disabled={busyRow}
                              onClick={() => void handleDismissReport(rpt)}
                            >
                              核駁結案
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 已受限名單管理 */}
              <div className="mod-restricted-section">
                <div className="mrc-head">
                  <strong>已受限帳號名單（{restrictedUsers.length} 人）</strong>
                </div>
                {restrictedUsers.length === 0 ? (
                  <p className="modal-sub">目前沒有被鎖定暱稱或暫停上榜的學生。</p>
                ) : (
                  <div className="mod-report-list">
                    {restrictedUsers.map((u) => {
                      const busyU = modActionBusyId === u.uid;
                      return (
                        <div key={u.uid} className="mod-report-card">
                          <div className="mrc-head">
                            <div>
                              <strong>{u.nickname}</strong>
                              {u.classId && <span className="lb-class-pill">{u.classId}</span>}
                            </div>
                            <div className="mrc-tags">
                              {u.nicknameLocked && <span className="mrc-status pending">暱稱鎖定</span>}
                              {u.isBannedFromLeaderboard && (
                                <span className="mrc-status dismissed">暫停上榜</span>
                              )}
                            </div>
                          </div>
                          <div className="lb-mod-actions">
                            {u.nicknameLocked && (
                              <button
                                type="button"
                                className="secondary-btn compact"
                                disabled={busyU}
                                onClick={() =>
                                  void handleRestoreRestrictedUser(u.uid, { lockNickname: false })
                                }
                              >
                                解鎖暱稱
                              </button>
                            )}
                            {u.isBannedFromLeaderboard && (
                              <button
                                type="button"
                                className="secondary-btn compact"
                                disabled={busyU}
                                onClick={() =>
                                  void handleRestoreRestrictedUser(u.uid, {
                                    banFromLeaderboard: false
                                  })
                                }
                              >
                                恢復公開上榜
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
