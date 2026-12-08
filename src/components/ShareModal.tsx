import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  QrCode,
  Share2,
  Sparkles,
  Swords,
  X
} from 'lucide-react';
import { BOOKS_BY_ID } from '../data/books';
import { EXAM_PACKS_BY_ID, formatSelectedBooksLabel } from '../data/examPacks';
import {
  buildConceptShareUrl,
  buildQuizShareUrl,
  buildUnitShareUrl,
  formatUnitNumbersCompact,
  QUIZ_CHALLENGE_LABELS,
  QUIZ_MODE_LABELS,
  ShareModalPayload
} from '../utils/shareLink';
import { MathText } from './MathText';

interface ShareModalProps {
  payload: ShareModalPayload | null;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ payload, onClose }) => {
  const [unitTab, setUnitTab] = useState<'quiz' | 'list' | 'flashcard'>('quiz');
  const [autostart, setAutostart] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // 每次開啟不同分享目標時重置狀態
  useEffect(() => {
    if (!payload) return;
    setUnitTab('quiz');
    setAutostart(true);
    setCopied(false);
    setStatusNotice(null);
  }, [payload]);

  const shareInfo = useMemo(() => {
    if (!payload) return null;

    if (payload.kind === 'concept') {
      const { concept } = payload;
      const url = buildConceptShareUrl(concept.id);
      const uCode = `U${String(concept.unitNumber).padStart(2, '0')}`;
      return {
        title: '分享單一觀念卡',
        subtitle: `${concept.book}・${uCode} ${concept.unitTitle}`,
        summaryLine: `${concept.id}｜${concept.category}`,
        conceptName: concept.name,
        url,
        fileName: `mathsprint-${concept.id}.png`,
        showUnitTabs: false,
        showAutostartToggle: false
      };
    }

    const book = BOOKS_BY_ID[payload.bookId];

    if (payload.kind === 'unit') {
      const unitMeta = book.units.find((u) => u.unitNumber === payload.unitNumber);
      const uCode = `U${String(payload.unitNumber).padStart(2, '0')}`;
      const tabText =
        unitTab === 'quiz' ? '單元測驗（10 題）' : unitTab === 'list' ? '背誦清單' : '閃卡快刷';
      const url = buildUnitShareUrl({
        bookId: payload.bookId,
        unitNumber: payload.unitNumber,
        tab: unitTab,
        autostart
      });
      return {
        title: '分享單元連結與 QR Code',
        subtitle: `${book.title}・${uCode} ${unitMeta?.title ?? ''}`,
        summaryLine:
          unitTab === 'quiz'
            ? `${book.title}｜${uCode}｜${tabText}${autostart ? '｜掃碼直接開考' : ''}`
            : `${book.title}｜${uCode}｜${tabText}`,
        conceptName: null,
        url,
        fileName: `mathsprint-${payload.bookId}-${uCode.toLowerCase()}-${unitTab}.png`,
        showUnitTabs: true,
        showAutostartToggle: unitTab === 'quiz'
      };
    }

    const scopeText =
      payload.scopeKind === 'weak'
        ? '不熟／錯題'
        : payload.scopeKind === 'starred'
          ? '★ 星號收藏'
          : payload.scopeKind === 'allWeak'
            ? '跨冊總錯題本'
            : payload.scopeKind === 'allStarred'
              ? '全 10 冊星號收藏'
              : payload.scopeKind === 'due'
                ? '今日待練（SRS 遺忘曲線）'
                : payload.scopeKind === 'bookDue'
                  ? '本冊今日待練'
                  : payload.scopeKind === 'books' && payload.selectedBooks?.length
                    ? `${payload.selectedBooks.length} 冊聯集抽考`
                    : payload.scopeKind === 'pack' && payload.packId
                      ? EXAM_PACKS_BY_ID[payload.packId].desc
                      : formatUnitNumbersCompact(payload.selectedUnits, book.units.length);
    const headText =
      payload.scopeKind === 'books' && payload.selectedBooks?.length
        ? formatSelectedBooksLabel(payload.selectedBooks)
        : payload.scopeKind === 'pack' && payload.packId
          ? EXAM_PACKS_BY_ID[payload.packId].label
          : payload.scopeKind === 'allWeak' ||
              payload.scopeKind === 'allStarred' ||
              payload.scopeKind === 'due'
            ? '全 10 冊'
            : book.title;
    const countText = payload.questionCount >= 999 ? '全部題目' : `${payload.questionCount} 題`;
    const challengeTag =
      payload.challenge && payload.challenge !== 'normal'
        ? `｜${QUIZ_CHALLENGE_LABELS[payload.challenge]}`
        : '';
    const url = buildQuizShareUrl({
      bookId: payload.bookId,
      scopeKind: payload.scopeKind,
      selectedUnits: payload.selectedUnits,
      packId: payload.packId,
      selectedBooks: payload.selectedBooks,
      mode: payload.mode,
      challenge: payload.challenge,
      questionCount: payload.questionCount,
      autostart
    });

    return {
      title: '派發這份速練測驗',
      subtitle: '投出 QR Code 或貼進班群，學生點開即同步相同範圍',
      summaryLine: `${headText}｜${scopeText}｜${QUIZ_MODE_LABELS[payload.mode]}${challengeTag}｜${countText}`,
      conceptName: null,
      url,
      fileName: `mathsprint-quiz-${payload.bookId}.png`,
      showUnitTabs: false,
      showAutostartToggle: true
    };
  }, [payload, unitTab, autostart]);

  useEffect(() => {
    if (!shareInfo) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(shareInfo.url, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [shareInfo]);

  if (!payload || !shareInfo) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareInfo.url);
      setCopied(true);
      setStatusNotice('已複製分享連結，可直接貼到 LINE 班群或簡報！');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusNotice('請手動長按或選取上方網址列複製。');
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = shareInfo.fileName;
    a.click();
    setStatusNotice('已下載高解析 QR Code（PNG），可直接貼進講義或簡報。');
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `數練速練 MathSprint｜${shareInfo.summaryLine}`,
        text: shareInfo.conceptName
          ? `數練速練觀念：${shareInfo.conceptName}（${shareInfo.summaryLine}）`
          : `數練速練派題：${shareInfo.summaryLine}`,
        url: shareInfo.url
      });
    } catch {
      // 使用者取消原生分享不提示錯誤
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet share-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              <QrCode size={18} className="icon-red" />
              <h3>{shareInfo.title}</h3>
            </div>
            <p className="modal-sub">{shareInfo.subtitle}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="關閉分享視窗">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* 單元分享模式切換 */}
          {shareInfo.showUnitTabs && (
            <div className="share-mode-tabs" role="tablist" aria-label="選擇分享目標畫面">
              <button
                type="button"
                className={`share-mode-btn ${unitTab === 'quiz' ? 'active' : ''}`}
                onClick={() => setUnitTab('quiz')}
              >
                <Swords size={14} />
                <span>單元測驗</span>
              </button>
              <button
                type="button"
                className={`share-mode-btn ${unitTab === 'list' ? 'active' : ''}`}
                onClick={() => setUnitTab('list')}
              >
                <BookOpen size={14} />
                <span>背誦清單</span>
              </button>
              <button
                type="button"
                className={`share-mode-btn ${unitTab === 'flashcard' ? 'active' : ''}`}
                onClick={() => setUnitTab('flashcard')}
              >
                <Sparkles size={14} />
                <span>閃卡快刷</span>
              </button>
            </div>
          )}

          {/* 掃碼直接開考開關 */}
          {shareInfo.showAutostartToggle && (
            <label className="share-toggle-row">
              <div>
                <strong>掃碼後直接開考</strong>
                <span>跳過範圍設定頁，學生點開立即開始第一題</span>
              </div>
              <input
                type="checkbox"
                checked={autostart}
                onChange={(e) => setAutostart(e.target.checked)}
              />
            </label>
          )}

          {/* 高對比白底 QR Code 區（教室投影暗黑模式也好掃） */}
          <div className="qr-stage">
            <div className="qr-frame">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="數練速練分享 QR Code" className="qr-img" />
              ) : (
                <div className="qr-placeholder">產生 QR Code 中...</div>
              )}
            </div>
            <div className="qr-summary-badge">{shareInfo.summaryLine}</div>
            {shareInfo.conceptName && (
              <div className="qr-concept-name">
                <MathText text={shareInfo.conceptName} />
              </div>
            )}
          </div>

          {/* 網址預覽列 */}
          <div className="share-url-box">
            <input
              type="text"
              readOnly
              value={shareInfo.url}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="分享網址"
            />
          </div>

          {/* 快捷動作按鈕 */}
          <div className="share-actions-grid">
            <button type="button" className="primary-btn" onClick={handleCopy}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              <span>{copied ? '已複製連結' : '複製連結'}</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
            >
              <Download size={16} />
              <span>下載 QR 圖</span>
            </button>
            {canNativeShare && (
              <button
                type="button"
                className="secondary-btn share-native-btn"
                onClick={handleNativeShare}
              >
                <Share2 size={16} />
                <span>系統分享（LINE／AirDrop）</span>
              </button>
            )}
          </div>

          {statusNotice && <div className="backup-notice">{statusNotice}</div>}
        </div>
      </div>
    </div>
  );
};
