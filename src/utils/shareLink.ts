import { allConcepts, BOOKS_BY_ID, READY_BOOKS } from '../data/books';
import { EXAM_PACKS_BY_ID, ExamPackId, isExamPackId } from '../data/examPacks';
import { ConceptItem, QuizChallengeMode, QuizMode, ReadyBookId, TabId } from '../types';

export type QuizScopeKind =
  | 'units'
  | 'weak'
  | 'starred'
  | 'pack'
  | 'books'
  | 'allWeak'
  | 'allStarred'
  | 'due'
  | 'bookDue';

export interface QuizLaunchConfig {
  token: number;
  scopeKind: QuizScopeKind;
  units?: number[];
  packId?: ExamPackId;
  selectedBooks?: ReadyBookId[];
  mode?: QuizMode;
  challenge?: QuizChallengeMode;
  count?: number;
  autostart?: boolean;
}

export interface ParsedDeepLink {
  bookId: ReadyBookId;
  tab: TabId;
  listUnitFilter?: number | 'all';
  flashcardUnitFilter?: number | 'all';
  flashcardScope?: string;
  focusConceptId?: string;
  quizConfig?: QuizLaunchConfig;
  bannerLabel?: string;
  /** F12 即時對戰房間直達代碼（?room=XXXXXX） */
  roomCode?: string;
}

export type ShareModalPayload =
  | {
      kind: 'quiz';
      bookId: ReadyBookId;
      scopeKind: QuizScopeKind;
      selectedUnits: number[];
      packId?: ExamPackId;
      selectedBooks?: ReadyBookId[];
      mode: QuizMode;
      challenge?: QuizChallengeMode;
      questionCount: number;
    }
  | {
      kind: 'unit';
      bookId: ReadyBookId;
      unitNumber: number;
    }
  | {
      kind: 'concept';
      concept: ConceptItem;
    };

export const QUIZ_MODE_LABELS: Record<QuizMode, string> = {
  mixed: '綜合死神試煉',
  mcq: '名義互測（選擇）',
  cloze: '關鍵條件填空',
  tf: '觀念抓錯是非'
};

export const QUIZ_CHALLENGE_LABELS: Record<QuizChallengeMode, string> = {
  normal: '標準模式',
  timed: '智慧限時（15–45 秒）',
  survival: '三命生存戰',
  reaper: '死神地獄（智慧限時＋三命）'
};

const VALID_MODES = new Set<QuizMode>(['mixed', 'mcq', 'cloze', 'tf']);
const VALID_CHALLENGES = new Set<QuizChallengeMode>(['normal', 'timed', 'survival', 'reaper']);
const VALID_TABS = new Set<TabId>(['units', 'list', 'quiz', 'flashcard']);

function getBaseUrl(): string {
  if (typeof window === 'undefined') {
    return 'https://mathiff.github.io/math-reaper/';
  }
  return `${window.location.origin}${window.location.pathname}`;
}

export function clearUrlSearchParams(): void {
  if (typeof window === 'undefined' || !window.location.search) return;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  } catch {
    // 忽略特殊沙盒環境下的 history API 例外
  }
}

export function formatUnitNumbersCompact(units: number[], totalUnits: number): string {
  if (units.length === 0) return '未選單元';
  if (units.length === totalUnits) return '全冊';

  const sorted = [...units].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i++) {
    const curr = sorted[i];
    if (curr === prev + 1) {
      prev = curr;
    } else {
      const s = `U${String(start).padStart(2, '0')}`;
      const e = `U${String(prev).padStart(2, '0')}`;
      ranges.push(start === prev ? s : `${s}–${e}`);
      start = curr;
      prev = curr;
    }
  }
  return ranges.join('、');
}

