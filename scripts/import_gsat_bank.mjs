/**
 * F09 歷屆學測真題純淨轉檔腳本
 *
 * 來源：C:\題庫\工具\網頁產生\學測\資料\bank_base.json 與 figs.json
 * 輸出：
 *   - public/gsat/gsat_bank.json（輕量純淨真題資料，動態按需載入，不拖慢首屏）
 *   - public/gsat/fig/<id>.svg（純淨 TikZ 重繪向量圖）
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

/** 驗證一段含 $...$ / $$...$$ / \[...\] 的數學文本，所有數學式皆可由 KaTeX 零錯誤渲染 */
function verifyMathText(label, text, errors) {
  if (!text) return 0;
  let count = 0;
  const regex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\.|[^$\\])+\$)/g;
  let m;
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
  return count;
}

function main() {
  if (!fs.existsSync(BANK_BASE_PATH) || !fs.existsSync(FIGS_PATH)) {
    console.error('找不到本機學測題庫來源檔：', BANK_BASE_PATH);
    process.exit(1);
  }

  const rawBank = JSON.parse(fs.readFileSync(BANK_BASE_PATH, 'utf8'));
  const rawFigs = JSON.parse(fs.readFileSync(FIGS_PATH, 'utf8'));

  fs.mkdirSync(OUT_FIG_DIR, { recursive: true });

  // 1. 匯出所有純淨 TikZ 重繪 SVG（嚴格不碰 media.json 原卷切圖）
  const figMetaById = new Map();
  let svgCount = 0;
  let totalSvgBytes = 0;

  for (const [figKey, figObj] of Object.entries(rawFigs)) {
    if (!figObj || typeof figObj.svg !== 'string') continue;
    if (!figObj.svg.startsWith('data:image/svg+xml;base64,')) {
      console.warn('略過非 SVG 資料：', figKey);
      continue;
    }
    const baseId = figKey.replace(/-\d+$/, '');
    const b64 = figObj.svg.slice('data:image/svg+xml;base64,'.length);
    const buf = Buffer.from(b64, 'base64');
    const fileName = `${baseId}.svg`;
    fs.writeFileSync(path.join(OUT_FIG_DIR, fileName), buf);
    figMetaById.set(baseId, {
      fig: `gsat/fig/${fileName}`,
      figw: typeof figObj.w === 'number' ? figObj.w : undefined
    });
    svgCount += 1;
    totalSvgBytes += buf.length;
  }

  const katexErrors = [];
  let formulaCount = 0;

  // 2. 整理題組共同敘述（GT）
  const groups = {};
  for (const [gid, g] of Object.entries(rawBank.GT || {})) {
    const stem = String(g.stem || '').trim();
    const after = g.after ? String(g.after).trim() : undefined;
    formulaCount += verifyMathText(`GT:${gid}.stem`, stem, katexErrors);
    formulaCount += verifyMathText(`GT:${gid}.after`, after, katexErrors);

    const figMeta = figMetaById.get(gid);
    groups[gid] = {
      id: gid,
      stem,
      ...(after ? { after } : {}),
      ...(figMeta ? { fig: figMeta.fig, figw: figMeta.figw ?? g.figw } : {})
    };
  }

  // 3. 整理全歷屆學測真題（嚴格排除 diff、src、stemH、原卷切圖）
  const rawItems = Array.isArray(rawBank.items) ? rawBank.items : [];
  const items = rawItems.map((q) => {
    const stem = String(q.tex?.stem || '').trim();
    const after = q.tex?.after ? String(q.tex.after).trim() : undefined;
    const opts = Array.isArray(q.tex?.opts)
      ? q.tex.opts.map((o) => String(o).trim())
      : undefined;

    formulaCount += verifyMathText(`${q.id}.stem`, stem, katexErrors);
    formulaCount += verifyMathText(`${q.id}.after`, after, katexErrors);
    if (opts) {
      opts.forEach((o, i) => {
        formulaCount += verifyMathText(`${q.id}.opt[${i}]`, o, katexErrors);
      });
    }

    const figMeta = figMetaById.get(q.id);
    const cleanOptStats = Array.isArray(q.opt)
      ? q.opt.map((o) => ({
          k: String(o.k),
          T: typeof o.T === 'number' ? o.T : null,
          H: typeof o.H === 'number' ? o.H : null,
          L: typeof o.L === 'number' ? o.L : null,
          ok: Boolean(o.ok)
        }))
      : undefined;

    return {
      id: String(q.id),
      subj: String(q.subj),
      year: Number(q.year),
      q: String(q.q),
      type: String(q.type),
      pts: typeof q.pts === 'number' ? q.pts : null,
      ans: String(q.ans ?? '').trim(),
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
      ...(typeof q.tex?.cols === 'number' ? { cols: q.tex.cols } : {}),
      ...(figMeta ? { fig: figMeta.fig, figw: figMeta.figw ?? q.tex?.figw } : {})
    };
  });

  // 依年份新到舊、數A→數B→數學、題號順序排列
  const subjOrder = { 數A: 0, 數B: 1, 數學: 2 };
  items.sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    const sa = subjOrder[a.subj] ?? 9;
    const sb = subjOrder[b.subj] ?? 9;
    if (sa !== sb) return sa - sb;
    return a.id.localeCompare(b.id);
  });

  if (katexErrors.length > 0) {
    console.error(`發現 ${katexErrors.length} 處 KaTeX 渲染錯誤：`);
    katexErrors.slice(0, 20).forEach((e) => console.error(' -', e));
    process.exit(1);
  }

  const years = [...new Set(items.map((x) => x.year))].sort((a, b) => b - a);
  const output = {
    version: '1.0',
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
  console.log(`  - 題目總數：${items.length} 題（${years[years.length - 1]}–${years[0]} 年）`);
  console.log(`  - 題組共同敘述：${Object.keys(groups).length} 組`);
  console.log(`  - 純淨 TikZ SVG：${svgCount} 張（共 ${(totalSvgBytes / 1024).toFixed(1)} KB）`);
  console.log(`  - 已驗證 KaTeX 公式：${formulaCount} 處（Errors: 0）`);
  console.log(`  - JSON 檔案大小：${(Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1)} KB -> ${OUT_JSON_PATH}`);
}

main();
