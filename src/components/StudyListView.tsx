import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileEdit,
  Flame,
  Printer,
  Search,
  Share2,
  ShieldAlert,
  Star
} from 'lucide-react';
import { allConcepts } from '../data/books';
import {
  BookUnitMeta,
  ConceptCategory,
  ConceptItem,
  ConceptUserRecord,
  GsatPracticePreset,
  MaskMode,
  MasteryLevel
} from '../types';
import { MathFormula, MathText } from './MathText';
import { ConceptGsatPanel } from './ConceptGsatPanel';
import { ExportLaunchPreset } from '../utils/exportBuilder';
import { formatSrsBadge, isConceptDueForReview } from '../utils/srsEngine';

export type StudyListStatusFilter = 'all' | 'starred' | 'weak' | 'new' | 'due';

interface StudyListViewProps {
  bookTitle: string;
  concepts: ConceptItem[];
  units: BookUnitMeta[];
  initialUnitFilter: number | 'all';
  initialStatusFilter?: StudyListStatusFilter;
  focusConceptId?: string | null;
  onClearFocusConcept?: () => void;
  getRecord: (id: string) => ConceptUserRecord;
  onToggleStar: (id: string) => void;
  onSetMastery: (id: string, mastery: MasteryLevel) => void;
  onSaveNote: (id: string, note: string) => void;
  onShareConcept: (concept: ConceptItem) => void;
  onOpenExport: (preset?: ExportLaunchPreset) => void;
  onOpenGsatPractice: (preset?: GsatPracticePreset) => void;
}

const CATEGORIES: Array<'全部' | ConceptCategory> = [
  '全部',
  '定義',
  '定理',
  '公式',
  '性質',
  '專有名詞',
  '方法'
];

