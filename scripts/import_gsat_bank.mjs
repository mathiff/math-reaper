/**
 * F09 歷屆學測真題純淨轉檔腳本（支援 083–115 年全 800 題＋題組＋一題多圖／選項內嵌 TikZ）
 *
 * 來源：C:\題庫\工具\網頁產生\學測\資料\bank_base.json 與 figs.json
 * 輸出：
 *   - public/gsat/gsat_bank.json（輕量純淨真題資料，動態按需載入，不拖慢首屏）
 *   - public/gsat/fig/<figKey>.svg（純淨 TikZ 重繪向量圖，完整保留 -0/-1/... 編號不覆蓋）
 *
 * 版權防雷原則：
 *   - 嚴格排除 diff（翰林難易度）、media.json（原卷切圖）、以及任何出版社詳解
 *   - 僅保留大考中心公開國家考試試題、官方標準答案、官方答對率與選答統計、108 課綱代碼與原創 TikZ 重繪 SVG
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import katex from 'katex';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const SOURCE_DIR = 'C:\\題庫\\工具\\網頁產生\\學測\\資料';
const BANK_BASE_PATH = path.join(SOURCE_DIR, 'bank_base.json');
const FIGS_PATH = path.join(SOURCE_DIR, 'figs.json');

const OUT_DIR = path.join(projectRoot, 'public', 'gsat');
const OUT_FIG_DIR = path.join(OUT_DIR, 'fig');
const OUT_JSON_PATH = path.join(OUT_DIR, 'gsat_bank.json');

const GSAT_KATEX_MACROS = {
  '\\vec': '\\overrightharpoon',
  '\\overrightarrow': '\\overrightharpoon',
  '\\myvec': '\\overrightharpoon{#1}',
  '\\parallel': '\\mathrel{/\\mkern-4mu/}',
  '\\fillin': '\\boxed{\\text{\\scriptsize #1}}'
};

/** 尋找配對的右大括號 */
function findMatchingBrace(str, startIdx) {
  let depth = 0;
  for (let k = startIdx; k < str.length; k++) {
    const ch = str[k];
    if (ch === '\\') {
      k += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/** 擷取 LaTeX \begin{name}...\end{name} 區塊 */
function extractEnv(src, name) {
  const re = new RegExp(`\\\\begin\\{${name}\\}(\\[[^\\]]*\\])?([\\s\\S]*?)\\\\end\\{${name}\\}`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    out.push({
      opt: m[1] ? m[1].slice(1, -1) : '',
      body: m[2].trim()
    });
  }
  return out;
}

/** 拆解 problem 區塊內的 stem / choices / after */
function parseChoices(probBody) {
  const startIdx = probBody.indexOf('\\begin{choices}');
  if (startIdx < 0) {
    return { stem: probBody, opts: null, cols: undefined, after: '' };
  }
  const endIdx = probBody.indexOf('\\end{choices}', startIdx);
  if (endIdx < 0) {
    return { stem: probBody, opts: null, cols: undefined, after: '' };
  }
  let inner = probBody.slice(startIdx + '\\begin{choices}'.length, endIdx);
  let cols = 1;
  const colMatch = inner.match(/^\s*\[(\d+)\]/);
  if (colMatch) {
    cols = Number(colMatch[1]);
    inner = inner.slice(colMatch[0].length);
  }
  const opts = [];
  let cursor = 0;
  while ((cursor = inner.indexOf('\\choice', cursor)) >= 0) {
    const braceStart = inner.indexOf('{', cursor);
    if (braceStart < 0) break;
    const braceEnd = findMatchingBrace(inner, braceStart);
    if (braceEnd < 0) break;
    opts.push(inner.slice(braceStart + 1, braceEnd).trim());
    cursor = braceEnd + 1;
  }
  return {
    stem: probBody.slice(0, startIdx),
    opts,
    cols,
    after: probBody.slice(endIdx + '\\end{choices}'.length)
  };
}

/**
 * 將區塊內的 \begin{tikzpicture}...\end{tikzpicture} 依序替換為 [[FIG:src|w]]，
 * 並清理僅用於置中插圖的 \begin{center} / \end{center} 與 \par。
 */
function replaceTikzAndClean(text, id, figState, figMetaByKey, errors) {
  if (!text) return '';
  let s = text.replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g, () => {
    const key = `${id}-${figState.idx++}`;
    const meta = figMetaByKey.get(key);
    if (!meta) {
      errors.push(`${id}: 找不到對應 SVG 鍵 ${key}`);
      return '';
    }
    figState.used += 1;
    const wPart = typeof meta.figw === 'number' ? `|${meta.figw}` : '';
    return `[[FIG:${meta.fig}${wPart}]]`;
  });

  // 清理 \begin{center} / \end{center} 與 \par
  s = s.replace(/\\begin\{center\}\s*/g, '\n\n');
  s = s.replace(/\s*\\end\{center\}/g, '\n\n');
  s = s.replace(/\\par\b/g, '\n\n');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

/** 驗證一段含 $...$ / $$...$$ / \[...\] 的數學文本，並檢查文字模式無未支援指令 */
function verifyMathText(label, text, errors) {
  if (!text) return 0;
  let count = 0;
  const regex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\.|[^$\\])+\$)/g;
  let m;
  let plainOnly = text;
  while ((m = regex.exec(text)) !== null) {
    const raw = m[0];
    const isDisplay = raw.startsWith('$$') || raw.startsWith('\\[');
    const expr = raw.slice(isDisplay ? 2 : 1, isDisplay ? -2 : -1);
    count += 1;
    try {
      katex.renderToString(expr, {
        displayMode: isDisplay,
        throwOnError: true,
        strict: 'ignore',
        macros: { ...GSAT_KATEX_MACROS }
      });
    } catch (err) {
      errors.push(`${label}: ${err.message} :: ${expr.slice(0, 80)}`);
    }
  }

  // 檢查文字模式是否有 GsatMathText 尚未處理的 LaTeX 指令
  plainOnly = plainOnly
    .replace(/\[\[FIG:[^\]]+\]\]/g, '')
    .replace(regex, '');
  const allowedPlainCmds = new Set(['\\textbf', '\\underline', '\\fillin', '\\quad', '\\%']);
  const strayCmds = plainOnly.match(/\\[A-Za-z]+|\\[%&#_]/g) || [];
  for (const cmd of strayCmds) {
    if (!allowedPlainCmds.has(cmd)) {
      errors.push(`${label}: 文字模式發現未處理指令 ${cmd}`);
    }
  }
  return count;
}

/** 正規化選填題答案中的負號字元（全形 － / Unicode − 統一轉為半形 -） */
function normalizeAnswerString(type, rawAns) {
  const ans = String(rawAns ?? '').trim();
  if (!type.includes('選填')) return ans;
  return ans
    .split(',')
    .map((part) => part.trim().replace(/[－−]/g, '-').replace(/＋/g, '+'))
    .join(',');
}

function main() {
  if (!fs.existsSync(BANK_BASE_PATH) || !fs.existsSync(FIGS_PATH)) {
    console.error('找不到本機學測題庫來源檔：', BANK_BASE_PATH);
    process.exit(1);
  }

  const rawBank = JSON.parse(fs.readFileSync(BANK_BASE_PATH, 'utf8'));
  const rawFigs = JSON.parse(fs.readFileSync(FIGS_PATH, 'utf8'));

  // 重建 public/gsat/fig/ 避免殘留舊版命名檔
  fs.rmSync(OUT_FIG_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_FIG_DIR, { recursive: true });

  // 1. 匯出所有純淨 TikZ 重繪 SVG（完整保留 <id>-<idx>.svg 鍵名，嚴格不碰 media.json）
  const figMetaByKey = new Map();
  let svgCount = 0;
  let totalSvgBytes = 0;

  for (const [figKey, figObj] of Object.entries(rawFigs)) {
    if (!figObj || typeof figObj.svg !== 'string') continue;
    if (!figObj.svg.startsWith('data:image/svg+xml;base64,')) {
      console.warn('略過非 SVG 資料：', figKey);
      continue;
    }
    const b64 = figObj.svg.slice('data:image/svg+xml;base64,'.length);
    const buf = Buffer.from(b64, 'base64');
    const fileName = `${figKey}.svg`;
    fs.writeFileSync(path.join(OUT_FIG_DIR, fileName), buf);
    figMetaByKey.set(figKey, {
      fig: `gsat/fig/${fileName}`,
      figw: typeof figObj.w === 'number' ? figObj.w : undefined
    });
    svgCount += 1;
    totalSvgBytes += buf.length;
  }

  const errors = [];
  let formulaCount = 0;
  let embeddedFigCount = 0;

  // 2. 整理題組共同敘述（GT）
  const groups = {};
  for (const [gid, g] of Object.entries(rawBank.GT || {})) {
    let stem = '';
    let after;

    if (typeof g.src === 'string' && g.src.trim()) {
      const cleanSrc = g.src.replace(/(?<!\\)%.*$/gm, '');
      const pb = extractEnv(cleanSrc, 'problem')[0];
      if (!pb) {
        errors.push(`GT:${gid}: src 中找不到 problem 環境`);
      } else {
        const parsed = parseChoices(pb.body);
        const figState = { idx: 0, used: 0 };
        stem = replaceTikzAndClean(parsed.stem, gid, figState, figMetaByKey, errors);
        const afterText = replaceTikzAndClean(parsed.after, gid, figState, figMetaByKey, errors);
        after = afterText || undefined;
        embeddedFigCount += figState.used;
      }
    } else {
      stem = String(g.stem || '').trim();
      after = g.after ? String(g.after).trim() : undefined;
    }

    formulaCount += verifyMathText(`GT:${gid}.stem`, stem, errors);
    formulaCount += verifyMathText(`GT:${gid}.after`, after, errors);

    groups[gid] = {
      id: gid,
      stem,
      ...(after ? { after } : {})
    };
  }

  // 3. 整理全歷屆學測真題（嚴格排除 diff、media 原卷切圖與外部詳解）
  const rawItems = Array.isArray(rawBank.items) ? rawBank.items : [];
  const items = rawItems.map((q) => {
    const id = String(q.id);
    let stem = '';
    let after;
    let opts;
    let cols;

    if (typeof q.src === 'string' && q.src.trim()) {
      const cleanSrc = q.src.replace(/(?<!\\)%.*$/gm, '');
      const pb = extractEnv(cleanSrc, 'problem')[0];
      if (!pb) {
        errors.push(`${id}: src 中找不到 problem 環境`);
      } else {
        const expectedFigs = [...figMetaByKey.keys()].filter(
          (k) => k.startsWith(`${id}-`) && /^\d+$/.test(k.slice(id.length + 1))
        );
        const parsed = parseChoices(pb.body);
        const figState = { idx: 0, used: 0 };
        stem = replaceTikzAndClean(parsed.stem, id, figState, figMetaByKey, errors);
        opts = Array.isArray(parsed.opts)
          ? parsed.opts.map((o) => replaceTikzAndClean(o, id, figState, figMetaByKey, errors))
          : undefined;
        const afterText = replaceTikzAndClean(parsed.after, id, figState, figMetaByKey, errors);
        after = afterText || undefined;
        cols = parsed.cols;
        embeddedFigCount += figState.used;

        if (figState.used !== expectedFigs.length) {
          errors.push(
            `${id}: 嵌入附圖數 (${figState.used}) 與 figs.json (${expectedFigs.length}) 不符`
          );
        }
      }
    } else {
      stem = String(q.tex?.stem || '').trim();
      after = q.tex?.after ? String(q.tex.after).trim() : undefined;
      opts = Array.isArray(q.tex?.opts)
        ? q.tex.opts.map((o) => String(o).trim())
        : undefined;
      cols = typeof q.tex?.cols === 'number' ? q.tex.cols : undefined;
    }

    formulaCount += verifyMathText(`${id}.stem`, stem, errors);
    formulaCount += verifyMathText(`${id}.after`, after, errors);
    if (opts) {
      opts.forEach((o, i) => {
        formulaCount += verifyMathText(`${id}.opt[${i}]`, o, errors);
      });
    }

    const cleanOptStats = Array.isArray(q.opt)
      ? q.opt.map((o) => ({
          k: String(o.k),
          T: typeof o.T === 'number' ? o.T : null,
          H: typeof o.H === 'number' ? o.H : null,
          L: typeof o.L === 'number' ? o.L : null,
          ok: Boolean(o.ok)
        }))
      : undefined;

    const isMakeup = id.includes('-MR-');
    const qType = String(q.type);

    return {
      id,
      subj: String(q.subj),
      year: Number(q.year),
      ...(isMakeup ? { makeup: true } : {}),
      q: String(q.q),
      type: qType,
      pts: typeof q.pts === 'number' ? q.pts : null,
      ans: normalizeAnswerString(qType, q.ans),
      ...(Array.isArray(q.rows) && q.rows.length > 0 ? { rows: q.rows.map(String) } : {}),
      codes: Array.isArray(q.codes) ? q.codes.map(String) : [],
      ...(Array.isArray(q.perf) && q.perf.length > 0 ? { perf: q.perf.map(String) } : {}),
      cat: String(q.cat || ''),
      ...(q.kw ? { kw: String(q.kw) } : {}),
      ...(q.group ? { group: String(q.group) } : {}),
      ...(typeof q.P === 'number' ? { P: q.P } : {}),
      ...(typeof q.Ph === 'number' ? { Ph: q.Ph } : {}),
      ...(typeof q.Pl === 'number' ? { Pl: q.Pl } : {}),
      ...(typeof q.D === 'number' ? { D: q.D } : {}),
      ...(cleanOptStats && cleanOptStats.length > 0 ? { optStats: cleanOptStats } : {}),
      stem,
      ...(after ? { after } : {}),
      ...(opts && opts.length > 0 ? { opts } : {}),
      ...(typeof cols === 'number' ? { cols } : {})
    };
  });

  // 依年份新到舊、數A→數B→數學、正考優先於補考、題號順序排列
  const subjOrder = { 數A: 0, 數B: 1, 數學: 2 };
  items.sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    const sa = subjOrder[a.subj] ?? 9;
    const sb = subjOrder[b.subj] ?? 9;
    if (sa !== sb) return sa !== sb ? sa - sb : 0;
    const ma = a.makeup ? 1 : 0;
    const mb = b.makeup ? 1 : 0;
    if (ma !== mb) return ma - mb;
    return a.id.localeCompare(b.id);
  });

  if (embeddedFigCount !== svgCount) {
    errors.push(`總嵌入附圖數 (${embeddedFigCount}) 與匯出 SVG 總數 (${svgCount}) 不符`);
  }

  if (errors.length > 0) {
    console.error(`發現 ${errors.length} 項驗證錯誤：`);
    errors.slice(0, 30).forEach((e) => console.error(' -', e));
    process.exit(1);
  }

  const years = [...new Set(items.map((x) => x.year))].sort((a, b) => b - a);
  const output = {
    version: '1.1',
    generatedAt: new Date().toISOString().slice(0, 10),
    sourceNote: '歷屆學測官方試題與大考中心公開統計（純淨 TikZ 重繪 SVG，已排除出版社難易度與原卷切圖）',
    totalQuestions: items.length,
    years,
    groups,
    items
  };

  const jsonStr = JSON.stringify(output);
  fs.writeFileSync(OUT_JSON_PATH, jsonStr, 'utf8');

  console.log(`✅ 轉檔成功！`);
  console.log(`  - 題目總數：${items.length} 題（${years[years.length - 1]}–${years[0]} 年，含 91/92 補考）`);
  console.log(`  - 題組共同敘述：${Object.keys(groups).length} 組`);
  console.log(`  - 純淨 TikZ SVG：${svgCount} 張（全數內嵌驗證通過，共 ${(totalSvgBytes / 1024).toFixed(1)} KB）`);
  console.log(`  - 已驗證 KaTeX 公式：${formulaCount} 處（Errors: 0）`);
  console.log(`  - JSON 檔案大小：${(Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1)} KB -> ${OUT_JSON_PATH}`);
}

main();
