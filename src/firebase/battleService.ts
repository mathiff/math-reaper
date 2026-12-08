import {
  get,
  onDisconnect,
  onValue,
  ref,
  remove,
  set,
  update
} from 'firebase/database';
import {
  BattleAccessPolicy,
  BattleAnswerRecord,
  BattleMode,
  BattlePlayer,
  BattleQuestionSpec,
  BattleReaction,
  BattleRoomMeta,
  BattleRoomSnapshot,
  BattleRoomState,
  BattleScopeKind,
  BattleTeam,
  QuizMode,
  RankedMatchQueueEntry,
  ReadyBookId,
  UserCloudProfile
} from '../types';
import {
  connectBattleRtdb,
  disconnectBattleRtdb,
  isRealtimeBattleConfigured
} from './config';
import { fetchBattleAppConfig } from './cloudService';
import { computeBattleScore, generateBattleQuestionSpecs } from '../utils/battleQuestionBuilder';
import { eloToRankTier, INITIAL_ELO } from '../utils/rankedElo';

const SESSION_ROOM_STORAGE_KEY = 'math_reaper_active_battle_room_v1';
/** 排除易混淆字元（0/O/1/I/L），讓教室最後一排看投影房號也不會打錯 */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

let serverTimeOffsetMs = 0;
let offsetUnsub: (() => void) | null = null;

/** 開啟對戰連線並同步伺服器時鐘偏移（按需連線，離開對戰即斷線省 Spark 100 連線額度） */
export function activateBattleConnection(): boolean {
  if (!isRealtimeBattleConfigured) return false;
  const rtdb = connectBattleRtdb();
  if (!rtdb) return false;

  if (!offsetUnsub) {
    const offsetRef = ref(rtdb, '.info/serverTimeOffset');
    offsetUnsub = onValue(offsetRef, (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && Number.isFinite(val)) {
        serverTimeOffsetMs = val;
      }
    });
  }
  return true;
}

/** 關閉對戰連線，釋放 Spark 免費版同時連線名額 */
export function deactivateBattleConnection(): void {
  if (offsetUnsub) {
    offsetUnsub();
    offsetUnsub = null;
  }
  disconnectBattleRtdb();
}

export function getBattleServerNow(): number {
  return Date.now() + serverTimeOffsetMs;
}

export function saveActiveRoomCode(code: string | null): void {
  try {
    if (code) {
      window.sessionStorage.setItem(SESSION_ROOM_STORAGE_KEY, code);
    } else {
      window.sessionStorage.removeItem(SESSION_ROOM_STORAGE_KEY);
    }
  } catch {
    // 忽略隱私模式例外
  }
}

export function loadSavedRoomCode(): string | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_ROOM_STORAGE_KEY);
    return raw && /^[A-Z0-9]{4,8}$/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function generateRoomCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

export function evaluateBattleAccess(params: {
  action: 'create' | 'join';
  policy: BattleAccessPolicy;
  isTeacher: boolean;
  classId: string | null;
}): { allowed: boolean; reason?: string } {
  if (params.isTeacher) return { allowed: true };
  if (params.policy === 'open') return { allowed: true };

  if (params.policy === 'host_roster_only') {
    if (params.action === 'join') return { allowed: true };
    if (params.classId) return { allowed: true };
    return {
      allowed: false,
      reason:
        '目前老師開啟「房主限名冊內」模式：須以班級名冊內帳號才能建立房間；若同學已開好房，你仍可直接輸入 6 碼房號或掃碼加入！'
    };
  }

  // roster_only
  if (params.classId) return { allowed: true };
  return {
    allowed: false,
    reason:
      '目前老師開啟「僅限名冊內對戰」防外流模式，請改用學校名冊內的 Google 帳號登入後再參加即時對戰。'
  };
}

