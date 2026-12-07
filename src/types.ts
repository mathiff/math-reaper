export type ConceptCategory = '定義' | '定理' | '公式' | '性質' | '專有名詞' | '方法';

export type MasteryLevel = 'new' | 'learning' | 'mastered';

export type MaskMode = 'none' | 'hide-statement' | 'hide-name';

export type QuizMode = 'mixed' | 'mcq' | 'cloze' | 'tf';

/** F04 死神測驗挑戰規則（標準／每題限時 15 秒／三命生存戰／死神雙重地獄） */
export type QuizChallengeMode = 'normal' | 'timed' | 'survival' | 'reaper';

export type TabId = 'units' | 'list' | 'quiz' | 'flashcard';

export type ReadyBookId =
  | 'math1'
  | 'math2'
  | 'math3a'
  | 'math3b'
  | 'math4a'
  | 'math4b'
  | 'math_jia_1'
  | 'math_jia_2'
  | 'math_yi_1'
  | 'math_yi_2';

export interface BookExamPreset {
  label: string;
  units: number[];
}

export interface ConceptQuizData {
  mcqPrompt: string;
  mcqCorrect: string;
  mcqDistractors: string[];
  clozeTemplate: string;
  clozeAnswer: string;
  clozeOptions: string[];
  tfStatement: string;
  tfAnswer: boolean;
  tfReason: string;
}

export interface ConceptItem {
  id: string;
  bookId: string;
  book: string;
  track: string[];
  unitNumber: number;
  unitTitle: string;
  section: string;
  curriculumCodes: string[];
  category: ConceptCategory;
  name: string;
  enName: string;
  symbol: string;
  statement: string;
  conditions: string;
  explanation: string;
  example: string;
  pitfall: string;
  importance: 1 | 2 | 3;
  quiz: ConceptQuizData;
}

export interface BookUnitMeta {
  unitNumber: number;
  title: string;
  codes: string[];
  ready: boolean;
}

export interface BookMeta {
  id: string;
  title: string;
  grade: string;
  track: string;
  status: 'ready' | 'partial' | 'planned';
  units: BookUnitMeta[];
}

export interface CurriculumItemMeta {
  title: string;
  description: string;
  performance: string[];
}

export interface CurriculumData {
  version: string;
  source: string;
  books: BookMeta[];
  curriculumItems: Record<string, CurriculumItemMeta>;
}

export interface ConceptUserRecord {
  starred: boolean;
  mastery: MasteryLevel;
  wrongCount: number;
  correctCount: number;
  note: string;
  lastReviewed?: string;
  /** F07 SRS 記憶盒子階數（0=待複習, 1=1天, 2=3天, 3=7天, 4=14天, 5=30天） */
  srsBox?: number;
  /** F07 下次複習到期日（本機 YYYY-MM-DD） */
  nextReviewDate?: string;
  /** F07 連續成功回憶次數 */
  srsReps?: number;
}

export interface StudyStore {
  records: Record<string, ConceptUserRecord>;
  theme: 'dark' | 'light';
  totalQuizAnswered: number;
  totalQuizCorrect: number;
  /** 歷史最高單場連斬（為 F11 排行榜預留並於本機同步記錄） */
  maxCombo?: number;
  /** F07 每日連續打卡天數 */
  streakDays?: number;
  /** F07 歷史最長連勝天數 */
  bestStreakDays?: number;
  /** F07 最後一次打卡學習日（本機 YYYY-MM-DD） */
  lastStudyDate?: string | null;
  /** F07 今日學習統計日期鍵（本機 YYYY-MM-DD） */
  dailyStudyDate?: string;
  /** F07 今日已複習／作答次數 */
  dailyReviewedCount?: number;
  /** 最後本機更新時間戳（供雲端合併參考） */
  updatedAt?: string;
}

/** 群體答對率統計題型粒度（F10：觀念 × 選擇／填空／是非） */
export type StatQuestionType = 'mcq' | 'cloze' | 'tf';

