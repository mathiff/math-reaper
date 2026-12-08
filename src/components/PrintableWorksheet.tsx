import React from 'react';
import {
  BuiltWorksheet,
  BuiltWorksheetItem,
  WorksheetEdition,
  WorksheetFormat
} from '../utils/exportBuilder';
import { MathFormula, MathText } from './MathText';

interface PrintableWorksheetProps {
  worksheet: BuiltWorksheet;
  title: string;
  subtitle: string;
  scopeLabel: string;
  format: WorksheetFormat;
  edition: WorksheetEdition;
  columns: 1 | 2;
  showConceptCodes: boolean;
  showStudentHeader: boolean;
  qrDataUrl?: string;
  /** 預覽模式時若是 both，控制顯示哪一份，避免預覽區過長 */
  previewSubEdition?: 'student' | 'teacher';
  isPrintTarget?: boolean;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function getTodayText(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

interface SinglePaperProps {
  worksheet: BuiltWorksheet;
  title: string;
  subtitle: string;
  scopeLabel: string;
  format: WorksheetFormat;
  isTeacher: boolean;
  columns: 1 | 2;
  showConceptCodes: boolean;
  showStudentHeader: boolean;
  qrDataUrl?: string;
}

const SingleWorksheetPaper: React.FC<SinglePaperProps> = ({
  worksheet,
  title,
  subtitle,
  scopeLabel,
  format,
  isTeacher,
  columns,
  showConceptCodes,
  showStudentHeader,
  qrDataUrl
}) => {
  const renderItem = (item: BuiltWorksheetItem) => {
    const unitTag = `U${String(item.concept.unitNumber).padStart(2, '0')}`;
    const metaRight =
      showConceptCodes || isTeacher ? (
        <span className="ws-item-code">
          {item.concept.id}・{unitTag}
        </span>
      ) : null;

    if (item.kind === 'recall') {
      return (
        <div key={`${item.kind}-${item.number}-${item.concept.id}`} className="ws-item ws-item-recall">
          <div className="ws-item-head">
            <div className="ws-recall-title">
              <span className="ws-q-num">{item.number}.</span>
              <span className="ws-cat-pill">{item.concept.category}</span>
              <strong className="ws-concept-name">
                <MathText text={item.concept.name} />
              </strong>
              {item.concept.enName && (
                <span className="ws-en-name">({item.concept.enName})</span>
              )}
            </div>
            {metaRight}
          </div>

          {!isTeacher ? (
            <div className="ws-recall-lines">
              <div className="ws-recall-prompt">請寫出核心公式／嚴謹敘述與適用前提：</div>
              <div className="ws-write-line" />
              <div className="ws-write-line" />
              <div className="ws-write-line" />
            </div>
          ) : (
            <div className="ws-teacher-answer-box">
              {item.concept.symbol && (
                <div className="ws-teacher-formula">
                  <MathFormula latex={item.concept.symbol} displayMode />
                </div>
              )}
              <div className="ws-teacher-line">
                <strong>敘述：</strong>
                <MathText text={item.concept.statement} />
              </div>
              <div className="ws-teacher-line">
                <strong>前提：</strong>
                <MathText text={item.concept.conditions} />
              </div>
              <div className="ws-teacher-line muted">
                <strong>陷阱：</strong>
                <MathText text={item.concept.pitfall} />
              </div>
            </div>
          )}
        </div>
      );
    }

    if (item.kind === 'cloze') {
      return (
        <div key={`${item.kind}-${item.number}-${item.concept.id}`} className="ws-item">
          <div className="ws-item-head">
            <div className="ws-q-body">
              <span className="ws-q-num">{item.number}.</span>
              <span className="ws-q-text">
                <MathText
                  text={item.prompt}
                  blankSlot={
                    isTeacher ? (
                      <span className="ws-cloze-answer">
                        <MathText text={item.answerText} />
                      </span>
                    ) : (
                      <span className="ws-cloze-blank" aria-label="作答空格" />
                    )
                  }
                />
              </span>
            </div>
            {metaRight}
          </div>

          {item.options && item.options.length > 0 && (
            <div className="ws-options-grid">
              {item.options.map((opt, oIdx) => {
                const isCorrectOpt = isTeacher && opt === item.answerText;
                return (
                  <div
                    key={oIdx}
                    className={`ws-option ${isCorrectOpt ? 'is-correct' : ''}`}
                  >
                    <span className="ws-opt-label">({OPTION_LETTERS[oIdx]})</span>
                    <span className="ws-opt-text">
                      <MathText text={opt} />
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {isTeacher && (
            <div className="ws-teacher-explain">
              <span className="ws-ans-badge">
                解{item.answerLabel ? ` ${item.answerLabel}` : ''}
              </span>
              <MathText text={item.explanation} />
            </div>
          )}
        </div>
      );
    }

    if (item.kind === 'tf') {
      return (
        <div key={`${item.kind}-${item.number}-${item.concept.id}`} className="ws-item">
          <div className="ws-item-head">
            <div className="ws-q-body">
              <span className={`ws-bracket ${isTeacher ? 'is-teacher' : ''}`}>
                ({isTeacher ? ` ${item.answerLabel} ` : '\u00A0\u00A0\u00A0\u00A0'})
              </span>
              <span className="ws-q-num">{item.number}.</span>
              <span className="ws-q-text">
                <MathText text={item.prompt} />
              </span>
            </div>
            {metaRight}
          </div>

          {isTeacher && (
            <div className="ws-teacher-explain">
              <span className="ws-ans-badge">{item.answerText}</span>
              <MathText text={item.explanation} />
            </div>
          )}
        </div>
      );
    }

    // mcq 單選題
    return (
      <div key={`${item.kind}-${item.number}-${item.concept.id}`} className="ws-item">
        <div className="ws-item-head">
          <div className="ws-q-body">
            <span className={`ws-bracket ${isTeacher ? 'is-teacher' : ''}`}>
              ({isTeacher ? ` ${item.answerLabel} ` : '\u00A0\u00A0\u00A0\u00A0'})
            </span>
            <span className="ws-q-num">{item.number}.</span>
            <span className="ws-q-text">
              <MathText text={item.prompt} />
            </span>
          </div>
          {metaRight}
        </div>

        {item.options && item.options.length > 0 && (
          <div className="ws-options-grid">
            {item.options.map((opt, oIdx) => {
              const isCorrectOpt = isTeacher && opt === item.answerText;
              return (
                <div
                  key={oIdx}
                  className={`ws-option ${isCorrectOpt ? 'is-correct' : ''}`}
                >
                  <span className="ws-opt-label">({OPTION_LETTERS[oIdx]})</span>
                  <span className="ws-opt-text">
                    <MathText text={opt} />
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {isTeacher && (
          <div className="ws-teacher-explain">
            <span className="ws-ans-badge">解 ({item.answerLabel})</span>
            <MathText text={item.explanation} />
          </div>
        )}
      </div>
    );
  };

  const formatNote =
    format === 'cloze'
      ? '條件填充卷'
      : format === 'recall'
        ? '公式定義默寫卷'
        : '綜合觀念小考';

  return (
    <section className={`ws-paper ${isTeacher ? 'is-teacher-edition' : 'is-student-edition'}`}>
      <header className="ws-header">
        <div className="ws-header-main">
          <div className="ws-title-line">
            <h1 className="ws-title">{title || '數練・速練｜觀念速測卷'}</h1>
            <span className={`ws-edition-tag ${isTeacher ? 'teacher' : 'student'}`}>
              {isTeacher ? '教師解答卷' : '學生卷'}
            </span>
          </div>
          <div className="ws-subtitle">
            {subtitle}・{formatNote}（共 {worksheet.totalItems} 題）
          </div>
        </div>

        {qrDataUrl && (
          <div className="ws-qr-box">
            <img src={qrDataUrl} alt="掃碼線上複習" className="ws-qr-img" />
            <span className="ws-qr-caption">掃碼線上複習</span>
          </div>
        )}
      </header>

      {!isTeacher && showStudentHeader ? (
        <div className="ws-student-bar">
          <span>
            班級：<em className="ws-fill-line sm" />
          </span>
          <span>
            座號：<em className="ws-fill-line xs" />
          </span>
          <span>
            姓名：<em className="ws-fill-line md" />
          </span>
          <span>
            限時：<em className="ws-fill-line xs" /> 分鐘
          </span>
          <span>
            得分：<em className="ws-fill-line sm" />
          </span>
        </div>
      ) : isTeacher ? (
        <div className="ws-teacher-bar">
          <span>範圍：{scopeLabel}</span>
          <span>匯出日期：{getTodayText()}</span>
        </div>
      ) : null}

      <div className="ws-sections">
        {worksheet.sections.map((sec) => (
          <div key={sec.sectionTitle} className="ws-section">
            <div className="ws-section-head">
              <h2 className="ws-section-title">{sec.sectionTitle}</h2>
              <span className="ws-section-hint">{sec.sectionHint}</span>
            </div>
            <div className={`ws-items-list cols-${columns}`}>
              {sec.items.map(renderItem)}
            </div>
          </div>
        ))}
      </div>

      <footer className="ws-footer">
        <span>數練・速練 MathSprint｜先熟練觀念，再速練解題・108 課綱原創高中數學觀念題庫</span>
        <span>https://mathiff.github.io/math-sprint/</span>
      </footer>
    </section>
  );
};

export const PrintableWorksheet: React.FC<PrintableWorksheetProps> = ({
  worksheet,
  title,
  subtitle,
  scopeLabel,
  format,
  edition,
  columns,
  showConceptCodes,
  showStudentHeader,
  qrDataUrl,
  previewSubEdition,
  isPrintTarget = false
}) => {
  if (worksheet.totalItems === 0) {
    return null;
  }

  // 在預覽區若選「一次印雙份」，依 previewSubEdition 切換檢視學生卷或教師卷，避免預覽框過長
  if (!isPrintTarget && edition === 'both') {
    return (
      <div className="ws-preview-root">
        <SingleWorksheetPaper
          worksheet={worksheet}
          title={title}
          subtitle={subtitle}
          scopeLabel={scopeLabel}
          format={format}
          isTeacher={previewSubEdition === 'teacher'}
          columns={columns}
          showConceptCodes={showConceptCodes}
          showStudentHeader={showStudentHeader}
          qrDataUrl={qrDataUrl}
        />
      </div>
    );
  }

  return (
    <div className={isPrintTarget ? 'ws-print-root' : 'ws-preview-root'}>
      {(edition === 'student' || edition === 'both') && (
        <SingleWorksheetPaper
          worksheet={worksheet}
          title={title}
          subtitle={subtitle}
          scopeLabel={scopeLabel}
          format={format}
          isTeacher={false}
          columns={columns}
          showConceptCodes={showConceptCodes}
          showStudentHeader={showStudentHeader}
          qrDataUrl={qrDataUrl}
        />
      )}

      {edition === 'both' && <div className="ws-page-break" />}

      {(edition === 'teacher' || edition === 'both') && (
        <SingleWorksheetPaper
          worksheet={worksheet}
          title={title}
          subtitle={subtitle}
          scopeLabel={scopeLabel}
          format={format}
          isTeacher
          columns={columns}
          showConceptCodes={showConceptCodes}
          showStudentHeader={showStudentHeader}
          qrDataUrl={qrDataUrl}
        />
      )}
    </div>
  );
};