function makePlayerRecord(
  profile: UserCloudProfile,
  team: BattleTeam,
  isSpectator: boolean,
  ready: boolean
): BattlePlayer {
  const elo = profile.competitive?.eloRating ?? INITIAL_ELO;
  return {
    uid: profile.uid,
    nickname: (profile.nickname || '速練見習生').slice(0, 16),
    avatarEmoji: profile.avatarEmoji || '⚡',
    classId: profile.classId ?? null,
    eloRating: elo,
    rankTier: profile.competitive?.rankTier ?? eloToRankTier(elo),
    team,
    ready,
    online: true,
    isSpectator,
    score: 0,
    combo: 0,
    maxCombo: 0,
    correctCount: 0,
    answeredCount: 0,
    joinedAt: getBattleServerNow()
  };
}

function pickBalancedTeam(players: Record<string, BattlePlayer>): BattleTeam {
  let red = 0;
  let blue = 0;
  for (const p of Object.values(players)) {
    if (p.isSpectator || !p.online) continue;
    if (p.team === 'red') red += 1;
    else blue += 1;
  }
  return red <= blue ? 'red' : 'blue';
}

export interface CreateBattleRoomParams {
  profile: UserCloudProfile;
  isTeacher: boolean;
  mode: BattleMode;
  hostSpectator: boolean;
  scopeKind: BattleScopeKind;
  bookId: ReadyBookId;
  units: number[];
  packId?: string;
  quizMode: QuizMode;
  questionCount: number;
  timeLimitSec: number;
  autoAdvance: boolean;
  isRanked?: boolean;
}

/** 建立新的即時對戰房間並回傳 6 碼房間代碼 */
export async function createBattleRoom(params: CreateBattleRoomParams): Promise<string> {
  if (!activateBattleConnection()) {
    throw new Error('即時對戰（Realtime Database）尚未設定完成。');
  }
  const rtdb = connectBattleRtdb();
  if (!rtdb) {
    throw new Error('無法連線至即時對戰伺服器。');
  }

  const appConfig = await fetchBattleAppConfig(true);
  const access = evaluateBattleAccess({
    action: 'create',
    policy: appConfig.accessPolicy,
    isTeacher: params.isTeacher,
    classId: params.profile.classId
  });
  if (!access.allowed) {
    throw new Error(access.reason ?? '目前權限無法建立對戰房。');
  }

  // 挑選一個尚不存在（或已超過 6 小時過期）的 6 碼房號
  let roomCode = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = generateRoomCode(6);
    const snap = await get(ref(rtdb, `rooms/${candidate}/meta/createdAt`));
    const createdAt = snap.exists() ? Number(snap.val() ?? 0) : 0;
    const expired = createdAt > 0 && Date.now() - createdAt > 6 * 60 * 60 * 1000;
    if (!snap.exists() || expired) {
      roomCode = candidate;
      break;
    }
  }
  if (!roomCode) {
    throw new Error('產生房間代碼忙碌，請再試一次。');
  }

  const { specs, scopeLabel } = generateBattleQuestionSpecs({
    scopeKind: params.scopeKind,
    bookId: params.bookId,
    units: params.units,
    packId: params.packId,
    quizMode: params.quizMode,
    questionCount: params.questionCount
  });

  const now = getBattleServerNow();
  const maxPlayers = params.mode === '1v1' ? 2 : 40;
  const meta: BattleRoomMeta = {
    code: roomCode,
    hostUid: params.profile.uid,
    hostName: (params.profile.nickname || '房主').slice(0, 16),
    hostSpectator: params.hostSpectator,
    mode: params.mode,
    maxPlayers,
    scopeKind: params.scopeKind,
    bookId: params.bookId,
    units: params.units,
    ...(params.packId ? { packId: params.packId } : {}),
    scopeLabel,
    quizMode: params.quizMode,
    questionCount: specs.length,
    timeLimitSec: params.timeLimitSec,
    autoAdvance: params.autoAdvance,
    accessPolicy: appConfig.accessPolicy,
    ...(params.isRanked ? { isRanked: true } : {}),
    createdAt: now,
    roundNo: 1
  };

  const state: BattleRoomState = {
    phase: 'lobby',
    qIndex: 0,
    qStartAt: 0,
    updatedAt: now
  };

  const hostPlayer = makePlayerRecord(params.profile, 'red', params.hostSpectator, true);

  const roomPayload = {
    meta,
    state,
    questions: specs,
    players: {
      [params.profile.uid]: hostPlayer
    }
  };

  await set(ref(rtdb, `rooms/${roomCode}`), roomPayload);

  // 註冊斷線自動標記離線
  const playerOnlineRef = ref(rtdb, `rooms/${roomCode}/players/${params.profile.uid}/online`);
  onDisconnect(playerOnlineRef).set(false).catch(() => {});

  saveActiveRoomCode(roomCode);
  return roomCode;
}