export const StudyListView: React.FC<StudyListViewProps> = ({
  bookTitle,
  concepts,
  units,
  initialUnitFilter,
  initialStatusFilter = 'all',
  focusConceptId,
  onClearFocusConcept,
  getRecord,
  onToggleStar,
  onSetMastery,
  onSaveNote,
  onShareConcept,
  onOpenExport,
  onOpenGsatPractice
}) => {
  const [unitFilter, setUnitFilter] = useState<number | 'all'>(initialUnitFilter);
  const [categoryFilter, setCategoryFilter] = useState<'全部' | ConceptCategory>('全部');
  const [statusFilter, setStatusFilter] = useState<StudyListStatusFilter>(initialStatusFilter);
  const [maskMode, setMaskMode] = useState<MaskMode>('none');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(focusConceptId ?? null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchAllBooks, setSearchAllBooks] = useState(false);

  const handleCopyId = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      navigator.clipboard?.writeText(id);
    } catch {
      // 忽略不支援剪貼簿之環境
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1500);
  };

  // 當使用者從單元庫切換不同單元或點擊「今日待斬清單」進入時同步篩選
  useEffect(() => {
    setUnitFilter(initialUnitFilter);
  }, [initialUnitFilter]);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  // 透過分享連結直達單一觀念時：自動展開並捲動定位
  useEffect(() => {
    if (!focusConceptId) return;
    setCategoryFilter('全部');
    setStatusFilter('all');
    setSearchQuery('');
    setMaskMode('none');
    setExpandedId(focusConceptId);

    const timer = window.setTimeout(() => {
      const el = document.getElementById(`concept-card-${focusConceptId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);

    return () => window.clearTimeout(timer);
  }, [focusConceptId]);

  const { filteredConcepts, isCrossBookIdSearch } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const isCodeQuery = /^con-[\da-z-]+$/i.test(q) || /^u\d{2}-\d{2}$/i.test(q);
    const useAllBooks = searchAllBooks && q.length > 0;

    const inCurrentBook = (useAllBooks ? allConcepts : concepts).filter((item) => {
      if (!isCodeQuery) {
        if (!useAllBooks && unitFilter !== 'all' && item.unitNumber !== unitFilter) return false;
        if (categoryFilter !== '全部' && item.category !== categoryFilter) return false;

        const rec = getRecord(item.id);
        if (statusFilter === 'due' && !isConceptDueForReview(rec)) return false;
        if (statusFilter === 'starred' && !rec.starred) return false;
        if (statusFilter === 'weak' && rec.mastery !== 'learning' && rec.wrongCount === 0) {
          return false;
        }
        if (statusFilter === 'new' && rec.mastery !== 'new') return false;
      }

      if (q) {
        const hay = `${item.id} ${item.name} ${item.enName} ${item.section} ${item.statement} ${item.curriculumCodes.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (inCurrentBook.length === 0 && /^con-/i.test(q)) {
      const crossBookMatches = allConcepts.filter((item) => item.id.toLowerCase().includes(q));
      if (crossBookMatches.length > 0) {
        return { filteredConcepts: crossBookMatches, isCrossBookIdSearch: true };
      }
    }

    return { filteredConcepts: inCurrentBook, isCrossBookIdSearch: useAllBooks };
  }, [concepts, unitFilter, categoryFilter, statusFilter, searchQuery, searchAllBooks, getRecord]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleMaskChange = (mode: MaskMode) => {
    setMaskMode(mode);
    setRevealedIds({});
  };

  const masteryLabel = (m: MasteryLevel) => {
    if (m === 'mastered') return '已精熟';
    if (m === 'learning') return '需加強';
    return '未學習';
  };

  return (
    <div className="view-container">
      {/* 死神單字經典：一鍵遮罩控制列 */}
      <div className="sticky-toolbar">
        <div className="mask-segmented" role="group" aria-label="背誦遮罩模式">
          <button
            className={`seg-btn ${maskMode === 'none' ? 'active' : ''}`}
            onClick={() => handleMaskChange('none')}
          >
            <Eye size={14} />
            <span>全顯示</span>
          </button>
          <button
            className={`seg-btn ${maskMode === 'hide-statement' ? 'active' : ''}`}
            onClick={() => handleMaskChange('hide-statement')}
          >
            <EyeOff size={14} />
            <span>遮敘述（看名背式）</span>
          </button>
          <button
            className={`seg-btn ${maskMode === 'hide-name' ? 'active' : ''}`}
            onClick={() => handleMaskChange('hide-name')}
          >
            <EyeOff size={14} />
            <span>遮名稱（看式猜名）</span>
          </button>
        </div>

        {/* 搜尋與單元切換 */}
        <div className="filter-row">
          <div className="search-box">
            <Search size={15} className="muted-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋定義、課綱碼或觀念編碼（如 CON-10-1-U01-19）..."
            />
          </div>
          <select
            className="unit-select"
            value={unitFilter === 'all' ? 'all' : String(unitFilter)}
            onChange={(e) =>
              setUnitFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
          >
            <option value="all">全部單元（{concepts.length}）</option>
            {units.map((u) => (
              <option key={u.unitNumber} value={String(u.unitNumber)}>
                U{String(u.unitNumber).padStart(2, '0')} {u.title}
              </option>
            ))}
          </select>
        </div>

        <label className="search-all-toggle">
          <input
            type="checkbox"
            checked={searchAllBooks}
            onChange={(e) => setSearchAllBooks(e.target.checked)}
          />
          <span>關鍵字搜尋範圍延伸至全 10 冊（學測／分科總複習用）</span>
        </label>

        {/* 類型膠囊列 */}
        <div className="chip-scroll">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              className={`filter-chip ${categoryFilter === cat ? 'active' : ''}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* 熟悉度篩選列 */}
        <div className="status-filter-row">
          <button
            className={`mini-tab ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            全部 ({filteredConcepts.length})
          </button>
          <button
            className={`mini-tab ${statusFilter === 'due' ? 'active' : ''}`}
            onClick={() => setStatusFilter('due')}
          >
            ⏰ 今日待練
          </button>
          <button
            className={`mini-tab ${statusFilter === 'starred' ? 'active' : ''}`}
            onClick={() => setStatusFilter('starred')}
          >
            ★ 收藏
          </button>
          <button
            className={`mini-tab ${statusFilter === 'weak' ? 'active' : ''}`}
            onClick={() => setStatusFilter('weak')}
          >
            不熟／錯題
          </button>
          <button
            className={`mini-tab ${statusFilter === 'new' ? 'active' : ''}`}
            onClick={() => setStatusFilter('new')}
          >
            未學習
          </button>
          <button
            type="button"
            className="mini-tab export-filtered-btn"
            disabled={filteredConcepts.length === 0}
            onClick={() => {
              const parts: string[] = [isCrossBookIdSearch ? '跨冊搜尋' : bookTitle];
              if (!isCrossBookIdSearch && unitFilter !== 'all') {
                parts.push(`U${String(unitFilter).padStart(2, '0')}`);
              }
              if (categoryFilter !== '全部') parts.push(categoryFilter);
              if (statusFilter === 'due') parts.push('今日待練');
              else if (statusFilter === 'starred') parts.push('星號收藏');
              else if (statusFilter === 'weak') parts.push('不熟錯題');
              else if (statusFilter === 'new') parts.push('未學習');
              if (searchQuery.trim()) parts.push(`「${searchQuery.trim()}」`);
              onOpenExport({
                scopeKind: 'custom',
                customConcepts: filteredConcepts,
                customTitle: parts.join('・')
              });
            }}
            title="將目前篩選出的觀念列印成小考卷或匯出 Obsidian Markdown"
          >
            <Printer size={12} />
            <span>匯出這批 ({filteredConcepts.length})</span>
          </button>
        </div>
      </div>

      {/* 觀念卡片列表 */}
      {focusConceptId && (
        <div className="cross-book-hint focus-link-banner">
          <span>已透過分享連結定位觀念：{focusConceptId}</span>
          {onClearFocusConcept && (
            <button
              type="button"
              className="text-link-btn"
              onClick={() => {
                onClearFocusConcept();
                setUnitFilter('all');
              }}
            >
              顯示全冊
            </button>
          )}
        </div>
      )}
      {isCrossBookIdSearch && (
        <div className="cross-book-hint">
          已跨冊搜尋全 10 冊（共找到 {filteredConcepts.length} 則）
        </div>
      )}
      {filteredConcepts.length === 0 ? (
        <div className="empty-state">
          <BookMarked size={36} className="muted-icon" />
          <p>沒有符合目前篩選條件的數學觀念。</p>
          <button
            className="secondary-btn"
            onClick={() => {
              setCategoryFilter('全部');
              setStatusFilter('all');
              setSearchQuery('');
              setUnitFilter('all');
            }}
          >
            重設所有篩選
          </button>
        </div>
      ) : (
        <div className="concept-list">
          {filteredConcepts.map((item) => {
            const rec = getRecord(item.id);
            const isExpanded = expandedId === item.id;
            const isFocused = focusConceptId === item.id;
            const isRevealed = Boolean(revealedIds[item.id]);
            const hideName = maskMode === 'hide-name' && !isRevealed;
            const hideStatement = maskMode === 'hide-statement' && !isRevealed;

            return (
              <article
                key={item.id}
                id={`concept-card-${item.id}`}
                className={`concept-card mastery-${rec.mastery} ${isExpanded ? 'expanded' : ''} ${
                  isFocused ? 'focused' : ''
                }`}
              >
                <div className="concept-card-top">
                  <div className="concept-badges">
                    {isCrossBookIdSearch && <span className="code-chip">{item.book}</span>}
                    <span className={`cat-badge cat-${item.category}`}>{item.category}</span>
                    <span className="unit-mini-tag">
                      U{String(item.unitNumber).padStart(2, '0')}・{item.section}
                    </span>
                    <button
                      type="button"
                      className={`concept-id-chip ${copiedId === item.id ? 'copied' : ''}`}
                      onClick={(e) => handleCopyId(item.id, e)}
                      title="點擊複製觀念編碼"
                    >
                      <span>{copiedId === item.id ? '已複製' : item.id}</span>
                      {copiedId === item.id ? <Check size={11} /> : <Copy size={11} />}
                    </button>
                    {item.importance === 3 && <span className="hot-tag">必考</span>}
                    {(() => {
                      const srsBadge = formatSrsBadge(rec);
                      return srsBadge.tone !== 'none' ? (
                        <span className={`srs-pill tone-${srsBadge.tone}`}>{srsBadge.label}</span>
                      ) : null;
                    })()}
                    {rec.wrongCount > 0 && (
                      <span className="wrong-tag">曾錯 {rec.wrongCount} 次</span>
                    )}
                  </div>

                  <div className="concept-top-actions">
                    <button
                      type="button"
                      className="share-icon-btn"
                      onClick={() => onShareConcept(item)}
                      title="分享此觀念連結與 QR Code"
                      aria-label={`分享 ${item.id} 連結與 QR Code`}
                    >
                      <Share2 size={16} />
                    </button>
                    <button
                      className={`star-btn ${rec.starred ? 'starred' : ''}`}
                      onClick={() => onToggleStar(item.id)}
                      aria-label="收藏書籤"
                    >
                      <Star size={17} fill={rec.starred ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </div>

                {/* 名稱列 */}
                <div
                  className="concept-header-area"
                  onClick={() => {
                    if (hideName) {
                      toggleReveal(item.id);
                    } else {
                      setExpandedId(isExpanded ? null : item.id);
                    }
                  }}
                >
                  {hideName ? (
                    <div className="mask-box name-mask">
                      <Eye size={15} />
                      <span>點擊揭曉觀念名稱</span>
                    </div>
                  ) : (
                    <div className="concept-name-wrap">
                      <h4 className="concept-name">
                        <MathText text={item.name} />
                      </h4>
                      <span className="concept-en">{item.enName}</span>
                    </div>
                  )}

                  {/* 代表符號／公式塊 */}
                  {!hideStatement && (
                    <div className="symbol-pill">
                      <MathFormula latex={item.symbol} />
                    </div>
                  )}
                </div>

                {/* 敘述區域（可被遮罩） */}
                <div
                  className="concept-statement-area"
                  onClick={() => {
                    if (hideStatement) {
                      toggleReveal(item.id);
                    } else {
                      setExpandedId(isExpanded ? null : item.id);
                    }
                  }}
                >
                  {hideStatement ? (
                    <div className="mask-box statement-mask">
                      <Eye size={15} />
                      <span>點擊揭曉公式與嚴謹敘述</span>
                    </div>
                  ) : (
                    <p className="statement-text">
                      <MathText text={item.statement} />
                    </p>
                  )}
                </div>

                {/* 底部快速操作列 */}
                <div className="concept-footer-bar">
                  <div className="mastery-pills">
                    {(['new', 'learning', 'mastered'] as MasteryLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        className={`mastery-pill ${lvl} ${rec.mastery === lvl ? 'active' : ''}`}
                        onClick={() => onSetMastery(item.id, lvl)}
                      >
                        {lvl === 'mastered' && <CheckCircle2 size={12} />}
                        {lvl === 'learning' && <Flame size={12} />}
                        <span>{masteryLabel(lvl)}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    className="expand-btn"
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  >
                    <span>{isExpanded ? '收合詳解' : '詳解與筆記'}</span>
                    {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                </div>

                {/* 展開詳解區 */}
                {isExpanded && (
                  <div className="concept-detail-panel">
                    <div className="detail-box condition-box">
                      <div className="detail-label">
                        <ShieldAlert size={15} />
                        <span>適用前提／限制條件</span>
                      </div>
                      <p>
                        <MathText text={item.conditions} />
                      </p>
                    </div>

                    <div className="detail-box">
                      <div className="detail-label">觀念解析</div>
                      <p>
                        <MathText text={item.explanation} />
                      </p>
                    </div>

                    <div className="detail-box example-box">
                      <div className="detail-label">標準範例</div>
                      <p>
                        <MathText text={item.example} />
                      </p>
                    </div>

                    <div className="detail-box pitfall-box">
                      <div className="detail-label">
                        <AlertTriangle size={15} />
                        <span>高頻陷阱（常見迷思）</span>
                      </div>
                      <p>
                        <MathText text={item.pitfall} />
                      </p>
                    </div>

                    <div className="detail-meta-row">
                      <span>對應 108 課綱：</span>
                      {item.curriculumCodes.map((c) => (
                        <span key={c} className="code-chip">
                          {c}
                        </span>
                      ))}
                    </div>

                    <ConceptGsatPanel
                      concept={item}
                      onOpenGsatPractice={onOpenGsatPractice}
                    />

                    <div className="note-editor">
                      <div className="detail-label">
                        <FileEdit size={14} />
                        <span>個人筆記（自動儲存）</span>
                      </div>
                      <textarea
                        rows={2}
                        value={rec.note}
                        onChange={(e) => onSaveNote(item.id, e.target.value)}
                        placeholder="記錄你的口訣、老師補充或常錯提醒..."
                      />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
