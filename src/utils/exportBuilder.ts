import { allConcepts, BOOKS_BY_ID } from '../data/books';
import {
  EXAM_PACKS_BY_ID,
  ExamPackId,
  getAllWeakConcepts,
  getPackConcepts,
  isWeakRecord
} from '../data/examPacks';
import { ConceptItem, ConceptUserRecord, ReadyBookId } from '../types';
import { seededShuffle } from './battleQuestionBuilder';
import { buildQuizShareUrl, formatUnitNumbersCompact } from './shareLink';
import { getAllDueConcepts } from './srsEngine';

export type ExportScopeKind =
  | 'units'
  | 'due'
  | 'weak'
  | 'allWeak'
  | 'starred'
  | 'allStarred'
  | 'pack'
  | 'custom';

export type ExportSortMode = 'unit' | 'wrongFirst' | 'random';

export type WorksheetFormat = 'cloze' | 'mixed' | 'recall';

export type WorksheetEdition = 'student' | 'teacher' | 'both';

export type MarkdownTemplate = 'obsidian-full' | 'obsidian-quiz' | 'table';

/** 由外部頁面帶入 F06 匯出中心之預設設定 */
export interface ExportLaunchPreset {
  initialTab?: 'worksheet' | 'markdown';
  scopeKind: ExportScopeKind;
  bookId?: ReadyBookId;
  units?: number[];
  packId?: ExamPackId;
  customConcepts?: ConceptItem[];
  customTitle?: string;
}

export interface ExportFilterConfig {
  scopeKind: ExportScopeKind;
  bookId: ReadyBookId;
  selectedUnits: number[];
  packId: ExamPackId;
  customConcepts?: ConceptItem[];
  customTitle?: string;
  onlyHighImportance: boolean;
  sortMode: ExportSortMode;
  maxCount: number; // 0 或 >= 999 表示全部
  shuffleSeed: number;
}

export interface ResolvedExportSelection {
  concepts: ConceptItem[];
  totalMatched: number;
  scopeLabel: string;
  defaultTitle: string;
  defaultSubtitle: string;
  fileSlug: string;
  shareUrl: string | null;
}

export type WorksheetItemKind = 'mcq' | 'cloze' | 'tf' | 'recall';

export interface BuiltWorksheetItem {
  number: number;
  kind: WorksheetItemKind;
  concept: ConceptItem;
  prompt: string;
  options?: string[];
  answerLabel: string;
  answerText: string;
  explanation: string;
}

export interface WorksheetSection {
  sectionTitle: string;
  sectionHint: string;
  items: BuiltWorksheetItem[];
}

export interface BuiltWorksheet {
  sections: WorksheetSection[];
  totalItems: number;
}