export function buildQuizShareUrl(params: {
  bookId: ReadyBookId;
  scopeKind: QuizScopeKind;
  selectedUnits: number[];
  packId?: ExamPackId;
  selectedBooks?: ReadyBookId[];
  mode: QuizMode;
  challenge?: QuizChallengeMode;
  questionCount: number;
  autostart: boolean;
}): string {
  const book = BOOKS_BY_ID[params.bookId];
  const allUnitNums = book.units.map((u) => u.unitNumber);
  const sp = new URLSearchParams();

  if (params.scopeKind === 'books' && params.selectedBooks && params.selectedBooks.length > 0) {
    const orderedBooks = READY_BOOKS.filter((b) => params.selectedBooks?.includes(b.id)).map(
      (b) => b.id
    );
    sp.set('books', orderedBooks.join(','));
    sp.set('tab', 'quiz');
  } else if (params.scopeKind === 'pack' && params.packId) {
    sp.set('pack', params.packId);
    sp.set('tab', 'quiz');
  } else if (params.scopeKind === 'allWeak') {
    sp.set('tab', 'quiz');
    sp.set('scope', 'allweak');
  } else if (params.scopeKind === 'allStarred') {
    sp.set('tab', 'quiz');
    sp.set('scope', 'allstarred');
  } else if (params.scopeKind === 'due') {
    sp.set('tab', 'quiz');
    sp.set('scope', 'due');
  } else {
    sp.set('book', params.bookId);
    sp.set('tab', 'quiz');
  }

  if (
    params.scopeKind === 'weak' ||
    params.scopeKind === 'starred' ||
    params.scopeKind === 'bookDue'
  ) {
    sp.set('scope', params.scopeKind.toLowerCase());
  } else if (params.scopeKind === 'units') {
    const validSorted = [...new Set(params.selectedUnits)]
      .filter((n) => allUnitNums.includes(n))
      .sort((a, b) => a - b);
    if (validSorted.length > 0 && validSorted.length < allUnitNums.length) {
      sp.set('units', validSorted.join(','));
    }
  }

  if (params.mode !== 'mixed') {
    sp.set('mode', params.mode);
  }

  if (params.challenge && params.challenge !== 'normal') {
    sp.set('challenge', params.challenge);
  }

  if (params.questionCount !== 10) {
    sp.set('count', params.questionCount >= 999 ? 'all' : String(params.questionCount));
  }

  if (params.autostart) {
    sp.set('autostart', '1');
  }

  return `${getBaseUrl()}?${sp.toString()}`;
}

export function buildUnitShareUrl(params: {
  bookId: ReadyBookId;
  unitNumber: number;
  tab: 'quiz' | 'list' | 'flashcard';
  autostart?: boolean;
}): string {
  if (params.tab === 'quiz') {
    return buildQuizShareUrl({
      bookId: params.bookId,
      scopeKind: 'units',
      selectedUnits: [params.unitNumber],
      mode: 'mixed',
      questionCount: 10,
      autostart: Boolean(params.autostart)
    });
  }
  const sp = new URLSearchParams();
  sp.set('book', params.bookId);
  sp.set('tab', params.tab);
  sp.set('unit', String(params.unitNumber));
  return `${getBaseUrl()}?${sp.toString()}`;
}

export function buildConceptShareUrl(conceptId: string): string {
  const sp = new URLSearchParams();
  sp.set('concept', conceptId);
  return `${getBaseUrl()}?${sp.toString()}`;
}

export function buildBattleRoomUrl(roomCode: string): string {
  const sp = new URLSearchParams();
  sp.set('room', roomCode.trim().toUpperCase());
  return `${getBaseUrl()}?${sp.toString()}`;
}