/** 單一觀念的累計答題統計 */
export interface ConceptStatCounters {
  totalA: number;
  totalC: number;
  mcqA: number;
  mcqC: number;
  clozeA: number;
  clozeC: number;
  tfA: number;
  tfC: number;
}

/** 冊別匿名彙總文件（global_stats/{bookId}） */
export interface BookGlobalStatsDoc {
  bookId: string;
  updatedAt: string;
  concepts: Record<string, ConceptStatCounters>;
}

/** 班級彙總文件（class_stats/{classId}） */
export interface ClassStatsDoc {
  classId: string;
  totalSubmissions: number;
  updatedAt: string;
  concepts: Record<string, ConceptStatCounters>;
}

/** 單次測驗作答結果（用於結算批次累加至雲端統計） */
export interface QuizAnswerBatchItem {
  conceptId: string;
  bookId: ReadyBookId;
  questionType: StatQuestionType;
  isCorrect: boolean;
}

/** 使用者學習與排行榜摘要統計（供 F10 儀表板、F11 排行榜、F07 連勝共用） */
export interface UserCloudStats {
  totalQuizAnswered: number;
  totalQuizCorrect: number;
  masteredCount: number;
  maxCombo: number;
  /** 本週答對題數（隨 ISO 週次 weekKey 自動重置，供 F11 週榜使用） */
  weeklyCorrect: number;
  weeklyAnswered: number;
  weekKey: string;
  /** 連續打卡天數與最後學習日（為 F07 SRS／每日連勝預留） */
  streakDays: number;
  lastStudyDate: string | null;
}

/** 遠期對戰與段位競技預留欄位（F12 即時對戰、F13 排位賽） */
export interface UserCompetitiveMeta {
  eloRating: number;
  rankTier: 'apprentice' | 'bronze' | 'silver' | 'gold' | 'reaper';
  seasonId: string;
  battleWins: number;
  battlePlayed: number;
  /** F13 排位賽目前連勝數（平手保留、敗場歸零） */
  rankedWinStreak?: number;
  /** F13 排位賽歷史最高連勝數 */
  bestRankedWinStreak?: number;
}

/** 遠期審核與安全管理預留欄位（F13 檢舉與審核） */
export interface UserModerationMeta {
  isBannedFromLeaderboard: boolean;
  nicknameLocked: boolean;
}