export interface MarkdownExportOptions {
  template: MarkdownTemplate;
  includeFrontmatter: boolean;
  includeExampleAndPitfall: boolean;
  includePersonalNotes: boolean;
  title: string;
  scopeLabel: string;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function getTodayStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 依匯出設定從題庫篩選、排序並截斷目標觀念清單 */
export function resolveExportConcepts(
  config: ExportFilterConfig,
  getRecord: (id: string) => ConceptUserRecord
): ResolvedExportSelection {
  const book = BOOKS_BY_ID[config.bookId] ?? BOOKS_BY_ID.math2;
  let baseList: ConceptItem[] = [];
  let scopeLabel = '';
  let defaultTitle = '';
  let defaultSubtitle = '';
  let fileSlug = '';
  let shareUrl: string | null = null;

  if (config.scopeKind === 'custom' && config.customConcepts && config.customConcepts.length > 0) {
    baseList = [...config.customConcepts];
    const label = config.customTitle?.trim() || '自訂篩選清單';
    scopeLabel = label;
    defaultTitle = `數練・速練｜${label}`;
    defaultSubtitle = `共 ${baseList.length} 則精選觀念`;
    fileSlug = `custom-${baseList.length}`;
    shareUrl = null;
  } else if (config.scopeKind === 'due') {
    baseList = getAllDueConcepts(getRecord);
    scopeLabel = '今日待練（SRS 遺忘曲線到期）';
    defaultTitle = '數練・速練｜今日待練遺忘曲線速測卷';
    defaultSubtitle = '依 1→3→7→14→30 天記憶曲線自動排程之今日到期觀念';
    fileSlug = 'srs-due';
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'due',
      selectedUnits: [],
      mode: 'mixed',
      questionCount: Math.min(20, Math.max(5, baseList.length || 10)),
      autostart: false
    });
  } else if (config.scopeKind === 'allWeak') {
    baseList = getAllWeakConcepts(getRecord);
    scopeLabel = '全 10 冊跨冊總錯題本';
    defaultTitle = '數練・速練｜跨冊錯題本觀念速測卷';
    defaultSubtitle = '涵蓋全 10 冊不熟／曾答錯觀念';
    fileSlug = 'all-weak';
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'allWeak',
      selectedUnits: [],
      mode: 'mixed',
      questionCount: Math.min(20, Math.max(5, baseList.length || 10)),
      autostart: false
    });
  } else if (config.scopeKind === 'allStarred') {
    baseList = allConcepts.filter((c) => getRecord(c.id).starred);
    scopeLabel = '全 10 冊星號收藏';
    defaultTitle = '數練・速練｜跨冊星號收藏複習';
    defaultSubtitle = '全 10 冊個人星號標記重點觀念';
    fileSlug = 'all-starred';
    shareUrl = null;
  } else if (config.scopeKind === 'weak') {
    baseList = book.concepts.filter((c) => isWeakRecord(getRecord(c.id)));
    scopeLabel = `${book.title}・不熟／錯題本`;
    defaultTitle = `${book.title}｜錯題本觀念小考`;
    defaultSubtitle = `${book.gradeLabel}・個人不熟與曾錯觀念`;
    fileSlug = `${book.id}-weak`;
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'weak',
      selectedUnits: [],
      mode: 'mixed',
      questionCount: Math.min(20, Math.max(5, baseList.length || 10)),
      autostart: false
    });
  } else if (config.scopeKind === 'starred') {
    baseList = book.concepts.filter((c) => getRecord(c.id).starred);
    scopeLabel = `${book.title}・★ 星號收藏`;
    defaultTitle = `${book.title}｜星號收藏觀念小考`;
    defaultSubtitle = `${book.gradeLabel}・個人收藏重點觀念`;
    fileSlug = `${book.id}-starred`;
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'starred',
      selectedUnits: [],
      mode: 'mixed',
      questionCount: Math.min(20, Math.max(5, baseList.length || 10)),
      autostart: false
    });
  } else if (config.scopeKind === 'pack') {
    const pack = EXAM_PACKS_BY_ID[config.packId] ?? EXAM_PACKS_BY_ID.gsat_a;
    baseList = getPackConcepts(pack.id);
    scopeLabel = `${pack.label}（${pack.desc}）`;
    defaultTitle = `${pack.label}｜大考核心觀念小考`;
    defaultSubtitle = `${pack.desc}・108 課綱跨冊總複習`;
    fileSlug = `pack-${pack.id}`;
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'pack',
      packId: pack.id,
      selectedUnits: [],
      mode: 'mixed',
      questionCount: 15,
      autostart: false
    });
  } else {
    const allUnitNums = book.units.map((u) => u.unitNumber);
    const chosenUnits =
      config.selectedUnits.length > 0
        ? config.selectedUnits.filter((u) => allUnitNums.includes(u))
        : allUnitNums;
    const unitSet = new Set(chosenUnits);
    baseList = book.concepts.filter((c) => unitSet.has(c.unitNumber));
    const unitCompact = formatUnitNumbersCompact(chosenUnits, allUnitNums.length);
    scopeLabel = `${book.title}・${unitCompact}`;
    defaultTitle = `${book.title}｜${unitCompact} 觀念小考`;
    defaultSubtitle = `${book.gradeLabel}・108 課綱觀念檢核`;
    fileSlug = `${book.id}-${chosenUnits.length === allUnitNums.length ? 'all' : `u${chosenUnits.join('-')}`}`;
    shareUrl = buildQuizShareUrl({
      bookId: book.id,
      scopeKind: 'units',
      selectedUnits: chosenUnits,
      mode: 'mixed',
      questionCount: Math.min(20, Math.max(5, baseList.length || 10)),
      autostart: true
    });
  }

  let filtered = config.onlyHighImportance
    ? baseList.filter((c) => c.importance === 3)
    : [...baseList];

  const totalMatched = filtered.length;

  if (config.sortMode === 'wrongFirst') {
    filtered.sort((a, b) => {
      const ra = getRecord(a.id);
      const rb = getRecord(b.id);
      if (rb.wrongCount !== ra.wrongCount) return rb.wrongCount - ra.wrongCount;
      if (b.importance !== a.importance) return b.importance - a.importance;
      return a.id.localeCompare(b.id);
    });
  } else if (config.sortMode === 'random') {
    filtered = seededShuffle(filtered, config.shuffleSeed);
  }
  // sortMode === 'unit' 維持原始冊別與單元順序（custom 亦保留原傳入順序）

  const limit = config.maxCount > 0 && config.maxCount < 999 ? config.maxCount : filtered.length;
  const concepts = filtered.slice(0, limit);

  return {
    concepts,
    totalMatched,
    scopeLabel,
    defaultTitle,
    defaultSubtitle,
    fileSlug,
    shareUrl
  };
}