export function parseDeepLinkFromSearch(search: string): ParsedDeepLink | null {
  if (!search) return null;
  const sp = new URLSearchParams(search);

  // 0. F12 即時對戰房間直達（優先級最高，掃碼立即進入房間）
  const rawRoom = sp.get('room')?.trim().toUpperCase();
  if (rawRoom && /^[A-Z0-9]{4,8}$/.test(rawRoom)) {
    return {
      bookId: 'math2',
      tab: 'quiz',
      roomCode: rawRoom
    };
  }

  // 1. 單一觀念直達（優先級最高，自動辨識冊別與單元）
  const rawConcept = sp.get('concept')?.trim();
  if (rawConcept) {
    const found = allConcepts.find((c) => c.id.toLowerCase() === rawConcept.toLowerCase());
    if (found && found.bookId in BOOKS_BY_ID) {
      const bookId = found.bookId as ReadyBookId;
      return {
        bookId,
        tab: 'list',
        listUnitFilter: found.unitNumber,
        focusConceptId: found.id,
        bannerLabel: `已直達觀念：${found.book} U${String(found.unitNumber).padStart(2, '0')}（${found.id}）`
      };
    }
  }

  const rawBook = sp.get('book')?.trim();
  const rawBooks = sp.get('books')?.trim();
  const rawTab = sp.get('tab')?.trim();
  const rawUnits = sp.get('units')?.trim();
  const rawUnit = sp.get('unit')?.trim();
  const rawScope = sp.get('scope')?.trim();
  const rawMode = sp.get('mode')?.trim();
  const rawChallenge = sp.get('challenge')?.trim();
  const rawCount = sp.get('count')?.trim();
  const rawAuto = sp.get('autostart')?.trim();
  const rawPack = sp.get('pack')?.trim();

  const hasAnyParam = Boolean(
    rawBook ||
      rawBooks ||
      rawTab ||
      rawUnits ||
      rawUnit ||
      rawScope ||
      rawMode ||
      rawChallenge ||
      rawCount ||
      rawAuto ||
      rawPack
  );
  if (!hasAnyParam) return null;

  const parseMode = (): QuizMode =>
    rawMode && VALID_MODES.has(rawMode as QuizMode) ? (rawMode as QuizMode) : 'mixed';
  const parseChallenge = (): QuizChallengeMode =>
    rawChallenge && VALID_CHALLENGES.has(rawChallenge as QuizChallengeMode)
      ? (rawChallenge as QuizChallengeMode)
      : 'normal';
  const parseCount = (): number => {
    if (!rawCount) return 10;
    if (rawCount.toLowerCase() === 'all') return 999;
    const n = Number(rawCount);
    return Number.isInteger(n) && n > 0 ? Math.min(999, n) : 10;
  };
  const parseAuto = () => rawAuto === '1' || rawAuto?.toLowerCase() === 'true';

  // 2. 跨冊多選（?books=math1,math2,math3a,math3b...）
  if (rawBooks) {
    const parsedBookSet = new Set(
      rawBooks
        .split(',')
        .map((s) => s.trim())
        .filter((id): id is ReadyBookId => id in BOOKS_BY_ID)
    );
    const orderedBooks = READY_BOOKS.filter((b) => parsedBookSet.has(b.id)).map((b) => b.id);
    if (orderedBooks.length > 0) {
      return {
        bookId: orderedBooks[0],
        tab: 'quiz',
        quizConfig: {
          token: Date.now(),
          scopeKind: 'books',
          selectedBooks: orderedBooks,
          mode: parseMode(),
          challenge: parseChallenge(),
          count: parseCount(),
          autostart: parseAuto()
        }
      };
    }
  }

  // 2.5 跨冊大考範圍（學測數 A／數 B、分科選修）、跨冊總錯題本、全收藏與今日待斬
  const lowerScope = rawScope?.toLowerCase();
  const isAllWeak = lowerScope === 'allweak';
  const isAllStarred = lowerScope === 'allstarred';
  const isAllDue = lowerScope === 'due';
  if (isExamPackId(rawPack) || isAllWeak || isAllStarred || isAllDue) {
    const fallbackBook: ReadyBookId =
      rawBook && rawBook in BOOKS_BY_ID
        ? (rawBook as ReadyBookId)
        : isExamPackId(rawPack)
          ? EXAM_PACKS_BY_ID[rawPack].bookIds[0]
          : 'math2';
    const packTab = rawTab === 'flashcard' ? 'flashcard' : 'quiz';
    const packScope = isExamPackId(rawPack)
      ? `pack-${rawPack}`
      : isAllDue
        ? 'due'
        : 'allWeak';
    if (packTab === 'flashcard') {
      return { bookId: fallbackBook, tab: 'flashcard', flashcardScope: packScope };
    }
    return {
      bookId: fallbackBook,
      tab: 'quiz',
      quizConfig: {
        token: Date.now(),
        scopeKind: isExamPackId(rawPack)
          ? 'books'
          : isAllDue
            ? 'due'
            : isAllStarred
              ? 'allStarred'
              : 'allWeak',
        packId: isExamPackId(rawPack) ? rawPack : undefined,
        selectedBooks: isExamPackId(rawPack) ? [...EXAM_PACKS_BY_ID[rawPack].bookIds] : undefined,
        mode: parseMode(),
        challenge: parseChallenge(),
        count: parseCount(),
        autostart: parseAuto()
      }
    };
  }

  const bookId: ReadyBookId =
    rawBook && rawBook in BOOKS_BY_ID ? (rawBook as ReadyBookId) : 'math2';
  const book = BOOKS_BY_ID[bookId];
  const validUnitNums = new Set(book.units.map((u) => u.unitNumber));

  let tab: TabId = 'units';
  if (rawTab && VALID_TABS.has(rawTab as TabId)) {
    tab = rawTab as TabId;
  } else if (rawUnits || rawScope || rawMode || rawChallenge || rawCount || rawAuto) {
    tab = 'quiz';
  } else if (rawUnit) {
    tab = 'list';
  }

  if (tab === 'quiz') {
    const scopeKind: 'units' | 'weak' | 'starred' | 'bookDue' =
      lowerScope === 'weak'
        ? 'weak'
        : lowerScope === 'starred'
          ? 'starred'
          : lowerScope === 'bookdue'
            ? 'bookDue'
            : 'units';

    let units: number[] | undefined;
    const unitSource = rawUnits || rawUnit;
    if (scopeKind === 'units' && unitSource) {
      const parsedUnits = [
        ...new Set(
          unitSource
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && validUnitNums.has(n))
        )
      ].sort((a, b) => a - b);
      if (parsedUnits.length > 0) {
        units = parsedUnits;
      }
    }

    const mode: QuizMode =
      rawMode && VALID_MODES.has(rawMode as QuizMode) ? (rawMode as QuizMode) : 'mixed';

    let count = 10;
    if (rawCount) {
      if (rawCount.toLowerCase() === 'all') {
        count = 999;
      } else {
        const parsedCount = Number(rawCount);
        if (Number.isInteger(parsedCount) && parsedCount > 0) {
          count = Math.min(999, parsedCount);
        }
      }
    }

    const autostart = rawAuto === '1' || rawAuto?.toLowerCase() === 'true';

    return {
      bookId,
      tab: 'quiz',
      quizConfig: {
        token: Date.now(),
        scopeKind,
        units,
        mode,
        challenge: parseChallenge(),
        count,
        autostart
      }
    };
  }

  if (tab === 'list' || tab === 'flashcard') {
    const parsedUnit = rawUnit ? Number(rawUnit) : NaN;
    const unitFilter: number | 'all' =
      Number.isInteger(parsedUnit) && validUnitNums.has(parsedUnit) ? parsedUnit : 'all';

    return {
      bookId,
      tab,
      listUnitFilter: tab === 'list' ? unitFilter : 'all',
      flashcardUnitFilter: tab === 'flashcard' ? unitFilter : 'all'
    };
  }

  return {
    bookId,
    tab: 'units'
  };
}
