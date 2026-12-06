import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  FileText,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  X
} from 'lucide-react';
import { BOOKS_BY_ID, READY_BOOKS } from '../data/books';
import { EXAM_PACKS, ExamPackId } from '../data/examPacks';
import { ConceptUserRecord, ReadyBookId } from '../types';
import {
  buildMarkdownDocument,
  buildMarkdownFileName,
  buildWorksheet,
  ExportLaunchPreset,
  ExportScopeKind,
  ExportSortMode,
  MarkdownTemplate,
  resolveExportConcepts,
  WorksheetEdition,
  WorksheetFormat
} from '../utils/exportBuilder';
import { PrintableWorksheet } from './PrintableWorksheet';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  activeBookId: ReadyBookId;
  preset: ExportLaunchPreset | null;
  getRecord: (id: string) => ConceptUserRecord;
}

const COUNT_OPTIONS = [
  { label: '10 題', value: 10 },
  { label: '15 題', value: 15 },
  { label: '20 題', value: 20 },
  { label: '30 題', value: 30 },
  { label: '全部', value: 999 }
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  activeBookId,
  preset,
  getRecord
}) => {
  const [activeTab, setActiveTab] = useState<'worksheet' | 'markdown'>('worksheet');

  // 範圍與篩選狀態
  const [scopeKind, setScopeKind] = useState<ExportScopeKind>('units');
  const [bookId, setBookId] = useState<ReadyBookId>(activeBookId);
  const [selectedUnits, setSelectedUnits] = useState<number[]>([]);
  const [packId, setPackId] = useState<ExamPackId>('gsat_a');
  const [onlyHighImportance, setOnlyHighImportance] = useState(false);
  const [sortMode, setSortMode] = useState<ExportSortMode>('unit');
  const [maxCount, setMaxCount] = useState<number>(15);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now() & 0x7fffffff);

  // 小考卷排版設定
  const [worksheetFormat, setWorksheetFormat] = useState<WorksheetFormat>('cloze');
  const [edition, setEdition] = useState<WorksheetEdition>('both');
  const [previewSubEdition, setPreviewSubEdition] = useState<'student' | 'teacher'>('student');
  const [columns, setColumns] = useState<1 | 2>(1);
  const [includeClozeOptions, setIncludeClozeOptions] = useState(false);
  const [showConceptCodes, setShowConceptCodes] = useState(false);
  const [showStudentHeader, setShowStudentHeader] = useState(true);
  const [includeQrCode, setIncludeQrCode] = useState(true);
  const [customTitleInput, setCustomTitleInput] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Markdown 設定
  const [mdTemplate, setMdTemplate] = useState<MarkdownTemplate>('obsidian-full');
  const [includeFrontmatter, setIncludeFrontmatter] = useState(true);
  const [includeExampleAndPitfall, setIncludeExampleAndPitfall] = useState(true);
  const [includePersonalNotes, setIncludePersonalNotes] = useState(true);
  const [copiedMd, setCopiedMd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // 開啟或帶入不同 preset 時同步初始化範圍
  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setCopiedMd(false);
    setCustomTitleInput('');
    setShuffleSeed(Date.now() & 0x7fffffff);

    const targetBookId = preset?.bookId ?? activeBookId;
    const targetBook = BOOKS_BY_ID[targetBookId] ?? BOOKS_BY_ID.math2;
    const defaultPresetUnits =
      targetBook.examPresets[0]?.units ?? targetBook.units.slice(0, 3).map((u) => u.unitNumber);

    setBookId(targetBookId);
    setActiveTab(preset?.initialTab ?? 'worksheet');

    if (preset) {
      setScopeKind(preset.scopeKind);
      if (preset.units && preset.units.length > 0) {
        setSelectedUnits(preset.units);
      } else {
        setSelectedUnits(defaultPresetUnits);
      }
      if (preset.packId) {
        setPackId(preset.packId);
      }
      if (
        preset.scopeKind === 'due' ||
        preset.scopeKind === 'weak' ||
        preset.scopeKind === 'allWeak' ||
        preset.scopeKind === 'starred' ||
        preset.scopeKind === 'allStarred' ||
        preset.scopeKind === 'custom'
      ) {
        setMaxCount(999);
        setSortMode(preset.scopeKind === 'weak' || preset.scopeKind === 'allWeak' ? 'wrongFirst' : 'unit');
      } else {
        setMaxCount(15);
        setSortMode('unit');
      }
    } else {
      setScopeKind('units');
      setSelectedUnits(defaultPresetUnits);
      setMaxCount(15);
      setSortMode('unit');
    }
  }, [open, preset, activeBookId]);

  const currentBook = BOOKS_BY_ID[bookId] ?? BOOKS_BY_ID.math2;

  const selection = useMemo(
    () =>
      resolveExportConcepts(
        {
          scopeKind,
          bookId,
          selectedUnits,
          packId,
          customConcepts: preset?.customConcepts,
          customTitle: preset?.customTitle,
          onlyHighImportance,
          sortMode,
          maxCount,
          shuffleSeed
        },
        getRecord
      ),
    [
      scopeKind,
      bookId,
      selectedUnits,
      packId,
      preset,
      onlyHighImportance,
      sortMode,
      maxCount,
      shuffleSeed,
      getRecord
    ]
  );

  const effectiveTitle = customTitleInput.trim() || selection.defaultTitle;

  const worksheet = useMemo(
    () =>
      buildWorksheet({
        concepts: selection.concepts,
        format: worksheetFormat,
        includeClozeOptions,
        shuffleSeed
      }),
    [selection.concepts, worksheetFormat, includeClozeOptions, shuffleSeed]
  );

  const markdownContent = useMemo(
    () =>
      buildMarkdownDocument(selection.concepts, getRecord, {
        template: mdTemplate,
        includeFrontmatter,
        includeExampleAndPitfall,
        includePersonalNotes,
        title: effectiveTitle,
        scopeLabel: selection.scopeLabel
      }),
    [
      selection.concepts,
      selection.scopeLabel,
      getRecord,
      mdTemplate,
      includeFrontmatter,
      includeExampleAndPitfall,
      includePersonalNotes,
      effectiveTitle
    ]
  );

  // 離線產生考卷右上角 QR Code
  useEffect(() => {
    let cancelled = false;
    if (!open || !includeQrCode || !selection.shareUrl) {
      setQrDataUrl('');
      return;
    }

    QRCode.toDataURL(selection.shareUrl, {
      width: 180,
      margin: 1,
      color: {
        dark: '#111827',
        light: '#ffffff'
      }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [open, includeQrCode, selection.shareUrl]);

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

  const handleBookChange = (nextBookId: ReadyBookId) => {
    setBookId(nextBookId);
    const nextBook = BOOKS_BY_ID[nextBookId];
    setSelectedUnits(nextBook.examPresets[0]?.units ?? nextBook.units.map((u) => u.unitNumber));
  };

  const toggleUnit = (uNum: number) => {
    setSelectedUnits((prev) =>
      prev.includes(uNum) ? prev.filter((n) => n !== uNum) : [...prev, uNum].sort((a, b) => a - b)
    );
  };

  const handlePrint = () => {
    if (worksheet.totalItems === 0) return;
    const prevTitle = document.title;
    const suffix =
      edition === 'student' ? '（學生卷）' : edition === 'teacher' ? '（教師解答卷）' : '（學生＋解答卷）';
    document.title = `${effectiveTitle}${suffix}`;

    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    window.setTimeout(restore, 1800);
  };

  const handleCopyMarkdown = async () => {
    if (selection.concepts.length === 0) return;
    try {
      await navigator.clipboard.writeText(markdownContent);
      setCopiedMd(true);
      setNotice('已複製 Markdown 複習單，可直接貼入 Obsidian 筆記！');
      window.setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      setNotice('瀏覽器不支援自動複製，請改用下方「下載 .md 檔案」。');
    }
  };

  const handleDownloadMarkdown = () => {
    if (selection.concepts.length === 0) return;
    const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildMarkdownFileName(selection.fileSlug);
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`已下載 ${buildMarkdownFileName(selection.fileSlug)}`);
  };

  const hasCustomPreset = Boolean(preset?.customConcepts && preset.customConcepts.length > 0);
  const mdLinesCount = markdownContent.split('\n').length;

  return (
    <>
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal-sheet export-modal-sheet" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div className="share-modal-head-title">
              <div className="share-title-row">
                <Printer size={19} className="icon-red" />
                <h3>小考卷列印＆Markdown 匯出</h3>
              </div>
              <p className="modal-sub">
                A4 學生／教師解答卷一鍵列印・Obsidian 完整保留 $LaTeX$ 與 CON- 編碼
              </p>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="關閉匯出視窗">
              <X size={20} />
            </button>
          </div>

          <div className="modal-body export-modal-body">
            {/* 輸出分頁切換 */}
            <div className="help-role-tabs" role="tablist" aria-label="選擇輸出格式">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'worksheet'}
                className={`share-mode-btn ${activeTab === 'worksheet' ? 'active' : ''}`}
                onClick={() => setActiveTab('worksheet')}
              >
                <Printer size={15} />
                <span>A4 列印小考卷</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'markdown'}
                className={`share-mode-btn ${activeTab === 'markdown' ? 'active' : ''}`}
                onClick={() => setActiveTab('markdown')}
              >
                <FileText size={15} />
                <span>Obsidian Markdown</span>
              </button>
            </div>

            {/* 共用範圍選擇區 */}
            <section className="export-config-card">
              <div className="export-card-head">
                <span className="export-card-title">
                  <SlidersHorizontal size={14} />
                  <span>1. 選擇觀念範圍與抽題規則</span>
                </span>
                <span className="export-count-pill">
                  已納入 <strong>{selection.concepts.length}</strong> / {selection.totalMatched} 則
                </span>
              </div>

              <div className="export-scope-pills">
                {hasCustomPreset && (
                  <button
                    type="button"
                    className={`choice-pill ${scopeKind === 'custom' ? 'active' : ''}`}
                    onClick={() => setScopeKind('custom')}
                  >
                    <Sparkles size={13} />
                    <span>{preset?.customTitle ?? '目前篩選'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'units' ? 'active' : ''}`}
                  onClick={() => setScopeKind('units')}
                >
                  指定單元
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'due' ? 'active' : ''}`}
                  onClick={() => setScopeKind('due')}
                >
                  ⏰ 今日待斬 (SRS)
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'weak' ? 'active' : ''}`}
                  onClick={() => setScopeKind('weak')}
                >
                  本冊錯題本
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'allWeak' ? 'active' : ''}`}
                  onClick={() => setScopeKind('allWeak')}
                >
                  跨冊總錯題
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'starred' ? 'active' : ''}`}
                  onClick={() => setScopeKind('starred')}
                >
                  本冊 ★ 收藏
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'allStarred' ? 'active' : ''}`}
                  onClick={() => setScopeKind('allStarred')}
                >
                  全站 ★ 收藏
                </button>
                <button
                  type="button"
                  className={`choice-pill ${scopeKind === 'pack' ? 'active' : ''}`}
                  onClick={() => setScopeKind('pack')}
                >
                  學測／分科跨冊
                </button>
              </div>

              {/* 冊別與單元選擇（指定單元／本冊錯題／本冊收藏時顯示冊別） */}
              {(scopeKind === 'units' || scopeKind === 'weak' || scopeKind === 'starred') && (
                <div className="export-sub-row">
                  <label className="export-inline-label">
                    <span>冊別</span>
                    <select
                      className="select-input"
                      value={bookId}
                      onChange={(e) => handleBookChange(e.target.value as ReadyBookId)}
                    >
                      {READY_BOOKS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.shortTitle}（{b.concepts.length} 則）
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {scopeKind === 'units' && (
                <div className="export-units-picker">
                  <div className="export-presets-row">
                    {currentBook.examPresets.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className="mini-preset-btn"
                        onClick={() => setSelectedUnits([...p.units])}
                      >
                        {p.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="mini-preset-btn"
                      onClick={() =>
                        setSelectedUnits(currentBook.units.map((u) => u.unitNumber))
                      }
                    >
                      全冊
                    </button>
                  </div>
                  <div className="export-unit-chips">
                    {currentBook.units.map((u) => {
                      const active = selectedUnits.includes(u.unitNumber);
                      return (
                        <button
                          key={u.unitNumber}
                          type="button"
                          className={`unit-toggle-chip ${active ? 'active' : ''}`}
                          onClick={() => toggleUnit(u.unitNumber)}
                        >
                          U{String(u.unitNumber).padStart(2, '0')} {u.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {scopeKind === 'pack' && (
                <div className="export-scope-pills">
                  {EXAM_PACKS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`choice-pill ${packId === p.id ? 'active' : ''}`}
                      onClick={() => setPackId(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              )}

              {/* 題數、排序、必考篩選 */}
              <div className="export-controls-grid">
                <label className="export-inline-label">
                  <span>題數上限</span>
                  <select
                    className="select-input"
                    value={maxCount}
                    onChange={(e) => setMaxCount(Number(e.target.value))}
                  >
                    {COUNT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="export-inline-label">
                  <span>排序方式</span>
                  <select
                    className="select-input"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as ExportSortMode)}
                  >
                    <option value="unit">依課本單元順序</option>
                    <option value="wrongFirst">曾錯次數高優先</option>
                    <option value="random">隨機洗牌抽題</option>
                  </select>
                </label>

                <label className="export-check-pill">
                  <input
                    type="checkbox"
                    checked={onlyHighImportance}
                    onChange={(e) => setOnlyHighImportance(e.target.checked)}
                  />
                  <span>只挑核心必考</span>
                </label>

                <button
                  type="button"
                  className="ghost-btn compact-btn"
                  onClick={() => setShuffleSeed((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0)}
                  title="重新洗牌題目與選項順序（學生卷與教師卷仍維持 100% 同步）"
                >
                  <RefreshCw size={13} />
                  <span>重擲題序</span>
                </button>
              </div>
            </section>

            {/* 分頁 A：列印 A4 小考卷 */}
            {activeTab === 'worksheet' ? (
              <>
                <section className="export-config-card">
                  <div className="export-card-head">
                    <span className="export-card-title">
                      <Printer size={14} />
                      <span>2. 小考卷排版與版本設定</span>
                    </span>
                  </div>

                  <div className="export-title-input-row">
                    <input
                      type="text"
                      className="export-text-input"
                      value={customTitleInput}
                      onChange={(e) => setCustomTitleInput(e.target.value)}
                      placeholder={`考卷標題（預設：${selection.defaultTitle}）`}
                    />
                  </div>

                  <div className="export-option-group">
                    <span className="export-group-label">考卷形式</span>
                    <div className="export-scope-pills">
                      <button
                        type="button"
                        className={`choice-pill ${worksheetFormat === 'cloze' ? 'active' : ''}`}
                        onClick={() => setWorksheetFormat('cloze')}
                      >
                        條件填充卷
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${worksheetFormat === 'mixed' ? 'active' : ''}`}
                        onClick={() => setWorksheetFormat('mixed')}
                      >
                        綜合小考（選＋填＋是）
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${worksheetFormat === 'recall' ? 'active' : ''}`}
                        onClick={() => setWorksheetFormat('recall')}
                      >
                        公式定義默寫卷
                      </button>
                    </div>
                  </div>

                  <div className="export-option-group">
                    <span className="export-group-label">列印版本</span>
                    <div className="export-scope-pills">
                      <button
                        type="button"
                        className={`choice-pill ${edition === 'student' ? 'active' : ''}`}
                        onClick={() => setEdition('student')}
                      >
                        僅學生卷
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${edition === 'teacher' ? 'active' : ''}`}
                        onClick={() => setEdition('teacher')}
                      >
                        僅教師解答卷
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${edition === 'both' ? 'active' : ''}`}
                        onClick={() => setEdition('both')}
                      >
                        一次印雙份（自動換頁）
                      </button>
                    </div>
                  </div>

                  <div className="export-toggles-wrap">
                    <label className="export-check-pill">
                      <input
                        type="checkbox"
                        checked={columns === 2}
                        onChange={(e) => setColumns(e.target.checked ? 2 : 1)}
                      />
                      <span>雙欄省紙排版</span>
                    </label>
                    {worksheetFormat !== 'recall' && (
                      <label className="export-check-pill">
                        <input
                          type="checkbox"
                          checked={includeClozeOptions}
                          onChange={(e) => setIncludeClozeOptions(e.target.checked)}
                        />
                        <span>填充題附選項提示</span>
                      </label>
                    )}
                    <label className="export-check-pill">
                      <input
                        type="checkbox"
                        checked={showConceptCodes}
                        onChange={(e) => setShowConceptCodes(e.target.checked)}
                      />
                      <span>學生卷也印 CON- 編碼</span>
                    </label>
                    <label className="export-check-pill">
                      <input
                        type="checkbox"
                        checked={showStudentHeader}
                        onChange={(e) => setShowStudentHeader(e.target.checked)}
                      />
                      <span>印班級座號姓名欄</span>
                    </label>
                    {selection.shareUrl && (
                      <label className="export-check-pill">
                        <input
                          type="checkbox"
                          checked={includeQrCode}
                          onChange={(e) => setIncludeQrCode(e.target.checked)}
                        />
                        <span>右上角附線上複習 QR</span>
                      </label>
                    )}
                  </div>
                </section>

                {/* A4 即時預覽框 */}
                {selection.concepts.length === 0 ? (
                  <div className="export-empty-box">
                    目前選擇的範圍尚無觀念（若選錯題本或星號收藏，請先完成測驗或標記星號，或改選「指定單元」）。
                  </div>
                ) : (
                  <>
                    <div className="export-preview-bar">
                      <span className="export-preview-label">
                        A4 列印預覽（所見即所得・共 {worksheet.totalItems} 題）
                      </span>
                      {edition === 'both' && (
                        <div className="preview-switch">
                          <button
                            type="button"
                            className={`mini-tab ${previewSubEdition === 'student' ? 'active' : ''}`}
                            onClick={() => setPreviewSubEdition('student')}
                          >
                            預覽學生卷
                          </button>
                          <button
                            type="button"
                            className={`mini-tab ${previewSubEdition === 'teacher' ? 'active' : ''}`}
                            onClick={() => setPreviewSubEdition('teacher')}
                          >
                            預覽教師卷
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="ws-preview-viewport">
                      <PrintableWorksheet
                        worksheet={worksheet}
                        title={effectiveTitle}
                        subtitle={selection.defaultSubtitle}
                        scopeLabel={selection.scopeLabel}
                        format={worksheetFormat}
                        edition={edition}
                        columns={columns}
                        showConceptCodes={showConceptCodes}
                        showStudentHeader={showStudentHeader}
                        qrDataUrl={includeQrCode ? qrDataUrl : undefined}
                        previewSubEdition={previewSubEdition}
                      />
                    </div>

                    <div className="export-action-bar">
                      <button
                        type="button"
                        className="primary-btn full-width"
                        onClick={handlePrint}
                      >
                        <Printer size={16} />
                        <span>
                          列印 A4 考卷 / 另存 PDF（
                          {edition === 'student'
                            ? '學生卷'
                            : edition === 'teacher'
                              ? '教師解答卷'
                              : '學生卷＋教師解答卷'}
                          ）
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              /* 分頁 B：Obsidian Markdown 複習單 */
              <>
                <section className="export-config-card">
                  <div className="export-card-head">
                    <span className="export-card-title">
                      <FileText size={14} />
                      <span>2. Markdown 複習單格式</span>
                    </span>
                    <span className="export-count-pill">
                      {mdLinesCount} 行・保留 $LaTeX$ 與 CON-
                    </span>
                  </div>

                  <div className="export-title-input-row">
                    <input
                      type="text"
                      className="export-text-input"
                      value={customTitleInput}
                      onChange={(e) => setCustomTitleInput(e.target.value)}
                      placeholder={`筆記標題（預設：${selection.defaultTitle}）`}
                    />
                  </div>

                  <div className="export-scope-pills">
                    <button
                      type="button"
                      className={`choice-pill ${mdTemplate === 'obsidian-full' ? 'active' : ''}`}
                      onClick={() => setMdTemplate('obsidian-full')}
                    >
                      Obsidian 完整複習單
                    </button>
                    <button
                      type="button"
                      className={`choice-pill ${mdTemplate === 'obsidian-quiz' ? 'active' : ''}`}
                      onClick={() => setMdTemplate('obsidian-quiz')}
                    >
                      摺疊自測清單（Callout）
                    </button>
                    <button
                      type="button"
                      className={`choice-pill ${mdTemplate === 'table' ? 'active' : ''}`}
                      onClick={() => setMdTemplate('table')}
                    >
                      精簡速查表（Table）
                    </button>
                  </div>

                  <div className="export-toggles-wrap">
                    <label className="export-check-pill">
                      <input
                        type="checkbox"
                        checked={includeFrontmatter}
                        onChange={(e) => setIncludeFrontmatter(e.target.checked)}
                      />
                      <span>附 YAML 屬性表頭</span>
                    </label>
                    {mdTemplate !== 'table' && (
                      <>
                        <label className="export-check-pill">
                          <input
                            type="checkbox"
                            checked={includeExampleAndPitfall}
                            onChange={(e) => setIncludeExampleAndPitfall(e.target.checked)}
                          />
                          <span>含標準範例與死神陷阱</span>
                        </label>
                        <label className="export-check-pill">
                          <input
                            type="checkbox"
                            checked={includePersonalNotes}
                            onChange={(e) => setIncludePersonalNotes(e.target.checked)}
                          />
                          <span>含個人口訣／筆記</span>
                        </label>
                      </>
                    )}
                  </div>
                </section>

                {selection.concepts.length === 0 ? (
                  <div className="export-empty-box">
                    目前選擇的範圍尚無觀念可匯出，請調整上方篩選條件。
                  </div>
                ) : (
                  <>
                    <textarea
                      className="export-md-preview"
                      readOnly
                      value={markdownContent}
                      aria-label="Markdown 匯出預覽"
                    />
                    <div className="export-action-bar two-cols">
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={handleCopyMarkdown}
                      >
                        {copiedMd ? <Check size={16} /> : <Copy size={16} />}
                        <span>{copiedMd ? '已複製到剪貼簿' : '一鍵複製 Markdown'}</span>
                      </button>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={handleDownloadMarkdown}
                      >
                        <Download size={16} />
                        <span>下載 .md 檔案</span>
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {notice && <div className="backup-notice">{notice}</div>}
          </div>
        </div>
      </div>

      {/* 專用列印 Portal：平常隱藏，呼叫 window.print() 時成為唯一顯示的純白 A4 紙面 */}
      {typeof document !== 'undefined' &&
        worksheet.totalItems > 0 &&
        createPortal(
          <div className="print-only-portal" aria-hidden="true">
            <PrintableWorksheet
              worksheet={worksheet}
              title={effectiveTitle}
              subtitle={selection.defaultSubtitle}
              scopeLabel={selection.scopeLabel}
              format={worksheetFormat}
              edition={edition}
              columns={columns}
              showConceptCodes={showConceptCodes}
              showStudentHeader={showStudentHeader}
              qrDataUrl={includeQrCode ? qrDataUrl : undefined}
              isPrintTarget
            />
          </div>,
          document.body
        )}
    </>
  );
};