/** 透過 6 碼房號加入對戰房間（支援已入房玩家斷線重連） */
export async function joinBattleRoom(params: {
  roomCode: string;
  profile: UserCloudProfile;
  isTeacher: boolean;
}): Promise<string> {
  const cleanCode = params.roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanCode.length < 4 || cleanCode.length > 8) {
    throw new Error('請輸入正確的 6 碼房間代碼。');
  }

  if (!activateBattleConnection()) {
    throw new Error('即時對戰（Realtime Database）尚未設定完成。');
  }
  const rtdb = connectBattleRtdb();
  if (!rtdb) {
    throw new Error('無法連線至即時對戰伺服器。');
  }

  const appConfig = await fetchBattleAppConfig(false);
  const access = evaluateBattleAccess({
    action: 'join',
    policy: appConfig.accessPolicy,
    isTeacher: params.isTeacher,
    classId: params.profile.classId
  });
  if (!access.allowed) {
    throw new Error(access.reason ?? '目前權限無法加入對戰房。');
  }

  const roomSnap = await get(ref(rtdb, `rooms/${cleanCode}`));
  if (!roomSnap.exists()) {
    throw new Error(`找不到房間「${cleanCode}」，請確認房號是否輸入正確或房間已關閉。`);
  }

  const raw = roomSnap.val() as Partial<BattleRoomSnapshot>;
  if (!raw.meta || !raw.state) {
    throw new Error('房間資料異常或已結束。');
  }

  const existingPlayers = raw.players ?? {};
  const existingMe = existingPlayers[params.profile.uid];

  // 原本就在房內 -> 斷線重連直接恢復上線，保留原本分數與隊伍
  if (existingMe) {
    await update(ref(rtdb, `rooms/${cleanCode}/players/${params.profile.uid}`), {
      online: true,
      nickname: (params.profile.nickname || existingMe.nickname).slice(0, 16),
      avatarEmoji: params.profile.avatarEmoji || existingMe.avatarEmoji
    });
    onDisconnect(ref(rtdb, `rooms/${cleanCode}/players/${params.profile.uid}/online`))
      .set(false)
      .catch(() => {});
    saveActiveRoomCode(cleanCode);
    return cleanCode;
  }

  // 新玩家入房檢查：是否仍在等待大廳與人數上限
  if (raw.state.phase !== 'lobby') {
    throw new Error('這間房已經開戰了！請等這一局結束或開一間新房。');
  }

  const activeContestants = Object.values(existingPlayers).filter(
    (p) => !p.isSpectator && p.online
  );
  if (activeContestants.length >= raw.meta.maxPlayers) {
    throw new Error(
      raw.meta.mode === '1v1'
        ? '這間 1v1 房間已滿員（2/2 人）。'
        : `這間房間已達人數上限（${raw.meta.maxPlayers} 人）。`
    );
  }

  const assignedTeam: BattleTeam =
    raw.meta.mode === 'team' ? pickBalancedTeam(existingPlayers) : 'blue';
  const newPlayer = makePlayerRecord(params.profile, assignedTeam, false, false);

  await set(ref(rtdb, `rooms/${cleanCode}/players/${params.profile.uid}`), newPlayer);
  onDisconnect(ref(rtdb, `rooms/${cleanCode}/players/${params.profile.uid}/online`))
    .set(false)
    .catch(() => {});

  saveActiveRoomCode(cleanCode);
  return cleanCode;
}

