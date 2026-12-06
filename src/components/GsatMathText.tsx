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

/** 渲染純文字中的 \textbf{...} 與 \underline{...} 強調標記（支援一層嵌套） */
function renderPlainInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /\\(textbf|underline)\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-t-${partIdx++}`}>
          {text.slice(lastIndex, match.index)}
        </React.Fragment>
      );
    }
    const cmd = match[1];
    const inner = match[2];
    const innerNodes = renderPlainInline(inner, `${keyPrefix}-n-${partIdx}`);
    if (cmd === 'textbf') {
      nodes.push(<strong key={`${keyPrefix}-b-${partIdx++}`}>{innerNodes}</strong>);
    } else {
      nodes.push(
        <u key={`${keyPrefix}-u-${partIdx++}`} className="gsat-underline">
          {innerNodes}
        </u>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail-${partIdx}`}>{text.slice(lastIndex)}</React.Fragment>
    );
  }
  return nodes;
}

interface GsatMathTextProps {
  text: string;
  className?: string;
}

/**
 * 渲染歷屆學測真題文本：
 * 支援 $...$、$$...$$、\[...\]（含 \begin{array} 表格）、\myvec、\fillin、\textbf、\underline 與換段
 */
export const GsatMathText: React.FC<GsatMathTextProps> = ({ text, className = '' }) => {
  const paragraphs = React.useMemo(() => {
    return text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  }, [text]);

  const renderSegmentList = (para: string, pIdx: number) => {
    const tokens: Array<{ type: 'text' | 'inline' | 'display'; value: string }> = [];
    const regex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\.|[^$\\])+\$)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(para)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: 'text', value: para.slice(lastIndex, match.index) });
      }
      const raw = match[0];
      if ((raw.startsWith('$$') && raw.endsWith('$$')) || (raw.startsWith('\\[') && raw.endsWith('\\]'))) {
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
        <p key={pIdx} className="gsat-para">
          {renderSegmentList(para, pIdx)}
        </p>
      ))}
    </div>
  );
};

interface GsatFigureProps {
  src: string;
  width?: number;
  alt: string;
}

/** 顯示純淨 TikZ 重繪 SVG（白底高對比框，確保暗黑與亮色主題皆清晰可辨） */
export const GsatFigure: React.FC<GsatFigureProps> = ({ src, width, alt }) => {
  const maxWidth = width ? Math.min(440, Math.max(180, Math.round(width * 1.18))) : 300;
  return (
    <div className="gsat-fig-wrap">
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
