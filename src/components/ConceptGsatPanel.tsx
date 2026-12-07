import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileCheck2,
  Swords
} from 'lucide-react';
import { ConceptItem, GsatPracticePreset, GsatQuestion } from '../types';
import { matchGsatByCodes, useGsatBank } from '../hooks/useGsatBank';
import { GsatFigure, GsatMathText } from './GsatMathText';

interface ConceptGsatPanelProps {
  concept: ConceptItem;
  onOpenGsatPractice: (preset: GsatPracticePreset) => void;
}

const OPTION_CIRCLES = ['(1)', '(2)', '(3)', '(4)', '(5)'];

export const ConceptGsatPanel: React.FC<ConceptGsatPanelProps> = ({
  concept,
  onOpenGsatPractice
}) => {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [revealedAnsIds, setRevealedAnsIds] = useState<Record<string, boolean>>({});

  // 觀念卡已展開時自動動態載入學測題庫（首屏零負擔，載入過一次即記憶體秒回）
  const { bank, loading, error } = useGsatBank(true);

  const matchedQuestions = useMemo(
    () => matchGsatByCodes(bank, concept.curriculumCodes, concept.track),
    [bank, concept.curriculumCodes, concept.track]
  );

  if (loading && !bank) {
    return (
      <div className="concept-gsat-box muted">
        <FileCheck2 size={14} />
        <span>正在對接歷屆學測真題...</span>
      </div>
    );
  }

  if (error || !bank || matchedQuestions.length === 0) {
    return null;
  }

  const recentLabels = Array.from(
    new Set(
      matchedQuestions.slice(0, 6).map((q) => `${q.year}${q.makeup ? '補' : ''} ${q.subj}`)
    )
  ).slice(0, 3);
  const visibleList = showAll ? matchedQuestions : matchedQuestions.slice(0, 3);

  const toggleAns = (id: string) => {
    setRevealedAnsIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatAnsDisplay = (q: GsatQuestion) => {
    if (!q.ans || q.ans === '/') return '非選擇題（詳見題幹作圖／推導要求）';
    if (q.type.includes('選填') && q.rows && q.rows.length > 0) {
      const parts = q.ans.split(',').map((s) => s.trim());
      return q.rows.map((r, i) => `[${r}] ${parts[i] ?? ''}`).join('　');
    }
    return q.ans;
  };

  return (
    <div className="concept-gsat-box">
      <div className="concept-gsat-head">
        <button
          type="button"
          className="concept-gsat-toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          <FileCheck2 size={15} className="icon-indigo" />
          <div className="concept-gsat-title-wrap">
            <strong>歷屆學測真題（{matchedQuestions.length} 題）</strong>
            <span>
              對齊 {concept.curriculumCodes.join('、')}・如 {recentLabels.join('、')}
            </span>
          </div>
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        <button
          type="button"
          className="chip-action accent gsat-launch-mini"
          onClick={() =>
            onOpenGsatPractice({
              codes: concept.curriculumCodes,
              codeLabel: `${concept.name}（${concept.curriculumCodes.join('、')}）`
            })
          }
          title="開啟學測真題刷題室，練習此觀念對應之歷屆真題"
        >
          <Swords size={13} />
          <span>刷這批真題</span>
        </button>
      </div>

      {open && (
        <div className="concept-gsat-list">
          {visibleList.map((q) => {
            const grp = q.group ? bank.groups[q.group] : undefined;
            const isRevealed = Boolean(revealedAnsIds[q.id]);

            return (
              <div key={q.id} className="gsat-preview-card">
                <div className="gsat-preview-meta">
                  <span className={`gsat-subj-tag subj-${q.subj}`}>
                    {q.year}
                    {q.makeup ? ' 補考' : ''} {q.subj}・第 {q.q} 題
                  </span>
                  <span className="gsat-type-tag">{q.type}</span>
                  {typeof q.P === 'number' && (
                    <span className="gsat-stat-tag" title="大考中心官方全體答對率">
                      答對率 {q.P}%
                    </span>
                  )}
                  {typeof q.D === 'number' && (
                    <span className="gsat-stat-tag muted" title="大考中心官方鑑別度">
                      鑑別度 {q.D}
                    </span>
                  )}
                </div>

                {grp && (
                  <div className="gsat-group-box">
                    <span className="gsat-group-label">題組共同敘述</span>
                    <GsatMathText text={grp.stem} />
                    {grp.fig && (
                      <GsatFigure src={grp.fig} width={grp.figw} alt={`${grp.id} 題組附圖`} />
                    )}
                    {grp.after && <GsatMathText text={grp.after} />}
                  </div>
                )}

                <div className="gsat-preview-stem">
                  <GsatMathText text={q.stem} />
                </div>

                {q.fig && <GsatFigure src={q.fig} width={q.figw} alt={`${q.id} 附圖`} />}
                {q.after && (
                  <div className="gsat-preview-after">
                    <GsatMathText text={q.after} />
                  </div>
                )}

                {q.opts && q.opts.length > 0 && (
                  <div className="gsat-preview-opts">
                    {q.opts.map((opt, idx) => (
                      <div key={idx} className="gsat-preview-opt">
                        <span className="gsat-opt-num">{OPTION_CIRCLES[idx] ?? `(${idx + 1})`}</span>
                        <GsatMathText text={opt} compactFigure />
                      </div>
                    ))}
                  </div>
                )}

                <div className="gsat-preview-actions">
                  <button
                    type="button"
                    className="ghost-btn compact-btn"
                    onClick={() => toggleAns(q.id)}
                  >
                    {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                    <span>{isRevealed ? '隱藏答案' : '看官方答案與統計'}</span>
                  </button>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() =>
                      onOpenGsatPractice({
                        codes: concept.curriculumCodes,
                        codeLabel: `${concept.name}（${concept.curriculumCodes.join('、')}）`,
                        focusQuestionId: q.id
                      })
                    }
                  >
                    在刷題室作答 →
                  </button>
                </div>

                {isRevealed && (
                  <div className="gsat-preview-answer">
                    <div className="gsat-ans-row">
                      <strong>官方答案：</strong>
                      <span className="gsat-ans-val">{formatAnsDisplay(q)}</span>
                    </div>
                    {typeof q.P === 'number' && (
                      <div className="gsat-ans-sub">
                        大考中心統計：全體 {q.P}%
                        {typeof q.Ph === 'number' ? `｜高分組 ${q.Ph}%` : ''}
                        {typeof q.Pl === 'number' ? `｜低分組 ${q.Pl}%` : ''}
                        {typeof q.D === 'number' ? `｜鑑別度 ${q.D}` : ''}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {matchedQuestions.length > 3 && (
            <button
              type="button"
              className="secondary-btn full-width compact"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll
                ? '收起多餘真題'
                : `展開全部 ${matchedQuestions.length} 題歷屆學測真題`}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
