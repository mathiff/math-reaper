import React from 'react';
import katex from 'katex';

const GSAT_KATEX_MACROS: Record<string, string> = {
  '\\vec': '\\overrightharpoon',
  '\\overrightarrow': '\\overrightharpoon',
  '\\myvec': '\\overrightharpoon{#1}',
  '\\parallel': '\\mathrel{/\\mkern-4mu/}',
  '\\fillin': '\\boxed{\\text{\\scriptsize #1}}'
};

function renderKatexHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      macros: { ...GSAT_KATEX_MACROS }
    });
  } catch {
    return expr;
  }
}

/** 渲染純文字中的 \textbf{...}、\underline{...}、\fillin{...}、\quad 與 \% 標記 */
function renderPlainInline(text: string, keyPrefix: string): React.ReactNode[] {
  const normalized = text.replace(/\\quad\b\s*/g, '\u3000').replace(/\\%/g, '%');
  const nodes: React.ReactNode[] = [];
  const regex = /\\(textbf|underline|fillin)\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-t-${partIdx++}`}>
          {normalized.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }
    const cmd = match[1];
    const inner = match[2];
    const innerNodes = renderPlainInline(inner, `${keyPrefix}-n-${partIdx}`);
    if (cmd === 'textbf') {
      nodes.push(<strong key={`${keyPrefix}-b-${partIdx++}`}>{innerNodes}</strong>);
    } else if (cmd === 'fillin') {
      nodes.push(
        <span key={`${keyPrefix}-f-${partIdx++}`} className="gsat-fillin-box">
          {innerNodes}
        </span>
      );
    } else {
      nodes.push(
        <u key={`${keyPrefix}-u-${partIdx++}`} className="gsat-underline">
          {innerNodes}
        </u>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail-${partIdx}`}>
        {normalized.slice(lastIndex)}
      </React.Fragment>
    );
  }
  return nodes;
}

interface GsatMathTextProps {
  text: string;
  className?: string;
  /** 用於選項內嵌圖形時套用較精巧的白底外框與寬度上限 */
  compactFigure?: boolean;
}

/**
 * 渲染歷屆學測真題文本：
 * 支援 $...$、$$...$$、\[...\]（含 \begin{array} 表格）、\myvec、\fillin、\textbf、\underline、[[FIG:src|w]] 與換段
 */
export const GsatMathText: React.FC<GsatMathTextProps> = ({
  text,
  className = '',
  compactFigure = false
}) => {
  const paragraphs = React.useMemo(() => {
    return text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  }, [text]);

  const renderSegmentList = (para: string, pIdx: number) => {
    const tokens: Array<
      | { type: 'text' | 'inline' | 'display'; value: string }
      | { type: 'fig'; src: string; width?: number }
    > = [];
    const regex =
      /(\[\[FIG:([^\]]+)\]\]|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\.|[^$\\])+\$)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(para)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: 'text', value: para.slice(lastIndex, match.index) });
      }
      const raw = match[0];
      if (match[2]) {
        const [src, wStr] = match[2].split('|');
        const width = wStr ? Number(wStr) : undefined;
        tokens.push({
          type: 'fig',
          src: src.trim(),
          width: Number.isFinite(width) ? width : undefined
        });
      } else if (
        (raw.startsWith('$$') && raw.endsWith('$$')) ||
        (raw.startsWith('\\[') && raw.endsWith('\\]'))
      ) {
        tokens.push({ type: 'display', value: raw.slice(2, -2) });
      } else {
        tokens.push({ type: 'inline', value: raw.slice(1, -1) });
      }
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < para.length) {
      tokens.push({ type: 'text', value: para.slice(lastIndex) });
    }

    return tokens.map((tok, idx) => {
      if (tok.type === 'fig') {
        return (
          <GsatFigure
            key={`${pIdx}-fig-${idx}`}
            src={tok.src}
            width={tok.width}
            alt="試題附圖"
            compact={compactFigure}
          />
        );
      }

      if (tok.type === 'text') {
        const lines = tok.value.split('\n');
        return (
          <React.Fragment key={`${pIdx}-${idx}`}>
            {lines.map((line, lIdx) => (
              <React.Fragment key={`${pIdx}-${idx}-${lIdx}`}>
                {lIdx > 0 && <br />}
                {renderPlainInline(line, `${pIdx}-${idx}-${lIdx}`)}
              </React.Fragment>
            ))}
          </React.Fragment>
        );
      }

      const html = renderKatexHtml(tok.value, tok.type === 'display');
      return (
        <span
          key={`${pIdx}-${idx}`}
          className={`math-formula ${tok.type === 'display' ? 'math-display gsat-display-math' : 'math-inline'}`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    });
  };

  if (paragraphs.length <= 1) {
    return (
      <span className={`math-text gsat-math-text ${className}`}>
        {renderSegmentList(paragraphs[0] ?? text, 0)}
      </span>
    );
  }

  return (
    <div className={`math-text gsat-math-text gsat-paragraphs ${className}`}>
      {paragraphs.map((para, pIdx) => (
        <div key={pIdx} className="gsat-para">
          {renderSegmentList(para, pIdx)}
        </div>
      ))}
    </div>
  );
};

interface GsatFigureProps {
  src: string;
  width?: number;
  alt: string;
  compact?: boolean;
}

/** 顯示純淨 TikZ 重繪 SVG（白底高對比框，確保暗黑與亮色主題皆清晰可辨） */
export const GsatFigure: React.FC<GsatFigureProps> = ({ src, width, alt, compact = false }) => {
  const maxWidth = compact
    ? width
      ? Math.min(240, Math.max(96, Math.round(width * 1.12)))
      : 180
    : width
      ? Math.min(440, Math.max(180, Math.round(width * 1.18)))
      : 300;
  return (
    <div className={`gsat-fig-wrap${compact ? ' compact' : ''}`}>
      <img
        src={`./${src}`}
        alt={alt}
        loading="lazy"
        className="gsat-fig-img"
        style={{ maxWidth: `${maxWidth}px` }}
      />
    </div>
  );
};
