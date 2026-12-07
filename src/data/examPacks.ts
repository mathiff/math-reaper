import { allConcepts, BOOKS_BY_ID, READY_BOOKS } from './books';
import { ConceptItem, ConceptUserRecord, ReadyBookId } from '../types';

export type ExamPackId = 'gsat_a' | 'gsat_b' | 'ast_jia' | 'ast_yi';

export interface ExamPack {
  id: ExamPackId;
  label: string;
  shortLabel: string;
  desc: string;
  bookIds: ReadyBookId[];
}

// 跨冊大考範圍（分科僅收錄選修冊，必修範圍請搭配學測數 A／數 B）
export const EXAM_PACKS: ExamPack[] = [
  {
    id: 'gsat_a',
    label: '學測數 A',
    shortLabel: '學測數A',
    desc: '數學 1＋2＋3A＋4A',
    bookIds: ['math1', 'math2', 'math3a', 'math4a']
  },
  {
    id: 'gsat_b',
    label: '學測數 B',
    shortLabel: '學測數B',
    desc: '數學 1＋2＋3B＋4B',
    bookIds: ['math1', 'math2', 'math3b', 'math4b']
  },
  {
    id: 'ast_jia',
    label: '分科數甲（選修）',
    shortLabel: '數甲選修',
    desc: '選修數學甲 上＋下',
    bookIds: ['math_jia_1', 'math_jia_2']
  },
  {
    id: 'ast_yi',
    label: '分科數乙（選修）',
    shortLabel: '數乙選修',
    desc: '選修數學乙 上＋下',
    bookIds: ['math_yi_1', 'math_yi_2']
  }
];

export const EXAM_PACKS_BY_ID: Record<ExamPackId, ExamPack> = {
  gsat_a: EXAM_PACKS[0],
  gsat_b: EXAM_PACKS[1],
  ast_jia: EXAM_PACKS[2],
  ast_yi: EXAM_PACKS[3]
};

export function isExamPackId(value: string | null | undefined): value is ExamPackId {
  return Boolean(value && value in EXAM_PACKS_BY_ID);
}

const packConceptCache = new Map<ExamPackId, ConceptItem[]>();

export function getPackConcepts(packId: ExamPackId): ConceptItem[] {
  const cached = packConceptCache.get(packId);
  if (cached) return cached;
  const list = EXAM_PACKS_BY_ID[packId].bookIds.flatMap((id) => BOOKS_BY_ID[id].concepts);
  packConceptCache.set(packId, list);
  return list;
}

/** 依任意多冊 ID 集合取得聯集且去重之觀念題庫（維持全 10 冊標準順序） */
export function getMultiBooksConcepts(bookIds: ReadyBookId[]): ConceptItem[] {
  if (bookIds.length === 0) return [];
  const bookSet = new Set<ReadyBookId>(bookIds);
  return READY_BOOKS.filter((b) => bookSet.has(b.id)).flatMap((b) => b.concepts);
}

/** 依多個大考包聯集並去重取得對應冊別清單 */
export function getBookIdsForPacks(packIds: ExamPackId[]): ReadyBookId[] {
  const set = new Set<ReadyBookId>();
  for (const pid of packIds) {
    const pack = EXAM_PACKS_BY_ID[pid];
    if (!pack) continue;
    for (const bid of pack.bookIds) {
      set.add(bid);
    }
  }
  return READY_BOOKS.filter((b) => set.has(b.id)).map((b) => b.id);
}

/** 依多個大考包取得聯集去重之觀念題庫 */
export function getMultiPacksConcepts(packIds: ExamPackId[]): ConceptItem[] {
  return getMultiBooksConcepts(getBookIdsForPacks(packIds));
}

/** 判斷目前選取的冊別集合是否完整包含某一大考包 */
export function isPackIncludedInBooks(packId: ExamPackId, selectedBooks: ReadyBookId[]): boolean {
  const set = new Set(selectedBooks);
  return EXAM_PACKS_BY_ID[packId].bookIds.every((bid) => set.has(bid));
}

/** 切換某大考包時，精準處理重疊冊別（取消學測A時，若學測B仍勾選則保留共同的數1與數2） */
export function togglePackInBooks(
  packId: ExamPackId,
  currentBooks: ReadyBookId[]
): ReadyBookId[] {
  const pack = EXAM_PACKS_BY_ID[packId];
  const currentSet = new Set<ReadyBookId>(currentBooks);
  const alreadyIncluded = pack.bookIds.every((bid) => currentSet.has(bid));

  if (!alreadyIncluded) {
    pack.bookIds.forEach((bid) => currentSet.add(bid));
  } else {
    // 找出其餘仍然完整被選中的大考包，保留它們需要的冊別
    const protectedBooks = new Set<ReadyBookId>();
    for (const other of EXAM_PACKS) {
      if (other.id === packId) continue;
      if (other.bookIds.every((bid) => currentSet.has(bid))) {
        other.bookIds.forEach((bid) => protectedBooks.add(bid));
      }
    }
    for (const bid of pack.bookIds) {
      if (!protectedBooks.has(bid)) {
        currentSet.delete(bid);
      }
    }
  }

  return READY_BOOKS.filter((b) => currentSet.has(b.id)).map((b) => b.id);
}

/** 將多冊選取轉成人類易讀的簡短標籤（若剛好對應大考包組合則直接顯示組合名） */
export function formatSelectedBooksLabel(bookIds: ReadyBookId[]): string {
  if (bookIds.length === 0) return '未選擇冊別';
  if (bookIds.length === READY_BOOKS.length) return '全 10 冊總複習';

  const bookSet = new Set<ReadyBookId>(bookIds);
  const matchedPacks = EXAM_PACKS.filter((p) => p.bookIds.every((id) => bookSet.has(id)));
  if (matchedPacks.length > 0) {
    const coveredByPacks = new Set<ReadyBookId>(matchedPacks.flatMap((p) => p.bookIds));
    const extras = READY_BOOKS.filter((b) => bookSet.has(b.id) && !coveredByPacks.has(b.id));
    const packLabel = matchedPacks.map((p) => p.shortLabel).join('＋');
    if (extras.length === 0) {
      return packLabel;
    }
    return `${packLabel}＋${extras.map((b) => b.title.replace('選修數學', '數')).join('、')}`;
  }

  const ordered = READY_BOOKS.filter((b) => bookSet.has(b.id));
  if (ordered.length <= 3) {
    return ordered.map((b) => b.title).join('＋');
  }
  return `${ordered.slice(0, 2).map((b) => b.title).join('、')} 等 ${ordered.length} 冊`;
}

export function isWeakRecord(rec: ConceptUserRecord): boolean {
  return rec.mastery === 'learning' || rec.wrongCount > 0;
}

export function getAllWeakConcepts(getRecord: (id: string) => ConceptUserRecord): ConceptItem[] {
  return allConcepts.filter((c) => isWeakRecord(getRecord(c.id)));
}

export function getAllStarredConcepts(
  getRecord: (id: string) => ConceptUserRecord
): ConceptItem[] {
  return allConcepts.filter((c) => getRecord(c.id).starred);
}