/** 訂閱單一對戰房間即時狀態 */
export function subscribeBattleRoom(
  roomCode: string,
  onSnapshot: (snapshot: BattleRoomSnapshot) => void,
  onRoomClosed: () => void
): () => void {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return () => {};

  const roomRef = ref(rtdb, `rooms/${roomCode}`);
  const unsub = onValue(roomRef, (snap) => {
    if (!snap.exists()) {
      onRoomClosed();
      return;
    }
    const raw = snap.val() as Partial<BattleRoomSnapshot>;
    if (!raw.meta || !raw.state) {
      onRoomClosed();
      return;
    }
    const questionsArray: BattleQuestionSpec[] = Array.isArray(raw.questions)
      ? raw.questions
      : raw.questions
        ? Object.values(raw.questions as Record<string, BattleQuestionSpec>)
        : [];
    onSnapshot({
      meta: raw.meta,
      state: raw.state,
      questions: questionsArray,
      players: raw.players ?? {},
      answers: raw.answers ?? {},
      reactions: raw.reactions ?? {}
    });
  });

  return () => {
    unsub();
  };
}

/** 離開房間（大廳移除節點，開戰中標記離線；若全員離開則順手清理房間） */
export async function leaveBattleRoom(
  roomCode: string,
  uid: string,
  snapshot: BattleRoomSnapshot | null
): Promise<void> {
  saveActiveRoomCode(null);
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;

  const playerOnlineRef = ref(rtdb, `rooms/${roomCode}/players/${uid}/online`);
  await onDisconnect(playerOnlineRef).cancel().catch(() => {});

  const players = snapshot?.players ?? {};
  const otherOnline = Object.values(players).filter((p) => p.uid !== uid && p.online);

  if (otherOnline.length === 0 && snapshot?.meta.hostUid === uid) {
    // 房主為最後一人離開 -> 直接移除房間節點，節省 RTDB 儲存空間
    await remove(ref(rtdb, `rooms/${roomCode}`)).catch(() => {});
    return;
  }

  if (!snapshot || snapshot.state.phase === 'lobby') {
    await remove(ref(rtdb, `rooms/${roomCode}/players/${uid}`)).catch(() => {});
  } else {
    await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), { online: false }).catch(() => {});
  }
}

export async function setBattlePlayerReady(
  roomCode: string,
  uid: string,
  ready: boolean
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), { ready });
}

export async function switchBattlePlayerTeam(
  roomCode: string,
  uid: string,
  team: BattleTeam
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), { team });
}

export async function toggleBattleHostSpectator(
  roomCode: string,
  hostUid: string,
  hostSpectator: boolean
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await update(ref(rtdb, `rooms/${roomCode}`), {
    'meta/hostSpectator': hostSpectator,
    [`players/${hostUid}/isSpectator`]: hostSpectator,
    [`players/${hostUid}/ready`]: true
  });
}

export async function updateBattleAutoAdvance(
  roomCode: string,
  autoAdvance: boolean
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await update(ref(rtdb, `rooms/${roomCode}/meta`), { autoAdvance });
}

export async function rebalanceBattleTeams(
  roomCode: string,
  players: Record<string, BattlePlayer>
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  const active = Object.values(players).filter((p) => !p.isSpectator && p.online);
  // 隨機洗牌再交錯分紅藍
  const shuffled = [...active].sort(() => Math.random() - 0.5);
  const patch: Record<string, BattleTeam> = {};
  shuffled.forEach((p, idx) => {
    patch[`players/${p.uid}/team`] = idx % 2 === 0 ? 'red' : 'blue';
  });
  if (Object.keys(patch).length > 0) {
    await update(ref(rtdb, `rooms/${roomCode}`), patch);
  }
}

export async function kickBattlePlayer(roomCode: string, targetUid: string): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await remove(ref(rtdb, `rooms/${roomCode}/players/${targetUid}`));
}