/** 依考卷形式與確定性種子產生考卷大題結構（確保學生卷與教師解答卷 100% 同序同選項） */
export function buildWorksheet(params: {
  concepts: ConceptItem[];
  format: WorksheetFormat;
  includeClozeOptions: boolean;
  shuffleSeed: number;
}): BuiltWorksheet {
  const { concepts, format, includeClozeOptions, shuffleSeed } = params;
  if (concepts.length === 0) {
    return { sections: [], totalItems: 0 };
  }

  if (format === 'recall') {
    const items: BuiltWorksheetItem[] = concepts.map((concept, idx) => ({
      number: idx + 1,
      kind: 'recall',
      concept,
      prompt: concept.name,
      answerLabel: concept.symbol,
      answerText: concept.statement,
      explanation: `適用前提：${concept.conditions}`
    }));
    return {
      sections: [
        {
          sectionTitle: '一、核心定義、公式與適用前提默寫',
          sectionHint: '請寫出各數學觀念之核心公式／定義敘述，並標明必要限制條件。',
          items
        }
      ],
      totalItems: items.length
    };
  }

  if (format === 'cloze') {
    const items: BuiltWorksheetItem[] = concepts.map((concept, idx) => {
      const itemSeed = (shuffleSeed + (idx + 1) * 2654435761) >>> 0;
      const options = includeClozeOptions
        ? seededShuffle(concept.quiz.clozeOptions, itemSeed)
        : undefined;
      const ansIdx = options ? Math.max(0, options.indexOf(concept.quiz.clozeAnswer)) : -1;
      const ansLetter = ansIdx >= 0 ? OPTION_LETTERS[ansIdx] : '';

      return {
        number: idx + 1,
        kind: 'cloze',
        concept,
        prompt: concept.quiz.clozeTemplate,
        options,
        answerLabel: ansLetter ? `(${ansLetter})` : '',
        answerText: concept.quiz.clozeAnswer,
        explanation: `完整敘述：${concept.statement}（前提：${concept.conditions}）`
      };
    });

    return {
      sections: [
        {
          sectionTitle: includeClozeOptions
            ? '一、關鍵條件填充題（附選項提示）'
            : '一、關鍵條件填充題（請將正確數學式或敘述填入畫線處）',
          sectionHint: includeClozeOptions
            ? '請由各題下方選項選出最精確之條件或公式填入空格。'
            : '請於各題畫線處寫出正確公式、符號或成立條件。',
          items
        }
      ],
      totalItems: items.length
    };
  }

  // mixed：綜合小考（自動依題數均分為 一、觀念選擇題；二、關鍵條件填充題；三、觀念抓錯是非題）
  const mcqBucket: ConceptItem[] = [];
  const clozeBucket: ConceptItem[] = [];
  const tfBucket: ConceptItem[] = [];

  concepts.forEach((c, idx) => {
    const mod = idx % 3;
    if (mod === 0) mcqBucket.push(c);
    else if (mod === 1) clozeBucket.push(c);
    else tfBucket.push(c);
  });

  const sections: WorksheetSection[] = [];
  const chineseNums = ['一', '二', '三'];
  let sectionIdx = 0;

  if (mcqBucket.length > 0) {
    const items: BuiltWorksheetItem[] = mcqBucket.map((concept, idx) => {
      const itemSeed = (shuffleSeed + (idx + 11) * 2246822519) >>> 0;
      const options = seededShuffle(
        [concept.quiz.mcqCorrect, ...concept.quiz.mcqDistractors],
        itemSeed
      );
      const ansIdx = Math.max(0, options.indexOf(concept.quiz.mcqCorrect));
      return {
        number: idx + 1,
        kind: 'mcq',
        concept,
        prompt: concept.quiz.mcqPrompt,
        options,
        answerLabel: OPTION_LETTERS[ansIdx] ?? 'A',
        answerText: concept.quiz.mcqCorrect,
        explanation: `核心觀念：${concept.statement}（前提：${concept.conditions}）`
      };
    });
    sections.push({
      sectionTitle: `${chineseNums[sectionIdx++]}、觀念單選題（共 ${items.length} 題）`,
      sectionHint: '請將最正確的選項代號填入題前括號中。',
      items
    });
  }

  if (clozeBucket.length > 0) {
    const items: BuiltWorksheetItem[] = clozeBucket.map((concept, idx) => {
      const itemSeed = (shuffleSeed + (idx + 101) * 3266489917) >>> 0;
      const options = includeClozeOptions
        ? seededShuffle(concept.quiz.clozeOptions, itemSeed)
        : undefined;
      const ansIdx = options ? Math.max(0, options.indexOf(concept.quiz.clozeAnswer)) : -1;
      const ansLetter = ansIdx >= 0 ? OPTION_LETTERS[ansIdx] : '';
      return {
        number: idx + 1,
        kind: 'cloze',
        concept,
        prompt: concept.quiz.clozeTemplate,
        options,
        answerLabel: ansLetter ? `(${ansLetter})` : '',
        answerText: concept.quiz.clozeAnswer,
        explanation: `前提提醒：${concept.conditions}`
      };
    });
    sections.push({
      sectionTitle: `${chineseNums[sectionIdx++]}、關鍵條件填充題（共 ${items.length} 題）`,
      sectionHint: includeClozeOptions
        ? '請選出或填入最精確的公式與成立條件。'
        : '請於畫線處填入正確的數學式或成立條件。',
      items
    });
  }

  if (tfBucket.length > 0) {
    const items: BuiltWorksheetItem[] = tfBucket.map((concept, idx) => ({
      number: idx + 1,
      kind: 'tf',
      concept,
      prompt: concept.quiz.tfStatement,
      answerLabel: concept.quiz.tfAnswer ? '○' : '×',
      answerText: concept.quiz.tfAnswer ? '正確' : '錯誤',
      explanation: concept.quiz.tfReason
    }));
    sections.push({
      sectionTitle: `${chineseNums[sectionIdx++]}、觀念抓錯是非題（共 ${items.length} 題）`,
      sectionHint: '敘述完全正確請填「○」，有前提漏寫或觀念錯誤請填「×」。',
      items
    });
  }

  return {
    sections,
    totalItems: concepts.length
  };
}

function escapeMdTableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function masteryText(m: ConceptUserRecord['mastery']): string {
  if (m === 'mastered') return '已精熟';
  if (m === 'learning') return '需加強';
  return '未學習';
}

/** 產生相容 Obsidian 的 Markdown 複習單（完整保留 $LaTeX$ 與 CON- 編碼） */
export function buildMarkdownDocument(
  concepts: ConceptItem[],
  getRecord: (id: string) => ConceptUserRecord,
  options: MarkdownExportOptions
): string {
  const today = getTodayStamp();
  const lines: string[] = [];

  if (options.includeFrontmatter) {
    lines.push('---');
    lines.push('類型: 複習單');
    lines.push('來源: 數練速練 MathSprint');
    lines.push(`範圍: ${options.scopeLabel}`);
    lines.push(`觀念數: ${concepts.length}`);
    lines.push(`建立日期: ${today}`);
    lines.push('---');
    lines.push('');
  }

  lines.push(`# ${options.title}`);
  lines.push('');
  lines.push(
    `> 範圍：${options.scopeLabel}｜共 ${concepts.length} 則觀念｜匯出日期：${today}`
  );
  lines.push('');

  if (concepts.length === 0) {
    lines.push('_（目前篩選範圍內無符合條件之觀念）_');
    return lines.join('\n');
  }

  if (options.template === 'table') {
    lines.push('| 觀念編碼 | 冊別／單元 | 觀念名稱 | 核心公式／符號 | 適用前提 | 狀態 |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :---: |');
    concepts.forEach((c) => {
      const rec = getRecord(c.id);
      const uCode = `U${String(c.unitNumber).padStart(2, '0')}`;
      const statusParts = [masteryText(rec.mastery)];
      if (rec.starred) statusParts.push('★');
      if (rec.wrongCount > 0) statusParts.push(`錯${rec.wrongCount}`);
      lines.push(
        `| \`${c.id}\` | ${escapeMdTableCell(c.book)} ${uCode} | **${escapeMdTableCell(c.name)}** | $${escapeMdTableCell(c.symbol)}$ | ${escapeMdTableCell(c.conditions)} | ${statusParts.join(' ')} |`
      );
    });
    return lines.join('\n');
  }

  // 依「冊別 + 單元」分群（保持出現順序）
  const groups: Array<{ key: string; heading: string; items: ConceptItem[] }> = [];
  const groupMap = new Map<string, { key: string; heading: string; items: ConceptItem[] }>();

  for (const c of concepts) {
    const uCode = `U${String(c.unitNumber).padStart(2, '0')}`;
    const key = `${c.bookId}-${uCode}`;
    let grp = groupMap.get(key);
    if (!grp) {
      grp = {
        key,
        heading: `${c.book}｜${uCode} ${c.unitTitle}`,
        items: []
      };
      groupMap.set(key, grp);
      groups.push(grp);
    }
    grp.items.push(c);
  }

  if (options.template === 'obsidian-quiz') {
    let qNum = 1;
    for (const grp of groups) {
      lines.push(`## ${grp.heading}`);
      lines.push('');
      for (const c of grp.items) {
        const rec = getRecord(c.id);
        const blankFilled = c.quiz.clozeTemplate.replace(/\{\{blank\}\}/g, '＿＿＿＿＿＿');
        const hotMark = c.importance === 3 ? '（核心必考）' : '';
        const wrongMark = rec.wrongCount > 0 ? `｜曾錯 ${rec.wrongCount} 次` : '';
        lines.push(`### ${qNum}. ${c.name}${hotMark}`);
        lines.push(`- 編碼：\`${c.id}\`｜${c.category}｜課綱：${c.curriculumCodes.join('、')}${wrongMark}`);
        lines.push(`- **填空自測**：${blankFilled}`);
        lines.push(`- **是非辨析**：${c.quiz.tfStatement}`);
        lines.push('');
        lines.push('> [!tip]- 展開解答與觀念核心');
        lines.push(`> - **填空正解**：${c.quiz.clozeAnswer}`);
        lines.push(
          `> - **是非正解**：${c.quiz.tfAnswer ? '○ 正確' : '× 錯誤'}（${c.quiz.tfReason}）`
        );
        lines.push(`> - **核心公式**：$${c.symbol}$`);
        lines.push(`> - **完整敘述**：${c.statement}`);
        lines.push(`> - **適用前提**：${c.conditions}`);
        if (options.includeExampleAndPitfall) {
          lines.push(`> - **高頻陷阱**：${c.pitfall}`);
        }
        if (options.includePersonalNotes && rec.note.trim()) {
          lines.push(`> - **個人筆記**：${rec.note.trim().replace(/\r?\n/g, ' ')}`);
        }
        lines.push('');
        qNum += 1;
      }
    }
    return lines.join('\n').trimEnd() + '\n';
  }

  // obsidian-full：Obsidian 完整觀念複習單
  for (const grp of groups) {
    lines.push(`## ${grp.heading}`);
    lines.push('');
    for (const c of grp.items) {
      const rec = getRecord(c.id);
      const badges: string[] = [c.category];
      if (c.importance === 3) badges.push('必考');
      if (rec.starred) badges.push('★ 收藏');
      if (rec.wrongCount > 0) badges.push(`曾錯 ${rec.wrongCount} 次`);
      badges.push(masteryText(rec.mastery));

      lines.push(`### \`${c.id}\` ${c.name}`);
      lines.push(
        `- **小節**：${c.section}｜**課綱**：\`${c.curriculumCodes.join('`, `')}\`｜**狀態**：${badges.join('・')}`
      );
      if (c.enName) {
        lines.push(`- **英文名稱**：*${c.enName}*`);
      }
      lines.push('');
      lines.push('$$');
      lines.push(c.symbol);
      lines.push('$$');
      lines.push('');
      lines.push(`- **嚴謹敘述**：${c.statement}`);
      lines.push(`- **適用前提**：${c.conditions}`);
      lines.push(`- **白話補充**：${c.explanation}`);

      if (options.includeExampleAndPitfall) {
        lines.push(`- **標準範例**：${c.example}`);
        lines.push('');
        lines.push('> [!warning] 高頻陷阱');
        lines.push(`> ${c.pitfall}`);
      }

      if (options.includePersonalNotes && rec.note.trim()) {
        lines.push('');
        lines.push('> [!note] 個人口訣／筆記');
        rec.note
          .trim()
          .split(/\r?\n/)
          .forEach((nLine) => {
            lines.push(`> ${nLine}`);
          });
      }

      lines.push('');
      lines.push('---');
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function buildMarkdownFileName(fileSlug: string): string {
  return `mathsprint-${fileSlug}-${getTodayStamp()}.md`;
}
