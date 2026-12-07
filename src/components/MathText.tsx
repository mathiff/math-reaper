import React, { useLayoutEffect, useRef } from 'react';
import katex from 'katex';

// 台灣高中課本與大考中心標準數學符號（單邊可伸縮魚叉向量、斜平行符號）
const TW_MATH_MACROS: Record<string, string> = {
  '\\vec': '\\overrightharpoon',
  '\\overrightarrow': '\\overrightharpoon',
  '\\parallel': '\\mathrel{/\\mkern-4mu/}'
};

/**
 * 檢查獨立公式在最外層（花括號、環境與 \left...\right 深度皆為 0）
 * 是否以 , \quad / ; \quad / \quad / \qquad 串接多條公式；
 * 若總長度偏長，自動切分為 \begin{gathered} 多行堆疊，避免手機窄螢幕右側被裁切。
 */
function formatDisplayLatex(latex: string): string {
  const trimmed = latex.trim();
  if (trimmed.length < 65) return trimmed;

  let braceDepth = 0;
  let envDepth = 0;
  let leftDepth = 0;
  let hasTopLevelLineBreak = false;
  const parts: string[] = [];
  let start = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\') {
      if (trimmed.startsWith('\\begin{', i)) {
        envDepth++;
        i += 6;
        continue;
      }
      if (trimmed.startsWith('\\end{', i)) {
        envDepth = Math.max(0, envDepth - 1);
        i += 4;
        continue;
      }
      if (trimmed.startsWith('\\left', i)) {
        leftDepth++;
        i += 4;
        continue;
      }
      if (trimmed.startsWith('\\right', i)) {
        leftDepth = Math.max(0, leftDepth - 1);
        i += 5;
        continue;
      }
      if (trimmed[i + 1] === '\\') {
        if (braceDepth === 0 && envDepth === 0 && leftDepth === 0) {
          hasTopLevelLineBreak = true;
        }
        i++;
        continue;
      }
      if (braceDepth === 0 && envDepth === 0 && leftDepth === 0) {
        const m = /^(\\q?quad\s*)/.exec(trimmed.slice(i));
        if (m) {
          const seg = trimmed.slice(start, i).trim();
          if (seg) parts.push(seg);
          i += m[0].length - 1;
          start = i + 1;
          continue;
        }
      }
      i++;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }

    if (braceDepth === 0 && envDepth === 0 && leftDepth === 0 && (ch === ',' || ch === ';')) {
      const m = /^([,;]\s*\\q?quad\s*)/.exec(trimmed.slice(i));
      if (m) {
        const seg = trimmed.slice(start, i).trim();
        if (seg) parts.push(seg);
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }

  if (hasTopLevelLineBreak) return trimmed;

  const tail = trimmed.slice(start).trim();
  if (tail) parts.push(tail);
  if (parts.length <= 1) return trimmed;

  return `\\begin{gathered}${parts.join(' \\\\[6pt] ')}\\end{gathered}`;
}

interface MathFormulaProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