/** 房主按下「開始對戰」或「再戰一局（新題開打）」 */
export async function startBattleMatch(
  roomCode: string,
  meta: BattleRoomMeta,
  players: Record<string, BattlePlayer>,
  isRematch = false
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;

  const { specs, scopeLabel } = generateBattleQuestionSpecs({
    scopeKind: meta.scopeKind,
    bookId: meta.bookId,
    units: meta.units,
    packId: meta.packId,
    quizMode: meta.quizMode,
    questionCount: meta.questionCount
  });

  const now = getBattleServerNow();
  const patch: Record<string, unknown> = {
    'meta/scopeLabel': scopeLabel,
    'meta/questionCount': specs.length,
    'meta/roundNo': isRematch ? (meta.roundNo ?? 1) + 1 : meta.roundNo ?? 1,
    questions: specs,
    answers: null,
    state: {
      phase: 'playing',
      qIndex: 0,
      qStartAt: now,
      updatedAt: now
    }
  };

  // 重置所有在房內玩家分數與連斬
  for (const p of Object.values(players)) {
    patch[`players/${p.uid}/score`] = 0;
    patch[`players/${p.uid}/combo`] = 0;
    patch[`players/${p.uid}/maxCombo`] = 0;
    patch[`players/${p.uid}/correctCount`] = 0;
    patch[`players/${p.uid}/answeredCount`] = 0;
  }

  await update(ref(rtdb, `rooms/${roomCode}`), patch);
}

/** 戰局結束後由房主帶全體回到大廳重新調整隊伍或再戰（同步遞增 roundNo 避免下局去重誤跳過結算） */
export async function returnBattleToLobby(
  roomCode: string,
  players: Record<string, BattlePlayer>,
  currentRoundNo = 1
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;

  const now = getBattleServerNow();
  const patch: Record<string, unknown> = {
    'meta/roundNo': Math.max(1, currentRoundNo) + 1,
    answers: null,
    state: {
      phase: 'lobby',
      qIndex: 0,
      qStartAt: 0,
      updatedAt: now
    }
  };

  for (const p of Object.values(players)) {
    patch[`players/${p.uid}/score`] = 0;
    patch[`players/${p.uid}/combo`] = 0;
    patch[`players/${p.uid}/maxCombo`] = 0;
    patch[`players/${p.uid}/correctCount`] = 0;
    patch[`players/${p.uid}/answeredCount`] = 0;
    patch[`players/${p.uid}/ready`] = p.isSpectator;
  }

  await update(ref(rtdb, `rooms/${roomCode}`), patch);
}

/** 排位賽結算後更新自己在房內的 Elo 快照，讓同房再戰時對手能讀到最新積分 */
export async function updateBattlePlayerElo(
  roomCode: string,
  uid: string,
  eloRating: number,
  rankTier: BattlePlayer['rankTier']
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  try {
    await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), {
      eloRating,
      rankTier
    });
  } catch {
    // 若玩家已離房或房主已關房則忽略
  }
}

/** 玩家送出單題作答並即時更新個人積分與連斬 */
export async function submitBattleAnswer(params: {
  roomCode: string;
  qIndex: number;
  player: BattlePlayer;
  optionIndex: number;
  isCorrect: boolean;
  elapsedMs: number;
  timeLimitSec: number;
}): Promise<{ pts: number; nextCombo: number }> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return { pts: 0, nextCombo: 0 };

  const nextCombo = params.isCorrect ? (params.player.combo ?? 0) + 1 : 0;
  const nextMaxCombo = Math.max(params.player.maxCombo ?? 0, nextCombo);
  const pts = computeBattleScore({
    isCorrect: params.isCorrect,
    elapsedMs: params.elapsedMs,
    timeLimitSec: params.timeLimitSec,
    nextCombo
  });

  const now = getBattleServerNow();
  const record: BattleAnswerRecord = {
    o: params.optionIndex,
    ok: params.isCorrect,
    ms: Math.max(0, Math.round(params.elapsedMs)),
    pts,
    at: now
  };

  // 先寫入單題作答（規則保證不可覆寫防作弊），再更新玩家總分摘要
  await set(
    ref(rtdb, `rooms/${params.roomCode}/answers/${params.qIndex}/${params.player.uid}`),
    record
  );

  await update(ref(rtdb, `rooms/${params.roomCode}/players/${params.player.uid}`), {
    score: (params.player.score ?? 0) + pts,
    combo: nextCombo,
    maxCombo: nextMaxCombo,
    correctCount: (params.player.correctCount ?? 0) + (params.isCorrect ? 1 : 0),
    answeredCount: (params.player.answeredCount ?? 0) + 1
  });

  return { pts, nextCombo };
}

/** 房主切換進入本題揭曉階段 */
export async function revealBattleQuestion(roomCode: string, qIndex: number): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  const now = getBattleServerNow();
  await update(ref(rtdb, `rooms/${roomCode}/state`), {
    phase: 'reveal',
    qIndex,
    revealAt: now,
    updatedAt: now
  });
}