/** 雲端使用者主檔（users/{uid}） */
export interface UserCloudProfile {
  uid: string;
  email: string;
  displayName: string;
  /** F11 排行榜公開暱稱（不洩漏真實姓名） */
  nickname: string;
  /** F11 / F12 頭像表情 */
  avatarEmoji: string;
  /** F11 是否允許顯示於班級／全站排行榜 */
  showOnLeaderboard: boolean;
  /** F10 依名冊自動歸班資訊（未在名冊內則為 null） */
  classId: string | null;
  seatNo: string | null;
  academicYear: string | null;
  role: 'student' | 'teacher';
  stats: UserCloudStats;
  competitive: UserCompetitiveMeta;
  moderation: UserModerationMeta;
  progressUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** 公開排行榜摘要文件（leaderboard_profiles/{uid}，嚴格不含 Email／座號／筆記） */
export interface LeaderboardProfileDoc {
  uid: string;
  nickname: string;
  avatarEmoji: string;
  classId: string | null;
  showOnLeaderboard: boolean;
  weekKey: string;
  weeklyCorrect: number;
  weeklyAnswered: number;
  maxCombo: number;
  masteredCount: number;
  totalQuizAnswered: number;
  totalQuizCorrect: number;
  /** F11 精準勝率榜排序分（滿 20 題為 0–1000 代表 0.0%–100.0%，未滿 20 題為 -1） */
  qualifiedAccuracy?: number;
  streakDays: number;
  eloRating: number;
  rankTier: UserCompetitiveMeta['rankTier'];
  seasonId: string;
  battleWins: number;
  battlePlayed: number;
  isBannedFromLeaderboard: boolean;
  updatedAt: string;
}

/** F11 排行榜範圍（本班／全站 Top 20） */
export type LeaderboardScope = 'class' | 'global';

/** F11 排行榜指標（本週答對／最高連斬／總斬獲／精準勝率／F13 賽季段位） */
export type LeaderboardMetric = 'weekly' | 'combo' | 'mastered' | 'accuracy' | 'elo';

export interface LeaderboardQueryResult {
  entries: LeaderboardProfileDoc[];
  weekKey: string;
  fetchedAt: number;
  fromCache: boolean;
}

/** 班級名冊單筆（roster/{normalizedEmail}，嚴禁存放真實姓名） */
export interface RosterEntry {
  email: string;
  classId: string;
  seatNo: string;
  academicYear?: string;
  updatedAt: string;
  updatedBy?: string;
}

/** 班級名冊彙總索引（roster_meta/classes） */
export interface RosterClassMeta {
  classId: string;
  count: number;
  updatedAt: string;
}

export type CloudSyncState =
  | 'disabled'
  | 'signed-out'
  | 'syncing'
  | 'synced'
  | 'error';

/** F12 即時對戰防外流權限策略（教師後台一鍵切換，存於 Firestore app_config/battle） */
export type BattleAccessPolicy = 'open' | 'host_roster_only' | 'roster_only';

export interface BattleAppConfig {
  accessPolicy: BattleAccessPolicy;
  updatedAt: string;
  updatedBy?: string;
}

/** F12 對戰模式：1v1 單挑／多人混戰（Kahoot 風）／紅藍分隊賽 */
export type BattleMode = '1v1' | 'ffa' | 'team';

export type BattleTeam = 'red' | 'blue';

export type BattlePhase = 'lobby' | 'playing' | 'reveal' | 'finished';

export type BattleScopeKind = 'book' | 'pack' | 'all';

/** 存入 RTDB 的精簡題目規格（絕不傳題目本文，省 95% 流量） */
export interface BattleQuestionSpec {
  /** 觀念編號 CON-... */
  c: string;
  /** 題型 */
  k: 'mcq' | 'reverse-mcq' | 'cloze' | 'tf';
  /** 確定性選項洗牌種子 */
  s: number;
}

export interface BattleRoomMeta {
  code: string;
  hostUid: string;
  hostName: string;
  /** 房主是否處於「老師主持投影模式」（不下場作答、控場投影） */
  hostSpectator: boolean;
  mode: BattleMode;
  maxPlayers: number;
  scopeKind: BattleScopeKind;
  bookId: ReadyBookId;
  units: number[];
  packId?: string;
  scopeLabel: string;
  quizMode: QuizMode;
  questionCount: number;
  timeLimitSec: number;
  /** 揭曉後是否自動倒數進下一題（false 表示由房主手動按下一題，方便課堂講解） */
  autoAdvance: boolean;
  /** 開房時之權限快照（供未歸班玩家入房檢查） */
  accessPolicy: BattleAccessPolicy;
  /** F13 是否為計入 Elo 段位積分之排位賽 */
  isRanked?: boolean;
  createdAt: number;
  roundNo: number;
}

export interface BattleRoomState {
  phase: BattlePhase;
  qIndex: number;
  /** 當前題目開始的伺服器校準時間戳 (ms) */
  qStartAt: number;
  /** 進入 reveal 階段的伺服器時間戳 (ms) */
  revealAt?: number;
  updatedAt: number;
}

export interface BattlePlayer {
  uid: string;
  nickname: string;
  avatarEmoji: string;
  classId: string | null;
  /** F13 玩家賽前 Elo 積分與段位快照（供排位賽配對與結算計算積分變動） */
  eloRating?: number;
  rankTier?: UserCompetitiveMeta['rankTier'];
  team: BattleTeam;
  ready: boolean;
  online: boolean;
  isSpectator: boolean;
  score: number;
  combo: number;
  maxCombo: number;
  correctCount: number;
  answeredCount: number;
  joinedAt: number;
}

export interface BattleAnswerRecord {
  /** 所選選項索引（-1 表示超時未答） */
  o: number;
  ok: boolean;
  /** 作答耗時 (ms) */
  ms: number;
  /** 本題獲得分數 */
  pts: number;
  at: number;
}

export interface BattleReaction {
  id: number;
  uid: string;
  nickname: string;
  avatarEmoji: string;
  kind: 'emoji' | 'phrase';
  text: string;
  at: number;
}

export interface BattleRoomSnapshot {
  meta: BattleRoomMeta;
  state: BattleRoomState;
  questions: BattleQuestionSpec[];
  players: Record<string, BattlePlayer>;
  answers: Record<string, Record<string, BattleAnswerRecord>>;
  reactions: Record<string, BattleReaction>;
}


/* ==========================================================================
   F09：歷屆學測真題（純淨 JSON＋TikZ SVG，按需動態載入）
   ========================================================================== */

export type GsatSubject = '數A' | '數B' | '數學';

export interface GsatOptStat {
  k: string;
  T: number | null;
  H: number | null;
  L: number | null;
  ok: boolean;
}

export interface GsatGroup {
  id: string;
  stem: string;
  after?: string;
  fig?: string;
  figw?: number;
}

export interface GsatQuestion {
  id: string;
  subj: GsatSubject;
  year: number;
  /** 是否為補考卷（如 91／92 學年度補考） */
  makeup?: boolean;
  q: string;
  type: string;
  pts: number | null;
  ans: string;
  rows?: string[];
  codes: string[];
  perf?: string[];
  cat: string;
  kw?: string;
  group?: string;
  /** 大考中心官方全體答對率 (%) */
  P?: number;
  /** 高分組答對率 (%) */
  Ph?: number;
  /** 低分組答對率 (%) */
  Pl?: number;
  /** 鑑別度 (%) */
  D?: number;
  /** 各選項官方選答率分布 */
  optStats?: GsatOptStat[];
  stem: string;
  after?: string;
  opts?: string[];
  cols?: number;
  fig?: string;
  figw?: number;
}

export interface GsatBankData {
  version: string;
  generatedAt: string;
  sourceNote: string;
  totalQuestions: number;
  years: number[];
  groups: Record<string, GsatGroup>;
  items: GsatQuestion[];
}

export interface GsatUserRecord {
  status: 'correct' | 'wrong' | 'viewed';
  attempts: number;
  wrongCount: number;
  lastAnsweredAt: string;
}

export interface GsatPracticePreset {
  subj?: 'all' | GsatSubject;
  year?: number | 'all';
  codes?: string[];
  codeLabel?: string;
  focusQuestionId?: string;
}


/* ==========================================================================
   F13：排位賽（Elo 段位配對）＋檢舉與安全審核機制
   ========================================================================== */

export type RankTierId = UserCompetitiveMeta['rankTier'];

export type ModerationReportReason = 'inappropriate_nickname' | 'suspected_cheating' | 'other';

export type ModerationReportStatus = 'pending' | 'resolved' | 'dismissed';

export type ModerationSourceContext = 'leaderboard' | 'battle' | 'teacher_direct';

/** 寫入 Firestore moderation_reports/{reportId} 的檢舉案件 */
export interface ModerationReportDoc {
  id: string;
  targetUid: string;
  targetNickname: string;
  targetClassId: string | null;
  reporterUid: string;
  reporterNickname: string;
  reason: ModerationReportReason;
  note: string;
  source: ModerationSourceContext;
  status: ModerationReportStatus;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  actionTaken?: string;
}

/** RTDB matchmaking/{scopeKey}/{uid} 同段位隨機配對佇列條目 */
export interface RankedMatchQueueEntry {
  uid: string;
  nickname: string;
  avatarEmoji: string;
  classId: string | null;
  eloRating: number;
  rankTier: RankTierId;
  scopeKey: string;
  createdAt: number;
  matchedRoomCode?: string;
}