export const MathFormula: React.FC<MathFormulaProps> = ({
  latex,
  displayMode = false,
  className = ''
}) => {
  const containerRef = useRef<HTMLSpanElement | null>(null);

  const html = React.useMemo(() => {
    const renderOptions = {
      displayMode,
      strict: 'ignore' as const,
      macros: { ...TW_MATH_MACROS }
    };

    if (displayMode) {
      const formatted = formatDisplayLatex(latex);
      if (formatted !== latex.trim()) {
        try {
          return katex.renderToString(formatted, { ...renderOptions, throwOnError: true });
        } catch {
          // 若自動多行轉換遇到特殊語法，安全退回原式渲染
        }
      }
    }

    try {
      return katex.renderToString(latex, { ...renderOptions, throwOnError: false });
    } catch {
      return latex;
    }
  }, [latex, displayMode]);

  // 獨立公式自動適配容器寬度：在手機窄螢幕若單行仍超出外框，等比微縮至完整可見
  useLayoutEffect(() => {
    if (!displayMode) return;
    const el = containerRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    const fitFormula = () => {
      el.style.fontSize = '';
      const style = window.getComputedStyle(parent);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const availWidth = parent.clientWidth - padX;
      if (availWidth <= 0) return;

      const katexNode = el.querySelector('.katex') as HTMLElement | null;
      const contentWidth = katexNode ? katexNode.scrollWidth : el.scrollWidth;
      if (contentWidth > availWidth + 1) {
        const ratio = Math.max(0.62, (availWidth / contentWidth) * 0.98);
        el.style.fontSize = `${ratio.toFixed(3)}em`;
      }
    };

    fitFormula();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => fitFormula());
    observer.observe(parent);
    return () => observer.disconnect();
  }, [html, displayMode]);

  return (
    <span
      ref={containerRef}
      className={`math-formula ${displayMode ? 'math-display' : 'math-inline'} ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

interface MathTextProps {
  text: string;
  className?: string;
  blankSlot?: React.ReactNode;
}

type LeafSegment =
  | { type: 'text'; value: string }
  | { type: 'inline'; value: string }
  | { type: 'display'; value: string }
  | { type: 'blank' };

type TextNode = LeafSegment | { type: 'bold'; children: LeafSegment[] };

/**
 * 解析包含 $...$ 行內數學式、$$...$$ 獨立數學式、**粗體重點** 以及 {{blank}} 填空佔位符的中文數學文本
 */
export const MathText: React.FC<MathTextProps> = ({ text, className = '', blankSlot }) => {
  const nodes = React.useMemo<TextNode[]>(() => {
    // 同步辨識 {{blank}}、$$...$$、$...$ 與純文字中的 ** 粗體標記（支援粗體內含行內公式）
    const rawTokens: Array<LeafSegment | { type: 'bold-mark' }> = [];
    const regex = /(\{\{blank\}\}|\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\\])+\$|\*\*)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        rawTokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
      }
      const raw = match[0];
      if (raw === '{{blank}}') {
        rawTokens.push({ type: 'blank' });
      } else if (raw === '**') {
        rawTokens.push({ type: 'bold-mark' });
      } else if (raw.startsWith('$$') && raw.endsWith('$$')) {
        rawTokens.push({ type: 'display', value: raw.slice(2, -2) });
      } else if (raw.startsWith('$') && raw.endsWith('$')) {
        rawTokens.push({ type: 'inline', value: raw.slice(1, -1) });
      }
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      rawTokens.push({ type: 'text', value: text.slice(lastIndex) });
    }

    // 找出所有成對的 ** 標記並包成 bold 節點；若落單則保留為純文字
    const boldIndices: number[] = [];
    rawTokens.forEach((tok, idx) => {
      if (tok.type === 'bold-mark') boldIndices.push(idx);
    });
    const pairCount = Math.floor(boldIndices.length / 2);
    const pairEndByStart = new Map<number, number>();
    for (let p = 0; p < pairCount; p++) {
      pairEndByStart.set(boldIndices[p * 2], boldIndices[p * 2 + 1]);
    }

    const result: TextNode[] = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (tok.type === 'bold-mark') {
        const endIdx = pairEndByStart.get(i);
        if (endIdx !== undefined) {
          const children: LeafSegment[] = [];
          for (let j = i + 1; j < endIdx; j++) {
            const inner = rawTokens[j];
            if (inner.type !== 'bold-mark') {
              children.push(inner);
            }
          }
          if (children.length > 0) {
            result.push({ type: 'bold', children });
          }
          i = endIdx;
        } else {
          result.push({ type: 'text', value: '**' });
        }
      } else {
        result.push(tok);
      }
    }

    return result;
  }, [text]);

  const renderLeaf = (seg: LeafSegment, key: React.Key) => {
    if (seg.type === 'text') {
      return <React.Fragment key={key}>{seg.value}</React.Fragment>;
    }
    if (seg.type === 'blank') {
      return (
        <React.Fragment key={key}>
          {blankSlot ?? <span className="cloze-blank">＿＿＿＿</span>}
        </React.Fragment>
      );
    }
    return <MathFormula key={key} latex={seg.value} displayMode={seg.type === 'display'} />;
  };

  return (
    <span className={`math-text ${className}`}>
      {nodes.map((node, idx) => {
        if (node.type === 'bold') {
          return (
            <strong key={idx} className="math-bold">
              {node.children.map((child, cIdx) => renderLeaf(child, `${idx}-${cIdx}`))}
            </strong>
          );
        }
        return renderLeaf(node, idx);
      })}
    </span>
  );
};