/** 房主推進至下一題或結算戰局 */
export async function advanceBattleQuestion(
  roomCode: string,
  nextIndex: number,
  totalQuestions: number
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  const now = getBattleServerNow();
  if (nextIndex >= totalQuestions) {
    await update(ref(rtdb, `rooms/${roomCode}/state`), {
      phase: 'finished',
      updatedAt: now
    });
    return;
  }
  await update(ref(rtdb, `rooms/${roomCode}/state`), {
    phase: 'playing',
    qIndex: nextIndex,
    qStartAt: now,
    revealAt: null,
    updatedAt: now
  });
}

/** 原房主斷線時由在線玩家接手主持，避免戰局卡死 */
export async function claimBattleHost(
  roomCode: string,
  newHostUid: string,
  newHostName: string
): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  await update(ref(rtdb, `rooms/${roomCode}/meta`), {
    hostUid: newHostUid,
    hostName: newHostName.slice(0, 16)
  });
}

/** 發送預設互動表情或無害快捷短語（覆寫個人單一節點，極省流量） */
export async function sendBattleReaction(params: {
  roomCode: string;
  player: BattlePlayer;
  kind: 'emoji' | 'phrase';
  text: string;
}): Promise<void> {
  const rtdb = connectBattleRtdb();
  if (!rtdb) return;
  const now = getBattleServerNow();
  const payload: BattleReaction = {
    id: now,
    uid: params.player.uid,
    nickname: params.player.nickname,
    avatarEmoji: params.player.avatarEmoji,
    kind: params.kind,
    text: params.text.slice(0, 16),
    at: now
  };
  await set(ref(rtdb, `rooms/${params.roomCode}/reactions/${params.player.uid}`), payload);
}


/* ==========================================================================
   F13：同段位隨機配對佇列（RTDB matchmaking/{scopeKey}/{uid}）
   ========================================================================== */

const MATCH_QUEUE_STALE_MS = 2 * 60 * 1000;
const MATCH_WIDE_AFTER_MS = 8000;
const MATCH_STRICT_ELO_GAP = 200;

export interface StartRankedMatchmakingParams {
  profile: UserCloudProfile;
  isTeacher: boolean;
  scopeKey: string;
  scopeKind: BattleScopeKind;
  bookId: ReadyBookId;
  units: number[];
  packId?: string;
  onMatched: (roomCode: string, isCreator: boolean) => void;
  onQueueCountChange?: (waitingCount: number, widened: boolean) => void;
  onError: (message: string) => void;
}

/**
 * 加入同段位隨機配對佇列，回傳取消配對之清理函式
 */
export async function startRankedMatchmaking(
  params: StartRankedMatchmakingParams
): Promise<() => Promise<void>> {
  if (!activateBattleConnection()) {
    throw new Error('即時對戰（Realtime Database）尚未設定完成。');
  }
  const rtdb = connectBattleRtdb();
  if (!rtdb) {
    throw new Error('無法連線至即時對戰伺服器。');
  }

  const appConfig = await fetchBattleAppConfig(true);
  const access = evaluateBattleAccess({
    action: 'create',
    policy: appConfig.accessPolicy,
    isTeacher: params.isTeacher,
    classId: params.profile.classId
  });
  if (!access.allowed) {
    throw new Error(access.reason ?? '目前權限無法進行排位配對。');
  }

  const myUid = params.profile.uid;
  const myElo = params.profile.competitive?.eloRating ?? INITIAL_ELO;
  const myTier = params.profile.competitive?.rankTier ?? eloToRankTier(myElo);
  const startedAt = Date.now();

  const queueRootRef = ref(rtdb, `matchmaking/${params.scopeKey}`);
  const myEntryRef = ref(rtdb, `matchmaking/${params.scopeKey}/${myUid}`);

  const myEntry: RankedMatchQueueEntry = {
    uid: myUid,
    nickname: (params.profile.nickname || '速練見習生').slice(0, 16),
    avatarEmoji: params.profile.avatarEmoji || '⚡',
    classId: params.profile.classId ?? null,
    eloRating: myElo,
    rankTier: myTier,
    scopeKey: params.scopeKey,
    createdAt: getBattleServerNow()
  };

  try {
    await set(myEntryRef, myEntry);
    await onDisconnect(myEntryRef).remove();
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/permission/i.test(msg)) {
      throw new Error(
        '隨機配對佇列尚未於 Firebase Realtime Database Rules 開放 matchmaking 節點；請先使用下方「建立 1v1 排位挑戰房（6 碼房號）」對戰，或請老師更新 database.rules.json！'
      );
    }
    throw err;
  }

  let closed = false;
  let matchingBusy = false;
  let unsub: (() => void) | null = null;
  let widenTimer: number | null = null;

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    if (widenTimer !== null) {
      window.clearTimeout(widenTimer);
      widenTimer = null;
    }
    if (unsub) {
      unsub();
      unsub = null;
    }
    try {
      await remove(myEntryRef);
    } catch {
      // 忽略清理例外
    }
  };

  const tryMatchFromMap = async (rawMap: Record<string, RankedMatchQueueEntry> | null) => {
    if (closed || matchingBusy || !rawMap) return;

    const mine = rawMap[myUid];
    if (mine?.matchedRoomCode) {
      const code = mine.matchedRoomCode;
      await cleanup();
      params.onMatched(code, false);
      return;
    }

    const now = getBattleServerNow();
    const widened = Date.now() - startedAt >= MATCH_WIDE_AFTER_MS;
    const activeOthers = Object.values(rawMap).filter(
      (entry) =>
        entry &&
        entry.uid !== myUid &&
        !entry.matchedRoomCode &&
        now - (entry.createdAt ?? 0) < MATCH_QUEUE_STALE_MS
    );

    params.onQueueCountChange?.(activeOthers.length + 1, widened);

    // 篩選段位相近對手（等待超過 8 秒自動放寬為全段位）
    const eligible = activeOthers
      .filter((e) => widened || Math.abs((e.eloRating ?? INITIAL_ELO) - myElo) <= MATCH_STRICT_ELO_GAP)
      .sort(
        (a, b) =>
          Math.abs((a.eloRating ?? INITIAL_ELO) - myElo) -
          Math.abs((b.eloRating ?? INITIAL_ELO) - myElo)
      );

    if (eligible.length === 0) return;

    const target = eligible[0];
    // 由 UID 字典序較小者負責建房，避免雙方同時各建一間房
    if (myUid > target.uid) return;

    matchingBusy = true;
    try {
      const roomCode = await createBattleRoom({
        profile: params.profile,
        isTeacher: params.isTeacher,
        mode: '1v1',
        hostSpectator: false,
        scopeKind: params.scopeKind,
        bookId: params.bookId,
        units: params.units,
        packId: params.packId,
        quizMode: 'mixed',
        questionCount: 10,
        timeLimitSec: 15,
        autoAdvance: true,
        isRanked: true
      });

      await update(ref(rtdb, `matchmaking/${params.scopeKey}/${target.uid}`), {
        matchedRoomCode: roomCode
      });
      await cleanup();
      params.onMatched(roomCode, true);
    } catch (err) {
      matchingBusy = false;
      params.onError(err instanceof Error ? err.message : '排位配對建立房間失敗，請重試。');
    }
  };

  unsub = onValue(
    queueRootRef,
    (snap) => {
      const val = snap.exists() ? (snap.val() as Record<string, RankedMatchQueueEntry>) : null;
      void tryMatchFromMap(val);
    },
    (err) => {
      params.onError(err.message || '配對佇列連線中斷');
    }
  );

  // 8 秒後主動重新檢查一次（放寬段位差距限制）
  widenTimer = window.setTimeout(async () => {
    if (closed) return;
    try {
      const snap = await get(queueRootRef);
      if (snap.exists()) {
        await tryMatchFromMap(snap.val() as Record<string, RankedMatchQueueEntry>);
      } else {
        params.onQueueCountChange?.(1, true);
      }
    } catch {
      // 忽略重查例外
    }
  }, MATCH_WIDE_AFTER_MS + 150);

  return cleanup;
}
