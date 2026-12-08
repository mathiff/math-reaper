import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Flag,
  Flame,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Shuffle,
  Swords,
  Timer,
  Trophy,
  UserMinus,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap
} from 'lucide-react';
import { BOOKS_BY_ID, READY_BOOKS } from '../data/books';
import { EXAM_PACKS, ExamPackId } from '../data/examPacks';
import {
  activateBattleConnection,
  advanceBattleQuestion,
  claimBattleHost,
  createBattleRoom,
  deactivateBattleConnection,
  getBattleServerNow,
  joinBattleRoom,
  kickBattlePlayer,
  leaveBattleRoom,
  loadSavedRoomCode,
  rebalanceBattleTeams,
  returnBattleToLobby,
  revealBattleQuestion,
  saveActiveRoomCode,
  sendBattleReaction,
  setBattlePlayerReady,
  startBattleMatch,
  startRankedMatchmaking,
  submitBattleAnswer,
  subscribeBattleRoom,
  switchBattlePlayerTeam,
  toggleBattleHostSpectator,
  updateBattleAutoAdvance,
  updateBattlePlayerElo
} from '../firebase/battleService';
import { fetchBattleAppConfig, submitModerationReport } from '../firebase/cloudService';
import { isRealtimeBattleConfigured } from '../firebase/config';
import { UseCloudSyncResult } from '../hooks/useCloudSync';
import {
  BattleAccessPolicy,
  BattleMode,
  BattlePlayer,
  BattleRoomSnapshot,
  BattleScopeKind,
  ModerationReportReason,
  QuizAnswerBatchItem,
  QuizMode,
  ReadyBookId
} from '../types';
import { EloDeltaResult, getRankTierMeta, INITIAL_ELO } from '../utils/rankedElo';
import { REPORT_REASON_LABELS } from '../utils/moderation';
import {
  BATTLE_EMOJIS,
  BATTLE_PHRASES,
  battleKindLabel,
  battleKindToStatType,
  BuiltBattleQuestion,
  materializeBattleQuestion
} from '../utils/battleQuestionBuilder';
import { buildBattleRoomUrl, QUIZ_MODE_LABELS } from '../utils/shareLink';
import {
  isSoundMuted,
  playCorrectFeedback,
  playCountdownTick,
  playDefeatFeedback,
  playTimeoutFeedback,
  playVictoryFeedback,
  playWrongFeedback,
  setSoundMuted
} from '../utils/soundFeedback';
import { MathFormula, MathText } from './MathText';

interface BattleModalProps {
  open: boolean;
  onClose: () => void;
  cloud: UseCloudSyncResult;
  activeBookId: ReadyBookId;
  initialTab?: 'join' | 'create' | 'ranked';
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
  onOpenAccountSettings: () => void;
  onRecordResult: (conceptId: string, isCorrect: boolean) => void;
  onQuizComplete: (items: QuizAnswerBatchItem[], sessionMaxCombo: number) => void;
}

interface FloatingBubble {
  key: string;
  avatarEmoji: string;
  nickname: string;
  text: string;
  kind: 'emoji' | 'phrase';
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const AUTO_ADVANCE_MS = 3800;
const IDLE_DISCONNECT_MS = 10 * 60 * 1000;
const REACTION_COOLDOWN_MS = 2500;

function policyBadgeLabel(policy: BattleAccessPolicy): { text: string; tone: string } {
  if (policy === 'roster_only') {
    return { text: '🔒 僅限名冊內對戰', tone: 'strict' };
  }
  if (policy === 'host_roster_only') {
    return { text: '🏫 房主限名冊內（持房號皆可加入）', tone: 'medium' };
  }
  return { text: '🌐 全站登入皆可對戰', tone: 'open' };
}

function modeTitle(mode: BattleMode): string {
  if (mode === '1v1') return '1v1 單挑 PK';
  if (mode === 'team') return '紅藍分隊賽';
  return '多人混戰';
}

function renderClozePrompt(template: string) {
  const parts = template.split('{{blank}}');
  if (parts.length === 1) return <MathText text={template} />;
  return (
    <>
      {parts.map((part, idx) => (
        <React.Fragment key={idx}>
          <MathText text={part} />
          {idx < parts.length - 1 && <span className="cloze-blank-box">（ ? ）</span>}
        </React.Fragment>
      ))}
    </>
  );
}

export const BattleModal: React.FC<BattleModalProps> = ({
  open,
  onClose,
  cloud,
  activeBookId,
  initialTab,
  initialRoomCode,
  onClearInitialRoomCode,
  onOpenAccountSettings,
  onRecordResult,
  onQuizComplete
}) => {
  const [entryTab, setEntryTab] = useState<'join' | 'create' | 'ranked'>(initialTab ?? 'join');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [accessPolicy, setAccessPolicy] = useState<BattleAccessPolicy>('open');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // F13 排位賽配對與結算 Elo 變動、對戰檢舉狀態（須置於早退 return 之前）
  const [rankedScope, setRankedScope] = useState<'gsat_a' | 'gsat_b' | 'all' | 'book'>('gsat_a');
  const [matchmakingActive, setMatchmakingActive] = useState(false);
  const [matchmakingWaitingCount, setMatchmakingWaitingCount] = useState(1);
  const [matchmakingWidened, setMatchmakingWidened] = useState(false);
  const [lastEloDelta, setLastEloDelta] = useState<EloDeltaResult | null>(null);
  const [battleReportTarget, setBattleReportTarget] = useState<BattlePlayer | null>(null);
  const [battleReportReason, setBattleReportReason] =
    useState<ModerationReportReason>('suspected_cheating');
  const [battleReportNote, setBattleReportNote] = useState('');
  const [battleReportBusy, setBattleReportBusy] = useState(false);
  const matchmakingCleanupRef = useRef<(() => Promise<void>) | null>(null);

  // 開房設定
  const [createMode, setCreateMode] = useState<BattleMode>('1v1');
  const [hostSpectator, setHostSpectator] = useState<boolean>(false);
  const [scopeKind, setScopeKind] = useState<BattleScopeKind>('book');
  const [createBookId, setCreateBookId] = useState<ReadyBookId>(activeBookId);
  const [selectedUnits, setSelectedUnits] = useState<number[]>(() =>
    BOOKS_BY_ID[activeBookId].units.map((u) => u.unitNumber)
  );
  const [selectedPack, setSelectedPack] = useState<ExamPackId>('gsat_a');
  const [quizMode, setQuizMode] = useState<QuizMode>('mixed');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [timeLimitSec, setTimeLimitSec] = useState<number>(15);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);

  // 房間即時狀態
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<BattleRoomSnapshot | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [projectorMode, setProjectorMode] = useState<boolean>(false);
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());
  const [timeLeftMs, setTimeLeftMs] = useState<number>(15000);
  const [revealRemainSec, setRevealRemainSec] = useState<number>(4);
  const [submittingAnswer, setSubmittingAnswer] = useState<boolean>(false);
  const [showReviewList, setShowReviewList] = useState<boolean>(false);
  const [hostOfflineSince, setHostOfflineSince] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // 互動表情氣泡與冷卻
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const [reactionCooldownUntil, setReactionCooldownUntil] = useState<number>(0);
  const [showPhraseBar, setShowPhraseBar] = useState<boolean>(false);

  const seenReactionIdsRef = useRef<Map<string, number>>(new Map());
  const lastTickSecRef = useRef<number | null>(null);
  const reportedRoundsRef = useRef<Set<string>>(new Set());
  const activeRoundKeyRef = useRef<string | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const autoJoiningRef = useRef<boolean>(false);
  const roomCodeRef = useRef<string | null>(null);
  const snapshotRef = useRef<BattleRoomSnapshot | null>(null);

  roomCodeRef.current = roomCode;
  snapshotRef.current = snapshot;
  const currentRoundKey =
    roomCode && snapshot ? `${roomCode}#${snapshot.meta.roundNo ?? 1}` : null;
  activeRoundKeyRef.current = currentRoundKey;

  const myUid = cloud.profile?.uid ?? null;
  const savedReconnectCode = useMemo(
    () => (open && !roomCode ? loadSavedRoomCode() : null),
    [open, roomCode]
  );

  // 切換冊別時預設全選該冊單元
  useEffect(() => {
    const book = BOOKS_BY_ID[createBookId];
    if (book) {
      setSelectedUnits(book.units.map((u) => u.unitNumber));
    }
  }, [createBookId]);

  // 開啟視窗時載入權限設定與按需啟用 RTDB；關閉時立刻離線釋放 100 連線額度並退出配對佇列
  useEffect(() => {
    if (!open) {
      if (matchmakingCleanupRef.current) {
        void matchmakingCleanupRef.current();
        matchmakingCleanupRef.current = null;
      }
      setMatchmakingActive(false);
      setLastEloDelta(null);
      setBattleReportTarget(null);
      deactivateBattleConnection();
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!initialRoomCode && !roomCodeRef.current && initialTab) {
      setEntryTab(initialTab);
    }
    lastActivityRef.current = Date.now();

    fetchBattleAppConfig(false)
      .then((cfg) => setAccessPolicy(cfg.accessPolicy))
      .catch(() => {});

    if (isRealtimeBattleConfigured) {
      activateBattleConnection();
    }

    return () => {
      // 關閉 modal 時若還連著 RTDB 立即釋放連線
      deactivateBattleConnection();
    };
  }, [open]);

  // 處理 URL ?room=XXXXXX 深度連結自動填入並嘗試進房
  useEffect(() => {
    if (!open || !initialRoomCode) return;
    const clean = initialRoomCode.trim().toUpperCase();
    setEntryTab('join');
    setJoinCodeInput(clean);

    if (
      cloud.profile &&
      isRealtimeBattleConfigured &&
      !roomCode &&
      !autoJoiningRef.current
    ) {
      autoJoiningRef.current = true;
      setBusy(true);
      joinBattleRoom({
        roomCode: clean,
        profile: cloud.profile,
        isTeacher: cloud.isTeacher
      })
        .then((joined) => {
          setRoomCode(joined);
          onClearInitialRoomCode?.();
        })
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : '加入房間失敗。');
        })
        .finally(() => {
          setBusy(false);
          autoJoiningRef.current = false;
        });
    }
  }, [open, initialRoomCode, cloud.profile, cloud.isTeacher, roomCode, onClearInitialRoomCode]);

  // 訂閱當前房間即時狀態
  useEffect(() => {
    if (!open || !roomCode) {
      setSnapshot(null);
      return;
    }
    seenReactionIdsRef.current.clear();
    const unsub = subscribeBattleRoom(
      roomCode,
      (nextSnap) => {
        setSnapshot(nextSnap);
        lastActivityRef.current = Date.now();
      },
      () => {
        setRoomCode(null);
        setSnapshot(null);
        saveActiveRoomCode(null);
        setNoticeMsg('該對戰房間已由房主關閉。');
      }
    );
    return () => {
      unsub();
    };
  }, [open, roomCode]);

  // 產生大廳離線 QR Code
  useEffect(() => {
    if (!roomCode) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    const url = buildBattleRoomUrl(roomCode);
    QRCode.toDataURL(url, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  // 還原整局確定性題目清單
  const builtQuestions = useMemo<BuiltBattleQuestion[]>(() => {
    if (!snapshot?.questions?.length) return [];
    const list: BuiltBattleQuestion[] = [];
    snapshot.questions.forEach((spec, idx) => {
      const built = materializeBattleQuestion(spec, idx);
      if (built) list.push(built);
    });
    return list;
  }, [snapshot?.questions]);

  const currentQuestion: BuiltBattleQuestion | null = useMemo(() => {
    if (!snapshot) return null;
    return builtQuestions[snapshot.state.qIndex] ?? null;
  }, [builtQuestions, snapshot]);

  const playersList = useMemo<BattlePlayer[]>(() => {
    if (!snapshot) return [];
    return Object.values(snapshot.players ?? {}).sort((a, b) => a.joinedAt - b.joinedAt);
  }, [snapshot]);

  const contestants = useMemo<BattlePlayer[]>(
    () => playersList.filter((p) => !p.isSpectator),
    [playersList]
  );

  const onlineContestants = useMemo<BattlePlayer[]>(
    () => contestants.filter((p) => p.online),
    [contestants]
  );

  const rankedContestants = useMemo<BattlePlayer[]>(
    () =>
      [...contestants].sort(
        (a, b) =>
          b.score - a.score ||
          b.correctCount - a.correctCount ||
          b.maxCombo - a.maxCombo ||
          a.joinedAt - b.joinedAt
      ),
    [contestants]
  );

  const teamStats = useMemo(() => {
    const red = contestants.filter((p) => p.team === 'red');
    const blue = contestants.filter((p) => p.team === 'blue');
    const redTotal = red.reduce((s, p) => s + p.score, 0);
    const blueTotal = blue.reduce((s, p) => s + p.score, 0);
    const redAvg = red.length > 0 ? Math.round(redTotal / red.length) : 0;
    const blueAvg = blue.length > 0 ? Math.round(blueTotal / blue.length) : 0;
    const redMvp = [...red].sort((a, b) => b.score - a.score)[0] ?? null;
    const blueMvp = [...blue].sort((a, b) => b.score - a.score)[0] ?? null;
    return { red, blue, redTotal, blueTotal, redAvg, blueAvg, redMvp, blueMvp };
  }, [contestants]);

  const myPlayer = myUid && snapshot ? snapshot.players[myUid] ?? null : null;
  const isHost = Boolean(myUid && snapshot && snapshot.meta.hostUid === myUid);
  const isMySpectator = Boolean(myPlayer?.isSpectator);
  const currentQKey = snapshot ? String(snapshot.state.qIndex) : '0';
  const currentQAnswers = useMemo(
    () => (snapshot ? snapshot.answers?.[currentQKey] ?? {} : {}),
    [snapshot, currentQKey]
  );
  const myCurrentAnswer = myUid ? currentQAnswers[myUid] ?? null : null;

  const answeredOnlineCount = useMemo(
    () => onlineContestants.filter((p) => Boolean(currentQAnswers[p.uid])).length,
    [onlineContestants, currentQAnswers]
  );

  // 偵測房主是否斷線（提供在線玩家 6 秒後一鍵接管避免卡死）
  useEffect(() => {
    if (!snapshot || isHost) {
      setHostOfflineSince(null);
      return;
    }
    const hostPlayer = snapshot.players[snapshot.meta.hostUid];
    if (!hostPlayer || !hostPlayer.online) {
      setHostOfflineSince((prev) => prev ?? Date.now());
    } else {
      setHostOfflineSince(null);
    }
  }, [snapshot, isHost]);

  // 互動表情氣泡即時偵測
  useEffect(() => {
    if (!snapshot?.reactions) return;
    const now = getBattleServerNow();
    const incoming: FloatingBubble[] = [];

    for (const [uid, r] of Object.entries(snapshot.reactions)) {
      if (!r || !r.id) continue;
      const lastSeen = seenReactionIdsRef.current.get(uid) ?? 0;
      if (r.id > lastSeen) {
        seenReactionIdsRef.current.set(uid, r.id);
        // 只顯示最近 6 秒內的新表情，避免進房看到陳舊殘留
        if (Math.abs(now - r.at) < 6000) {
          incoming.push({
            key: `${uid}-${r.id}`,
            avatarEmoji: r.avatarEmoji,
            nickname: r.nickname,
            text: r.text,
            kind: r.kind
          });
        }
      }
    }

    if (incoming.length > 0) {
      setBubbles((prev) => [...prev.slice(-5), ...incoming]);
      for (const b of incoming) {
        window.setTimeout(() => {
          setBubbles((prev) => prev.filter((item) => item.key !== b.key));
        }, 2800);
      }
    }
  }, [snapshot?.reactions]);

  // 倒數計時器（playing 與 reveal 階段）＋房主自動推進
  useEffect(() => {
    if (!open || !snapshot || !roomCode) return;
    const phase = snapshot.state.phase;
    if (phase !== 'playing' && phase !== 'reveal') {
      lastTickSecRef.current = null;
      return;
    }

    const totalMs = snapshot.meta.timeLimitSec * 1000;
    const timer = window.setInterval(() => {
      const serverNow = getBattleServerNow();
      setNowTick(Date.now());

      if (phase === 'playing') {
        const elapsed = Math.max(0, serverNow - snapshot.state.qStartAt);
        const remain = Math.max(0, totalMs - elapsed);
        setTimeLeftMs(remain);

        // 最後 5 秒滴答音效（僅未鎖定答案時播放）
        const secCeil = Math.ceil(remain / 1000);
        if (
          !myCurrentAnswer &&
          secCeil <= 5 &&
          secCeil >= 1 &&
          lastTickSecRef.current !== secCeil
        ) {
          lastTickSecRef.current = secCeil;
          playCountdownTick(secCeil <= 2);
        }

        // 房主自動檢查：倒數歸零則切入 reveal
        if (isHost && remain <= 0) {
          revealBattleQuestion(roomCode, snapshot.state.qIndex).catch(() => {});
        }
      } else if (phase === 'reveal') {
        const revealStart = snapshot.state.revealAt ?? snapshot.state.updatedAt;
        const remainMs = Math.max(0, AUTO_ADVANCE_MS - (serverNow - revealStart));
        setRevealRemainSec(Math.ceil(remainMs / 1000));

        if (isHost && snapshot.meta.autoAdvance && remainMs <= 0) {
          advanceBattleQuestion(
            roomCode,
            snapshot.state.qIndex + 1,
            snapshot.questions.length
          ).catch(() => {});
        }
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [open, snapshot, roomCode, isHost, myCurrentAnswer]);

  // 房主即時偵測：全體在線參賽者皆已送出答案 → 提早進入 reveal！
  useEffect(() => {
    if (!open || !snapshot || !roomCode || !isHost) return;
    if (snapshot.state.phase !== 'playing') return;
    if (onlineContestants.length === 0) return;
    if (answeredOnlineCount >= onlineContestants.length) {
      const t = window.setTimeout(() => {
        revealBattleQuestion(roomCode, snapshot.state.qIndex).catch(() => {});
      }, 450);
      return () => window.clearTimeout(t);
    }
  }, [open, snapshot, roomCode, isHost, onlineContestants.length, answeredOnlineCount]);

  // 自己超時未答時播放一次超時提示音
  useEffect(() => {
    if (!snapshot || snapshot.state.phase !== 'reveal') return;
    if (isMySpectator) return;
    if (!myCurrentAnswer) {
      playTimeoutFeedback();
    }
  }, [snapshot?.state.phase, snapshot?.state.qIndex, isMySpectator, myCurrentAnswer]);

  // 離開房間、切換新局或回到大廳時立即清除上一局的 Elo 結算卡，避免殘留誤導
  useEffect(() => {
    if (!roomCode || !snapshot || snapshot.state.phase !== 'finished') {
      setLastEloDelta(null);
    }
  }, [roomCode, snapshot?.state.phase, snapshot?.meta.roundNo]);

  // 戰局結算時：音效回饋＋每回合去重寫入本機錯題本、週榜答題統計與對戰勝場
  useEffect(() => {
    if (!snapshot || !roomCode || snapshot.state.phase !== 'finished') return;
    if (!myUid || !myPlayer || myPlayer.isSpectator) return;

    const roundKey = `${roomCode}#${snapshot.meta.roundNo ?? 1}`;
    if (reportedRoundsRef.current.has(roundKey)) return;
    reportedRoundsRef.current.add(roundKey);

    // 判定是否獲勝（單人測試不計勝場）
    let won = false;
    if (snapshot.meta.mode === 'team') {
      const myTeamAvg = myPlayer.team === 'red' ? teamStats.redAvg : teamStats.blueAvg;
      const otherTeamAvg = myPlayer.team === 'red' ? teamStats.blueAvg : teamStats.redAvg;
      won = contestants.length >= 2 && myTeamAvg > otherTeamAvg;
    } else if (rankedContestants.length >= 2) {
      const topScore = rankedContestants[0].score;
      const topTiedCount = rankedContestants.filter((p) => p.score === topScore).length;
      won = topScore > 0 && myPlayer.score === topScore && topTiedCount === 1;
    }

    if (won || (contestants.length === 1 && myPlayer.correctCount > 0)) {
      playVictoryFeedback();
    } else {
      playDefeatFeedback();
    }

    // 將本局答題寫入本機學習進度（答錯自動進錯題本）＋批次上報雲端答對率
    const batchItems: QuizAnswerBatchItem[] = [];
    builtQuestions.forEach((q, idx) => {
      const rec = snapshot.answers?.[String(idx)]?.[myUid];
      const ok = Boolean(rec?.ok);
      // 沒作答（超時）亦計入錯題，協助複習
      onRecordResult(q.concept.id, ok);
      batchItems.push({
        conceptId: q.concept.id,
        bookId: (q.concept.bookId as ReadyBookId) || activeBookId,
        questionType: battleKindToStatType(q.kind),
        isCorrect: ok
      });
    });

    if (batchItems.length > 0) {
      onQuizComplete(batchItems, myPlayer.maxCombo ?? 0);
    }
    if (contestants.length >= 2) {
      let rankedPayload:
        | {
            opponentElo: number;
            outcome: 'win' | 'draw' | 'loss';
            correctCount?: number;
            totalQuestions?: number;
          }
        | undefined;
      if (snapshot.meta.isRanked && rankedContestants.length >= 2) {
        const opponent = rankedContestants.find((p) => p.uid !== myUid);
        const oppElo = opponent?.eloRating ?? INITIAL_ELO;
        const isDraw = Boolean(opponent && opponent.score === myPlayer.score);
        rankedPayload = {
          opponentElo: oppElo,
          outcome: isDraw ? 'draw' : won ? 'win' : 'loss',
          correctCount: myPlayer.correctCount ?? 0,
          totalQuestions: snapshot.questions.length
        };
      }
      void cloud.reportBattleOutcome(won, rankedPayload).then((delta) => {
        if (!delta) return;
        if (activeRoundKeyRef.current === roundKey) {
          setLastEloDelta(delta);
        }
        void updateBattlePlayerElo(roomCode, myUid, delta.nextElo, delta.nextTier);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.state.phase, snapshot?.meta.roundNo, roomCode, myUid]);

  // 閒置 10 分鐘自動釋放連線，保護 Spark 100 連線額度
  useEffect(() => {
    if (!open || !roomCode) return;
    const checker = window.setInterval(() => {
      const phase = snapshotRef.current?.state.phase;
      if (phase === 'lobby' || phase === 'finished') {
        if (Date.now() - lastActivityRef.current > IDLE_DISCONNECT_MS) {
          const code = roomCodeRef.current;
          if (code && myUid) {
            void leaveBattleRoom(code, myUid, snapshotRef.current);
          }
          setRoomCode(null);
          setSnapshot(null);
          setNoticeMsg('房間閒置超過 10 分鐘，已自動離線釋放連線額度。');
        }
      }
    }, 30000);
    return () => window.clearInterval(checker);
  }, [open, roomCode, myUid]);

  // 本題選項作答分布統計（供 reveal 階段與老師投影講解用；須放在所有早退 return 之前）
  const optionDist = useMemo(() => {
    if (!currentQuestion) return [];
    const counts = currentQuestion.options.map(() => 0);
    let total = 0;
    for (const rec of Object.values(currentQAnswers)) {
      if (rec.o >= 0 && rec.o < counts.length) {
        counts[rec.o] += 1;
        total += 1;
      }
    }
    return counts.map((c) => ({
      count: c,
      pct: total > 0 ? Math.round((c / total) * 100) : 0
    }));
  }, [currentQuestion, currentQAnswers]);

  if (!open) return null;

  const handleToggleSound = () => {
    setSoundMutedState((prev) => setSoundMuted(!prev));
  };

  const handleCloseModal = async () => {
    if (roomCode && snapshot && snapshot.state.phase === 'playing') {
      const ok = window.confirm('對戰正在進行中，確定要暫時離開畫面嗎？（稍後可用房號重連）');
      if (!ok) return;
    }
    if (roomCode && myUid) {
      await leaveBattleRoom(roomCode, myUid, snapshot);
    }
    setRoomCode(null);
    setSnapshot(null);
    setProjectorMode(false);
    deactivateBattleConnection();
    onClose();
  };

  const handleLeaveCurrentRoom = async () => {
    if (roomCode && snapshot && snapshot.state.phase === 'playing') {
      if (!window.confirm('確定要退出這場對戰嗎？')) return;
    }
    if (roomCode && myUid) {
      await leaveBattleRoom(roomCode, myUid, snapshot);
    }
    setRoomCode(null);
    setSnapshot(null);
    setLastEloDelta(null);
    setProjectorMode(false);
    setShowReviewList(false);
    setErrorMsg(null);
  };

  const handleCreateRoom = async () => {
    if (!cloud.profile) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLastEloDelta(null);
    try {
      const code = await createBattleRoom({
        profile: cloud.profile,
        isTeacher: cloud.isTeacher,
        mode: createMode,
        hostSpectator,
        scopeKind,
        bookId: createBookId,
        units: selectedUnits,
        packId: scopeKind === 'pack' ? selectedPack : undefined,
        quizMode,
        questionCount,
        timeLimitSec,
        autoAdvance
      });
      setRoomCode(code);
      if (hostSpectator) {
        setProjectorMode(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '建立房間失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  };

  const resolveRankedScopeParams = () => {
    if (rankedScope === 'gsat_a') {
      return {
        scopeKey: 'pack_gsat_a',
        scopeKind: 'pack' as BattleScopeKind,
        bookId: activeBookId,
        units: [] as number[],
        packId: 'gsat_a'
      };
    }
    if (rankedScope === 'gsat_b') {
      return {
        scopeKey: 'pack_gsat_b',
        scopeKind: 'pack' as BattleScopeKind,
        bookId: activeBookId,
        units: [] as number[],
        packId: 'gsat_b'
      };
    }
    if (rankedScope === 'all') {
      return {
        scopeKey: 'all_books',
        scopeKind: 'all' as BattleScopeKind,
        bookId: activeBookId,
        units: [] as number[],
        packId: undefined
      };
    }
    const units = BOOKS_BY_ID[activeBookId].units.map((u) => u.unitNumber);
    return {
      scopeKey: `book_${activeBookId}`,
      scopeKind: 'book' as BattleScopeKind,
      bookId: activeBookId,
      units,
      packId: undefined
    };
  };

  const handleCancelMatchmaking = async () => {
    if (matchmakingCleanupRef.current) {
      await matchmakingCleanupRef.current();
      matchmakingCleanupRef.current = null;
    }
    setMatchmakingActive(false);
    setMatchmakingWidened(false);
  };

  const handleStartRankedAutoMatch = async () => {
    if (!cloud.profile || matchmakingActive) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setLastEloDelta(null);
    setMatchmakingActive(true);
    setMatchmakingWaitingCount(1);
    setMatchmakingWidened(false);

    const sp = resolveRankedScopeParams();
    try {
      const cleanup = await startRankedMatchmaking({
        profile: cloud.profile,
        isTeacher: cloud.isTeacher,
        scopeKey: sp.scopeKey,
        scopeKind: sp.scopeKind,
        bookId: sp.bookId,
        units: sp.units,
        packId: sp.packId,
        onQueueCountChange: (count, widened) => {
          setMatchmakingWaitingCount(count);
          setMatchmakingWidened(widened);
        },
        onMatched: async (matchedCode, isCreator) => {
          matchmakingCleanupRef.current = null;
          setMatchmakingActive(false);
          if (isCreator) {
            setRoomCode(matchedCode);
            setNoticeMsg('配對成功！已自動建立 1v1 排位賽房間，等雙方就緒即可開戰！');
          } else if (cloud.profile) {
            try {
              const joined = await joinBattleRoom({
                roomCode: matchedCode,
                profile: cloud.profile,
                isTeacher: cloud.isTeacher
              });
              setRoomCode(joined);
              setNoticeMsg('配對成功！已自動進入 1v1 排位賽房間，按下準備即可開戰！');
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : '加入配對房間失敗，請重試。');
            }
          }
        },
        onError: (msg) => {
          setErrorMsg(msg);
          setMatchmakingActive(false);
        }
      });
      matchmakingCleanupRef.current = cleanup;
    } catch (err) {
      setMatchmakingActive(false);
      setErrorMsg(err instanceof Error ? err.message : '無法啟動隨機配對，請稍後再試。');
    }
  };

  const handleCreateRankedRoom = async () => {
    if (!cloud.profile) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLastEloDelta(null);
    const sp = resolveRankedScopeParams();
    try {
      const code = await createBattleRoom({
        profile: cloud.profile,
        isTeacher: cloud.isTeacher,
        mode: '1v1',
        hostSpectator: false,
        scopeKind: sp.scopeKind,
        bookId: sp.bookId,
        units: sp.units,
        packId: sp.packId,
        quizMode: 'mixed',
        questionCount: 10,
        timeLimitSec: 15,
        autoAdvance: true,
        isRanked: true
      });
      setRoomCode(code);
      setNoticeMsg('已建立 1v1 排位挑戰房！將 6 碼房號或 QR Code 給對手掃碼即可計入 Elo 段位積分。');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '建立排位房失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitBattleReport = async () => {
    if (!battleReportTarget || !cloud.profile) return;
    setBattleReportBusy(true);
    try {
      await submitModerationReport({
        targetUid: battleReportTarget.uid,
        targetNickname: battleReportTarget.nickname,
        targetClassId: battleReportTarget.classId,
        reporterUid: cloud.profile.uid,
        reporterNickname: cloud.profile.nickname,
        reason: battleReportReason,
        note: battleReportNote,
        source: 'battle'
      });
      setNoticeMsg(`已送出對「${battleReportTarget.nickname}」的檢舉，將由教師後台審核。`);
      setBattleReportTarget(null);
      setBattleReportNote('');
    } catch {
      setErrorMsg('檢舉送出失敗，請稍後再試。');
    } finally {
      setBattleReportBusy(false);
    }
  };

  const handleJoinRoom = async (explicitCode?: string) => {
    if (!cloud.profile) return;
    const raw = (explicitCode ?? joinCodeInput).trim();
    // 支援學生直接貼整個分享網址 ?room=XXXXXX
    let extracted = raw.toUpperCase();
    const urlMatch = raw.match(/[?&]room=([A-Za-z0-9]{4,8})/i);
    if (urlMatch) {
      extracted = urlMatch[1].toUpperCase();
    }
    if (!extracted) {
      setErrorMsg('請先輸入 6 碼房間代碼。');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLastEloDelta(null);
    try {
      const joined = await joinBattleRoom({
        roomCode: extracted,
        profile: cloud.profile,
        isTeacher: cloud.isTeacher
      });
      setRoomCode(joined);
      setJoinCodeInput(joined);
      onClearInitialRoomCode?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加入房間失敗。');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectOption = async (optIdx: number) => {
    if (
      !roomCode ||
      !snapshot ||
      !currentQuestion ||
      !myPlayer ||
      myPlayer.isSpectator ||
      snapshot.state.phase !== 'playing' ||
      myCurrentAnswer ||
      submittingAnswer
    ) {
      return;
    }

    setSubmittingAnswer(true);
    lastActivityRef.current = Date.now();
    const isCorrect = optIdx === currentQuestion.correctIndex;
    const elapsedMs = Math.max(0, getBattleServerNow() - snapshot.state.qStartAt);

    try {
      const { nextCombo } = await submitBattleAnswer({
        roomCode,
        qIndex: snapshot.state.qIndex,
        player: myPlayer,
        optionIndex: optIdx,
        isCorrect,
        elapsedMs,
        timeLimitSec: snapshot.meta.timeLimitSec
      });
      if (isCorrect) {
        playCorrectFeedback(nextCombo);
      } else {
        playWrongFeedback();
      }
    } catch (err) {
      console.error('[BattleModal] 送出答案失敗', err);
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleSendReaction = async (kind: 'emoji' | 'phrase', text: string) => {
    if (!roomCode || !myPlayer) return;
    const now = Date.now();
    if (now < reactionCooldownUntil) return;
    setReactionCooldownUntil(now + REACTION_COOLDOWN_MS);
    lastActivityRef.current = now;
    try {
      await sendBattleReaction({ roomCode, player: myPlayer, kind, text });
      if (kind === 'phrase') setShowPhraseBar(false);
    } catch {
      // 忽略偶發網路抖動
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // 忽略
    }
  };

  const handleToggleUnit = (uNum: number) => {
    setSelectedUnits((prev) => {
      if (prev.includes(uNum)) {
        return prev.length > 1 ? prev.filter((x) => x !== uNum) : prev;
      }
      return [...prev, uNum].sort((a, b) => a - b);
    });
  };

  const handleStartMatchClick = async () => {
    if (!roomCode || !snapshot || !isHost) return;
    if (onlineContestants.length === 0) {
      setErrorMsg('至少需要 1 位參戰玩家在線才能開始對戰！');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await startBattleMatch(roomCode, snapshot.meta, snapshot.players, false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '開戰失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  };

  const handleRematchClick = async () => {
    if (!roomCode || !snapshot || !isHost) return;
    setBusy(true);
    setShowReviewList(false);
    setLastEloDelta(null);
    try {
      await startBattleMatch(roomCode, snapshot.meta, snapshot.players, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '再戰啟動失敗。');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimHost = async () => {
    if (!roomCode || !myPlayer) return;
    try {
      await claimBattleHost(roomCode, myPlayer.uid, myPlayer.nickname);
      setHostOfflineSince(null);
      setNoticeMsg('你已接任本房房主，可以繼續控制對戰節奏！');
    } catch {
      setErrorMsg('接任房主失敗，請稍後再試。');
    }
  };

  const policyBadge = policyBadgeLabel(accessPolicy);
  const reactionCooling = nowTick < reactionCooldownUntil;
  const canClaimHost = Boolean(hostOfflineSince && Date.now() - hostOfflineSince > 6000);
  const createBook = BOOKS_BY_ID[createBookId];

  const timePct = snapshot
    ? Math.max(0, Math.min(100, (timeLeftMs / (snapshot.meta.timeLimitSec * 1000)) * 100))
    : 100;

  return (
    <div className="modal-backdrop" onClick={handleCloseModal}>
      <div
        className={`modal-sheet battle-modal-sheet ${projectorMode ? 'projector-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 浮動表情氣泡舞台 */}
        {bubbles.length > 0 && (
          <div className="battle-bubble-stage" aria-live="polite">
            {bubbles.map((b) => (
              <div key={b.key} className={`battle-bubble ${b.kind}`}>
                <span className="bb-avatar">{b.avatarEmoji}</span>
                <span className="bb-name">{b.nickname}</span>
                <span className="bb-text">{b.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* 視窗標頭 */}
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              <Zap size={19} className="icon-red" />
              <h3>
                即時速練對戰
                {roomCode && <span className="battle-header-code">#{roomCode}</span>}
              </h3>
            </div>
            <p className="modal-sub">
              {snapshot
                ? `${modeTitle(snapshot.meta.mode)}・${snapshot.meta.scopeLabel}・${snapshot.meta.questionCount} 題`
                : '1v1 單挑・全班多人混戰・紅藍分隊賽・老師投影主持'}
            </p>
          </div>
          <div className="battle-head-actions">
            {roomCode && (
              <>
                <button
                  type="button"
                  className={`icon-btn ${projectorMode ? 'active-pill-icon' : ''}`}
                  onClick={() => setProjectorMode((p) => !p)}
                  title={projectorMode ? '退出投影大畫面' : '切換教室投影寬螢幕模式'}
                  aria-label="切換投影模式"
                >
                  {projectorMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleToggleSound}
                  title={soundMuted ? '已靜音，點此開啟音效' : '音效開，點此靜音'}
                  aria-label="切換對戰音效"
                >
                  {soundMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                </button>
              </>
            )}
            <button className="icon-btn" onClick={handleCloseModal} aria-label="關閉對戰視窗">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* 未設定 Realtime Database */}
          {!isRealtimeBattleConfigured ? (
            <div className="battle-empty-card">
              <Zap size={32} className="icon-red" />
              <h4>即時對戰伺服器尚未開通</h4>
              <p>
                本功能需要於 Firebase 專案啟用免費的 <strong>Realtime Database</strong> 並填入環境變數{' '}
                <code>VITE_FIREBASE_DATABASE_URL</code>。
              </p>
              {cloud.isTeacher && (
                <div className="cloud-info-box">
                  <p>
                    老師請依專案根目錄 <code>FIREBASE_SETUP.md</code> 第 7 節完成開通（約 2
                    分鐘，Spark 免費版支援 100 人同時連線、0 元免綁卡）。
                  </p>
                </div>
              )}
            </div>
          ) : !cloud.user || !cloud.profile ? (
            /* 未登入引導 */
            <div className="battle-empty-card">
              <Swords size={34} className="icon-red" />
              <h4>登入 Google 即可開房或加入對戰</h4>
              <p>
                即時對戰使用你的匿名暱稱與頭像上陣（絕不公開真實姓名與 Email），答題戰績也會同步累進週榜與錯題本。
              </p>
              {initialRoomCode && (
                <div className="battle-room-pending-tag">
                  登入後將自動加入房間：<strong>{initialRoomCode}</strong>
                </div>
              )}
              {cloud.inAppWarning && (
                <div className="cloud-warning-box">
                  <AlertTriangle size={15} />
                  <span>{cloud.inAppWarning}</span>
                </div>
              )}
              {cloud.errorMessage && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{cloud.errorMessage}</span>
                </div>
              )}
              <button
                type="button"
                className="primary-btn full-width"
                disabled={Boolean(cloud.inAppWarning) || cloud.signingIn}
                onClick={cloud.signInWithGoogle}
              >
                <LogIn size={16} />
                <span>
                  {cloud.signingIn ? '開啟 Google 登入視窗中...' : '使用 Google 帳號登入並參戰'}
                </span>
              </button>
            </div>
          ) : !roomCode || !snapshot ? (
            /* ===== 首頁：加入房間 ／ 建立房間 ===== */
            <div className="battle-entry-stack">
              {/* 身分與目前權限狀態列 */}
              <div className="battle-status-strip">
                <div className="battle-me-chip">
                  <span className="battle-me-emoji">{cloud.profile.avatarEmoji}</span>
                  <div>
                    <strong>{cloud.profile.nickname}</strong>
                    <span className="battle-me-sub">
                      {cloud.isTeacher
                        ? '教師身分'
                        : cloud.profile.classId
                          ? `${cloud.profile.classId} 班`
                          : '一般登入'}
                      ・{cloud.profile.competitive?.battleWins ?? 0} 勝 /{' '}
                      {cloud.profile.competitive?.battlePlayed ?? 0} 場
                    </span>
                  </div>
                </div>
                <div className="battle-strip-right">
                  <span className={`battle-policy-badge tone-${policyBadge.tone}`}>
                    {policyBadge.text}
                  </span>
                  <button
                    type="button"
                    className="ghost-btn compact"
                    onClick={onOpenAccountSettings}
                  >
                    改暱稱
                  </button>
                </div>
              </div>

              {/* 斷線重連提醒 */}
              {savedReconnectCode && (
                <div className="battle-reconnect-banner">
                  <div>
                    <strong>偵測到進行中的對戰房 #{savedReconnectCode}</strong>
                    <span>剛剛不小心滑掉或斷線了嗎？點右側即可無縫重連。</span>
                  </div>
                  <div className="battle-reconnect-btns">
                    <button
                      type="button"
                      className="primary-btn compact"
                      disabled={busy}
                      onClick={() => handleJoinRoom(savedReconnectCode)}
                    >
                      <RefreshCw size={14} />
                      <span>重連</span>
                    </button>
                    <button
                      type="button"
                      className="ghost-btn compact"
                      onClick={() => {
                        saveActiveRoomCode(null);
                        setNoticeMsg('已清除舊房間紀錄。');
                      }}
                    >
                      略過
                    </button>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{errorMsg}</span>
                </div>
              )}
              {noticeMsg && <div className="backup-notice">{noticeMsg}</div>}

              {/* 加入／建立／排位賽頁籤 */}
              <div className="help-role-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryTab === 'ranked'}
                  className={`share-mode-btn ${entryTab === 'ranked' ? 'active' : ''}`}
                  onClick={() => {
                    setEntryTab('ranked');
                    setErrorMsg(null);
                  }}
                >
                  <Crown size={15} />
                  <span>🏆 排位賽</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryTab === 'join'}
                  className={`share-mode-btn ${entryTab === 'join' ? 'active' : ''}`}
                  onClick={() => {
                    void handleCancelMatchmaking();
                    setEntryTab('join');
                    setErrorMsg(null);
                  }}
                >
                  <Swords size={15} />
                  <span>房號加入</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryTab === 'create'}
                  className={`share-mode-btn ${entryTab === 'create' ? 'active' : ''}`}
                  onClick={() => {
                    void handleCancelMatchmaking();
                    setEntryTab('create');
                    setErrorMsg(null);
                  }}
                >
                  <Zap size={15} />
                  <span>建立房間</span>
                </button>
              </div>

              {entryTab === 'ranked' ? (
                (() => {
                  const myElo = cloud.profile?.competitive?.eloRating ?? INITIAL_ELO;
                  const tier = getRankTierMeta(myElo);
                  const nextGap = tier.nextMinElo ? Math.max(0, tier.nextMinElo - myElo) : 0;
                  const wins = cloud.profile?.competitive?.battleWins ?? 0;
                  const played = cloud.profile?.competitive?.battlePlayed ?? 0;
                  const winStreak = cloud.profile?.competitive?.rankedWinStreak ?? 0;

                  return (
                    <div className="ranked-lobby-card">
                      <div className={`ranked-tier-hero ${tier.colorClass}`}>
                        <div className="rth-emoji">{tier.emoji}</div>
                        <div className="rth-info">
                          <span className="rth-season">
                            賽季 {cloud.profile?.competitive?.seasonId || 'S1'}・Elo 排位積分
                            {winStreak >= 2 ? `・🔥 ${winStreak} 連勝中` : ''}
                          </span>
                          <strong>
                            {tier.label}・{myElo} 分
                          </strong>
                          <span className="rth-sub">
                            {tier.nextMinElo
                              ? `距離下一段位還差 ${nextGap} 分`
                              : '已達最高「極速宗師」殿堂！'}
                            ・戰績 {wins} 勝 / {played} 場
                          </span>
                          <span className="rth-sub">
                            🎁 獎勵：答對率 ≥80%/90%/100% 加 +2/+4/+6・連勝最高 +8
                          </span>
                        </div>
                      </div>

                      <div className="battle-form-section">
                        <div className="battle-field-label">選擇排位賽考題範圍（1v1・10 題・每題 15 秒）</div>
                        <div className="export-scope-pills">
                          <button
                            type="button"
                            disabled={matchmakingActive}
                            className={`choice-pill ${rankedScope === 'gsat_a' ? 'active' : ''}`}
                            onClick={() => setRankedScope('gsat_a')}
                          >
                            學測數 A
                          </button>
                          <button
                            type="button"
                            disabled={matchmakingActive}
                            className={`choice-pill ${rankedScope === 'gsat_b' ? 'active' : ''}`}
                            onClick={() => setRankedScope('gsat_b')}
                          >
                            學測數 B
                          </button>
                          <button
                            type="button"
                            disabled={matchmakingActive}
                            className={`choice-pill ${rankedScope === 'all' ? 'active' : ''}`}
                            onClick={() => setRankedScope('all')}
                          >
                            全 10 冊大亂鬥
                          </button>
                          <button
                            type="button"
                            disabled={matchmakingActive}
                            className={`choice-pill ${rankedScope === 'book' ? 'active' : ''}`}
                            onClick={() => setRankedScope('book')}
                          >
                            本冊（{BOOKS_BY_ID[activeBookId].title}）
                          </button>
                        </div>
                      </div>

                      {matchmakingActive ? (
                        <div className="ranked-searching-box">
                          <div className="rsb-spinner-row">
                            <RefreshCw size={18} className="spin-icon icon-amber" />
                            <div>
                              <strong>
                                {matchmakingWidened
                                  ? '已放寬至全段位尋找對手中...'
                                  : '正在尋找同段位（±200 分）對手...'}
                              </strong>
                              <span>目前佇列線上：{matchmakingWaitingCount} 人</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="secondary-btn full-width"
                            onClick={() => void handleCancelMatchmaking()}
                          >
                            取消排位配對
                          </button>
                        </div>
                      ) : (
                        <div className="ranked-action-stack">
                          <button
                            type="button"
                            className="primary-btn full-width"
                            disabled={busy}
                            onClick={() => void handleStartRankedAutoMatch()}
                          >
                            <Crown size={16} />
                            <span>開始同段位隨機配對（計入 Elo）</span>
                          </button>
                          <button
                            type="button"
                            className="secondary-btn full-width"
                            disabled={busy}
                            onClick={() => void handleCreateRankedRoom()}
                          >
                            <Swords size={15} />
                            <span>建立 1v1 排位挑戰房（產生 6 碼房號／QR 約戰）</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : entryTab === 'join' ? (
                <div className="battle-join-card">
                  <label className="battle-field-label" htmlFor="battle-code-input">
                    輸入 6 碼房間代碼（或直接貼上邀請連結）
                  </label>
                  <input
                    id="battle-code-input"
                    type="text"
                    className="battle-code-input"
                    placeholder="例如：K7M4P9"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleJoinRoom();
                    }}
                    maxLength={80}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="primary-btn full-width"
                    disabled={busy || !joinCodeInput.trim()}
                    onClick={() => handleJoinRoom()}
                  >
                    <Swords size={16} />
                    <span>{busy ? '連線進房中...' : '立即加入對戰房'}</span>
                  </button>
                  <p className="battle-join-hint">
                    提示：房主開好房後會顯示離線 QR Code，用手機相機掃一下也能直接進房！
                  </p>
                </div>
              ) : (
                <div className="battle-create-form">
                  {/* 對戰模式 */}
                  <div className="battle-form-section">
                    <div className="battle-field-label">1. 選擇對戰模式</div>
                    <div className="battle-mode-grid">
                      <button
                        type="button"
                        className={`battle-mode-card ${createMode === '1v1' ? 'active' : ''}`}
                        onClick={() => setCreateMode('1v1')}
                      >
                        <Swords size={18} />
                        <strong>1v1 單挑</strong>
                        <span>2 人直球搶答 PK</span>
                      </button>
                      <button
                        type="button"
                        className={`battle-mode-card ${createMode === 'ffa' ? 'active' : ''}`}
                        onClick={() => setCreateMode('ffa')}
                      >
                        <Crown size={18} />
                        <strong>多人混戰</strong>
                        <span>全班同場排名（上限 40 人）</span>
                      </button>
                      <button
                        type="button"
                        className={`battle-mode-card ${createMode === 'team' ? 'active' : ''}`}
                        onClick={() => setCreateMode('team')}
                      >
                        <Users size={18} />
                        <strong>紅藍分隊</strong>
                        <span>兩隊均分拔河賽</span>
                      </button>
                    </div>
                  </div>

                  {/* 出題範圍 */}
                  <div className="battle-form-section">
                    <div className="battle-field-label">2. 出題範圍</div>
                    <div className="choice-pills-row">
                      <button
                        type="button"
                        className={`choice-pill ${scopeKind === 'book' ? 'active' : ''}`}
                        onClick={() => setScopeKind('book')}
                      >
                        單冊／段考
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${scopeKind === 'pack' ? 'active' : ''}`}
                        onClick={() => setScopeKind('pack')}
                      >
                        學測／分科跨冊
                      </button>
                      <button
                        type="button"
                        className={`choice-pill ${scopeKind === 'all' ? 'active' : ''}`}
                        onClick={() => setScopeKind('all')}
                      >
                        全 10 冊大亂鬥
                      </button>
                    </div>

                    {scopeKind === 'book' && (
                      <div className="battle-book-scope">
                        <select
                          className="select-input"
                          value={createBookId}
                          onChange={(e) => setCreateBookId(e.target.value as ReadyBookId)}
                        >
                          {READY_BOOKS.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.title}（全 {b.units.length} 單元・{b.concepts.length} 則）
                            </option>
                          ))}
                        </select>

                        {/* 段考快捷鈕 */}
                        <div className="battle-presets-row">
                          <button
                            type="button"
                            className="preset-chip"
                            onClick={() =>
                              setSelectedUnits(createBook.units.map((u) => u.unitNumber))
                            }
                          >
                            全冊
                          </button>
                          {createBook.examPresets.map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              className="preset-chip"
                              onClick={() => setSelectedUnits(p.units)}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>

                        {/* 單元複選 */}
                        <div className="battle-units-chips">
                          {createBook.units.map((u) => {
                            const active = selectedUnits.includes(u.unitNumber);
                            return (
                              <button
                                key={u.unitNumber}
                                type="button"
                                className={`unit-mini-chip ${active ? 'active' : ''}`}
                                onClick={() => handleToggleUnit(u.unitNumber)}
                              >
                                U{String(u.unitNumber).padStart(2, '0')} {u.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {scopeKind === 'pack' && (
                      <div className="choice-pills-row">
                        {EXAM_PACKS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className={`choice-pill ${selectedPack === p.id ? 'active' : ''}`}
                            onClick={() => setSelectedPack(p.id)}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 題型、題數、限時 */}
                  <div className="battle-form-grid-3">
                    <div>
                      <div className="battle-field-label">題型</div>
                      <select
                        className="select-input full-select"
                        value={quizMode}
                        onChange={(e) => setQuizMode(e.target.value as QuizMode)}
                      >
                        {(Object.keys(QUIZ_MODE_LABELS) as QuizMode[]).map((m) => (
                          <option key={m} value={m}>
                            {QUIZ_MODE_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="battle-field-label">題數</div>
                      <select
                        className="select-input full-select"
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                      >
                        {[5, 10, 15, 20].map((n) => (
                          <option key={n} value={n}>
                            {n} 題
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="battle-field-label">每題限時</div>
                      <select
                        className="select-input full-select"
                        value={timeLimitSec}
                        onChange={(e) => setTimeLimitSec(Number(e.target.value))}
                      >
                        {[10, 15, 20, 30].map((s) => (
                          <option key={s} value={s}>
                            {s} 秒
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 進階主持設定 */}
                  <div className="battle-toggles-box">
                    <label className="share-toggle-row">
                      <div>
                        <strong>
                          <Monitor size={14} className="inline-icon" /> 老師主持投影模式
                        </strong>
                        <span>房主不下場作答，專注大畫面投影題目、選項分布與戰況</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={hostSpectator}
                        onChange={(e) => {
                          setHostSpectator(e.target.checked);
                          if (e.target.checked) setAutoAdvance(false);
                        }}
                      />
                    </label>
                    <label className="share-toggle-row">
                      <div>
                        <strong>揭曉後自動倒數進下一題</strong>
                        <span>關閉時由房主手動按「下一題」，適合課堂每題講解</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={autoAdvance}
                        onChange={(e) => setAutoAdvance(e.target.checked)}
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    className="primary-btn full-width"
                    disabled={busy}
                    onClick={handleCreateRoom}
                  >
                    <Zap size={16} />
                    <span>{busy ? '建立房間中...' : '立即建立對戰房並產生 QR Code'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : snapshot.state.phase === 'lobby' ? (
            /* ===== 等待大廳 ===== */
            <div className="battle-lobby-stack">
              {errorMsg && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{errorMsg}</span>
                </div>
              )}
              {canClaimHost && (
                <div className="battle-host-offline-banner">
                  <span>⚠️ 原房主已離線，可由你接手主持以繼續開戰。</span>
                  <button type="button" className="primary-btn compact" onClick={handleClaimHost}>
                    接任房主
                  </button>
                </div>
              )}

              {/* 邀請卡：6 碼大字房號 ＋ 離線 QR Code */}
              <div className="battle-invite-card">
                <div className="battle-invite-left">
                  <span className="battle-invite-kicker">房間代碼（掃碼或輸入即入房）</span>
                  <div className="battle-big-code">{snapshot.meta.code}</div>
                  <div className="battle-invite-tags">
                    <span className="pill-tag">{modeTitle(snapshot.meta.mode)}</span>
                    <span className="pill-tag">{snapshot.meta.scopeLabel}</span>
                    <span className="pill-tag">{snapshot.meta.questionCount} 題</span>
                    <span className="pill-tag">{snapshot.meta.timeLimitSec} 秒／題</span>
                  </div>
                  <div className="battle-invite-btns">
                    <button
                      type="button"
                      className="secondary-btn compact"
                      onClick={() => handleCopyText('code', snapshot.meta.code)}
                    >
                      {copiedKey === 'code' ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedKey === 'code' ? '已複製房號' : '複製房號'}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn compact"
                      onClick={() => handleCopyText('url', buildBattleRoomUrl(snapshot.meta.code))}
                    >
                      {copiedKey === 'url' ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedKey === 'url' ? '已複製連結' : '複製邀請連結'}</span>
                    </button>
                  </div>
                </div>
                <div className="battle-invite-qr">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="對戰房間 QR Code" />
                  ) : (
                    <div className="qr-placeholder">QR</div>
                  )}
                </div>
              </div>

              {/* 房主大廳微調列 */}
              {isHost && (
                <div className="battle-host-bar">
                  <button
                    type="button"
                    className={`choice-pill ${snapshot.meta.hostSpectator ? 'active' : ''}`}
                    onClick={() =>
                      myUid &&
                      toggleBattleHostSpectator(roomCode, myUid, !snapshot.meta.hostSpectator)
                    }
                  >
                    <Monitor size={13} />
                    <span>
                      {snapshot.meta.hostSpectator ? '主持投影中（不下場）' : '房主親自參戰'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${snapshot.meta.autoAdvance ? 'active' : ''}`}
                    onClick={() => updateBattleAutoAdvance(roomCode, !snapshot.meta.autoAdvance)}
                  >
                    <Timer size={13} />
                    <span>{snapshot.meta.autoAdvance ? '自動進下一題' : '手動控下一題'}</span>
                  </button>
                  {snapshot.meta.mode === 'team' && (
                    <button
                      type="button"
                      className="choice-pill"
                      onClick={() => rebalanceBattleTeams(roomCode, snapshot.players)}
                    >
                      <Shuffle size={13} />
                      <span>隨機平均分隊</span>
                    </button>
                  )}
                </div>
              )}

              {/* 參戰名單區 */}
              {snapshot.meta.mode === 'team' ? (
                <div className="battle-teams-lobby">
                  <div className="battle-team-col red">
                    <div className="battle-team-head">
                      <strong>🔴 紅刃隊（{teamStats.red.length} 人）</strong>
                      {myPlayer && !myPlayer.isSpectator && myPlayer.team !== 'red' && (
                        <button
                          type="button"
                          className="ghost-btn compact"
                          onClick={() => switchBattlePlayerTeam(roomCode, myPlayer.uid, 'red')}
                        >
                          加入紅隊
                        </button>
                      )}
                    </div>
                    <div className="battle-player-chips">
                      {teamStats.red.length === 0 ? (
                        <span className="battle-empty-slot">等待紅隊選手加入...</span>
                      ) : (
                        teamStats.red.map((p) => (
                          <div
                            key={p.uid}
                            className={`battle-player-pill ${p.online ? '' : 'offline'} ${
                              p.uid === myUid ? 'is-me' : ''
                            }`}
                          >
                            <span>{p.avatarEmoji}</span>
                            <span className="bp-name">{p.nickname}</span>
                            {p.uid === snapshot.meta.hostUid && <Crown size={12} className="icon-amber" />}
                            {p.ready && <CheckCircle2 size={13} className="icon-green" />}
                            {isHost && p.uid !== myUid && (
                              <button
                                type="button"
                                className="kick-mini-btn"
                                title="請離房間"
                                onClick={() => kickBattlePlayer(roomCode, p.uid)}
                              >
                                <UserMinus size={12} />
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="battle-team-col blue">
                    <div className="battle-team-head">
                      <strong>🔵 藍焰隊（{teamStats.blue.length} 人）</strong>
                      {myPlayer && !myPlayer.isSpectator && myPlayer.team !== 'blue' && (
                        <button
                          type="button"
                          className="ghost-btn compact"
                          onClick={() => switchBattlePlayerTeam(roomCode, myPlayer.uid, 'blue')}
                        >
                          加入藍隊
                        </button>
                      )}
                    </div>
                    <div className="battle-player-chips">
                      {teamStats.blue.length === 0 ? (
                        <span className="battle-empty-slot">等待藍隊選手加入...</span>
                      ) : (
                        teamStats.blue.map((p) => (
                          <div
                            key={p.uid}
                            className={`battle-player-pill ${p.online ? '' : 'offline'} ${
                              p.uid === myUid ? 'is-me' : ''
                            }`}
                          >
                            <span>{p.avatarEmoji}</span>
                            <span className="bp-name">{p.nickname}</span>
                            {p.uid === snapshot.meta.hostUid && <Crown size={12} className="icon-amber" />}
                            {p.ready && <CheckCircle2 size={13} className="icon-green" />}
                            {isHost && p.uid !== myUid && (
                              <button
                                type="button"
                                className="kick-mini-btn"
                                title="請離房間"
                                onClick={() => kickBattlePlayer(roomCode, p.uid)}
                              >
                                <UserMinus size={12} />
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="battle-roster-card">
                  <div className="battle-roster-head">
                    <strong>
                      參戰選手（{onlineContestants.length} / {snapshot.meta.maxPlayers}）
                    </strong>
                    {snapshot.meta.hostSpectator && (
                      <span className="battle-spectator-pill">
                        <Monitor size={12} /> 主持投影：{snapshot.meta.hostName}
                      </span>
                    )}
                  </div>
                  <div className="battle-player-chips">
                    {contestants.length === 0 ? (
                      <span className="battle-empty-slot">等待選手掃碼或輸入房號進場...</span>
                    ) : (
                      contestants.map((p) => (
                        <div
                          key={p.uid}
                          className={`battle-player-pill ${p.online ? '' : 'offline'} ${
                            p.uid === myUid ? 'is-me' : ''
                          }`}
                        >
                          <span>{p.avatarEmoji}</span>
                          <span className="bp-name">{p.nickname}</span>
                          {p.classId && <span className="bp-class">{p.classId}</span>}
                          {p.uid === snapshot.meta.hostUid && <Crown size={12} className="icon-amber" />}
                          {p.ready ? (
                            <CheckCircle2 size={13} className="icon-green" />
                          ) : (
                            <span className="bp-wait">候戰</span>
                          )}
                          {isHost && p.uid !== myUid && (
                            <button
                              type="button"
                              className="kick-mini-btn"
                              title="請離房間"
                              onClick={() => kickBattlePlayer(roomCode, p.uid)}
                            >
                              <UserMinus size={12} />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* 互動表情快捷列 */}
              <div className="battle-reaction-dock">
                <div className="battle-emoji-row">
                  {BATTLE_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      className="battle-emoji-btn"
                      disabled={reactionCooling}
                      onClick={() => handleSendReaction('emoji', em)}
                    >
                      {em}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`battle-phrase-toggle ${showPhraseBar ? 'active' : ''}`}
                    onClick={() => setShowPhraseBar((p) => !p)}
                  >
                    快捷語
                  </button>
                </div>
                {showPhraseBar && (
                  <div className="battle-phrase-row">
                    {BATTLE_PHRASES.map((ph) => (
                      <button
                        key={ph}
                        type="button"
                        className="battle-phrase-chip"
                        disabled={reactionCooling}
                        onClick={() => handleSendReaction('phrase', ph)}
                      >
                        {ph}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 大廳底部行動按鈕 */}
              <div className="battle-footer-actions">
                <button
                  type="button"
                  className="ghost-btn danger-ghost"
                  onClick={handleLeaveCurrentRoom}
                >
                  <LogOut size={15} />
                  <span>離開房間</span>
                </button>
                {isHost ? (
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={busy || onlineContestants.length === 0}
                    onClick={handleStartMatchClick}
                  >
                    <Play size={16} />
                    <span>
                      {busy
                        ? '發題開戰中...'
                        : `開始對戰（${onlineContestants.length} 人就位）`}
                    </span>
                  </button>
                ) : (
                  myPlayer && (
                    <button
                      type="button"
                      className={myPlayer.ready ? 'secondary-btn' : 'primary-btn'}
                      onClick={() => setBattlePlayerReady(roomCode, myPlayer.uid, !myPlayer.ready)}
                    >
                      <Check size={16} />
                      <span>{myPlayer.ready ? '已準備（等待房主開戰）' : '準備就緒！'}</span>
                    </button>
                  )
                )}
              </div>
            </div>
          ) : snapshot.state.phase === 'playing' || snapshot.state.phase === 'reveal' ? (
            /* ===== 對戰進行中 / 單題揭曉 ===== */
            <div className="battle-arena-stack">
              {canClaimHost && (
                <div className="battle-host-offline-banner">
                  <span>⚠️ 原房主暫時斷線，點右側接任主持可繼續換題！</span>
                  <button type="button" className="primary-btn compact" onClick={handleClaimHost}>
                    接任房主
                  </button>
                </div>
              )}

              {/* 頂部即時戰況 HUD */}
              <div className="battle-hud-card">
                <div className="battle-hud-top">
                  <span className="battle-q-counter">
                    第 <strong>{snapshot.state.qIndex + 1}</strong> / {snapshot.questions.length} 題
                    {currentQuestion && (
                      <span className="battle-q-kind-tag">
                        {battleKindLabel(currentQuestion.kind)}
                      </span>
                    )}
                  </span>

                  {snapshot.state.phase === 'playing' ? (
                    <span
                      className={`battle-timer-pill ${timeLeftMs <= 5000 ? 'urgent' : ''}`}
                    >
                      <Timer size={14} />
                      <span>{Math.ceil(timeLeftMs / 1000)}s</span>
                    </span>
                  ) : (
                    <span className="battle-reveal-pill">
                      {snapshot.meta.autoAdvance
                        ? `揭曉中・${revealRemainSec}s 後下一題`
                        : '本題揭曉（由房主控制下一題）'}
                    </span>
                  )}

                  <span className="battle-answered-pill">
                    已鎖定 {answeredOnlineCount}/{onlineContestants.length}
                  </span>
                </div>

                {/* 倒數進度條 */}
                {snapshot.state.phase === 'playing' && (
                  <div className="battle-timer-track">
                    <div
                      className={`battle-timer-fill ${timeLeftMs <= 5000 ? 'urgent' : ''}`}
                      style={{ width: `${timePct}%` }}
                    />
                  </div>
                )}

                {/* 1v1 雙人比分對決條 */}
                {snapshot.meta.mode === '1v1' && contestants.length >= 1 && (
                  <div className="battle-vs-bar">
                    {contestants.slice(0, 2).map((p, idx) => {
                      const answered = Boolean(currentQAnswers[p.uid]);
                      return (
                        <div
                          key={p.uid}
                          className={`battle-vs-slot ${idx === 1 ? 'right' : ''} ${
                            p.uid === myUid ? 'is-me' : ''
                          }`}
                        >
                          <span className="vs-emoji">{p.avatarEmoji}</span>
                          <div className="vs-info">
                            <div className="vs-name-row">
                              <strong>{p.nickname}</strong>
                              {p.combo >= 2 && (
                                <span className="vs-combo">
                                  <Flame size={11} />
                                  {p.combo}
                                </span>
                              )}
                            </div>
                            <div className="vs-score-row">
                              <span className="vs-score">{p.score} 分</span>
                              <span className={`vs-state ${answered ? 'locked' : ''}`}>
                                {answered ? '✅ 已鎖定' : '⏳ 思考中'}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 紅藍分隊拔河條 */}
                {snapshot.meta.mode === 'team' && (
                  <div className="battle-team-tug">
                    <div className="tug-labels">
                      <span className="tug-red">
                        🔴 紅刃均分 <strong>{teamStats.redAvg}</strong>（總 {teamStats.redTotal}）
                      </span>
                      <span className="tug-blue">
                        （總 {teamStats.blueTotal}）<strong>{teamStats.blueAvg}</strong> 藍焰均分 🔵
                      </span>
                    </div>
                    <div className="tug-track">
                      <div
                        className="tug-fill-red"
                        style={{
                          width: `${
                            teamStats.redAvg + teamStats.blueAvg > 0
                              ? Math.max(
                                  10,
                                  Math.min(
                                    90,
                                    (teamStats.redAvg /
                                      (teamStats.redAvg + teamStats.blueAvg)) *
                                      100
                                  )
                                )
                              : 50
                          }%`
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* 多人混戰個人狀態條 */}
                {snapshot.meta.mode === 'ffa' && myPlayer && !myPlayer.isSpectator && (
                  <div className="battle-ffa-me-strip">
                    <span>
                      目前積分：<strong>{myPlayer.score}</strong> 分
                    </span>
                    <span>
                      連擊：<strong>{myPlayer.combo}</strong> 🔥
                    </span>
                    <span>
                      目前名次：
                      <strong>
                        第 {Math.max(1, rankedContestants.findIndex((p) => p.uid === myUid) + 1)}{' '}
                        名
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {/* 題目主卡 */}
              {currentQuestion && (
                <div className="battle-question-card">
                  <div className="bq-meta-line">
                    <span>
                      {BOOKS_BY_ID[currentQuestion.concept.bookId as ReadyBookId]?.shortTitle ??
                        currentQuestion.concept.book}
                      ・U{String(currentQuestion.concept.unitNumber).padStart(2, '0')}・
                      {currentQuestion.concept.category}
                    </span>
                    <span className="bq-cid">{currentQuestion.concept.id}</span>
                  </div>

                  <div className="bq-prompt">
                    {currentQuestion.kind === 'cloze' ? (
                      renderClozePrompt(currentQuestion.prompt)
                    ) : (
                      <MathText text={currentQuestion.prompt} />
                    )}
                  </div>

                  {currentQuestion.formulaHint && (
                    <div className="bq-formula-hint">
                      <MathFormula latex={currentQuestion.formulaHint} displayMode />
                    </div>
                  )}

                  {/* 選項區 */}
                  <div className="battle-options-list">
                    {currentQuestion.options.map((opt, idx) => {
                      const isReveal = snapshot.state.phase === 'reveal';
                      const isCorrectOpt = idx === currentQuestion.correctIndex;
                      const isPicked = myCurrentAnswer?.o === idx;
                      const dist = optionDist[idx] ?? { count: 0, pct: 0 };

                      let stateCls = '';
                      if (isReveal) {
                        if (isCorrectOpt) stateCls = 'correct';
                        else if (isPicked) stateCls = 'wrong';
                        else stateCls = 'dimmed';
                      } else if (isPicked) {
                        stateCls = myCurrentAnswer?.ok ? 'correct' : 'wrong';
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          className={`battle-option-btn ${stateCls}`}
                          disabled={
                            isReveal ||
                            isMySpectator ||
                            Boolean(myCurrentAnswer) ||
                            submittingAnswer
                          }
                          onClick={() => handleSelectOption(idx)}
                        >
                          {isReveal && (
                            <span
                              className={`bo-dist-bg ${isCorrectOpt ? 'correct' : ''}`}
                              style={{ width: `${dist.pct}%` }}
                            />
                          )}
                          <span className="bo-letter">{OPTION_LETTERS[idx] ?? idx + 1}</span>
                          <span className="bo-text">
                            <MathText text={opt} />
                          </span>
                          {isReveal && (
                            <span className="bo-dist-label">
                              {dist.count} 人（{dist.pct}%）
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* 自己送出答案後的即時回饋條（尚未進入全體揭曉時） */}
                  {snapshot.state.phase === 'playing' && myCurrentAnswer && !isMySpectator && (
                    <div
                      className={`battle-lock-banner ${myCurrentAnswer.ok ? 'ok' : 'fail'}`}
                    >
                      {myCurrentAnswer.ok ? (
                        <>
                          <CheckCircle2 size={16} />
                          <span>
                            答對得分！本題 <strong>+{myCurrentAnswer.pts} 分</strong>（耗時{' '}
                            {(myCurrentAnswer.ms / 1000).toFixed(1)}s），等待其他選手鎖定...
                          </span>
                        </>
                      ) : (
                        <>
                          <XCircle size={16} />
                          <span>踩到高頻陷阱！本題 +0 分，等待揭曉正解與詳解...</span>
                        </>
                      )}
                    </div>
                  )}

                  {/* 老師主持投影模式：答題中可提前揭曉 */}
                  {snapshot.state.phase === 'playing' && isHost && isMySpectator && (
                    <div className="battle-host-controls">
                      <span className="bhc-hint">
                        <Monitor size={14} /> 主持投影中（已作答 {answeredOnlineCount} /{' '}
                        {onlineContestants.length} 人）
                      </span>
                      <button
                        type="button"
                        className="secondary-btn compact"
                        onClick={() => revealBattleQuestion(roomCode, snapshot.state.qIndex)}
                      >
                        提前揭曉本題
                      </button>
                    </div>
                  )}

                  {/* 揭曉階段：正解詳解＋即時前 5 名＋房主下一題鈕 */}
                  {snapshot.state.phase === 'reveal' && (
                    <div className="battle-reveal-box">
                      <div className="brb-explain">
                        <strong>
                          <Shield size={14} /> 正解詳解：
                        </strong>
                        <MathText text={currentQuestion.explanation} />
                      </div>

                      {rankedContestants.length > 0 && (
                        <div className="brb-mini-board">
                          <div className="brb-board-title">
                            <Trophy size={13} /> 即時積分榜（Top 5）
                          </div>
                          <div className="brb-board-rows">
                            {rankedContestants.slice(0, 5).map((p, rIdx) => {
                              const qAns = currentQAnswers[p.uid];
                              return (
                                <div
                                  key={p.uid}
                                  className={`brb-row ${p.uid === myUid ? 'is-me' : ''}`}
                                >
                                  <span className="brb-rank">#{rIdx + 1}</span>
                                  <span>{p.avatarEmoji}</span>
                                  <span className="brb-name">
                                    {p.nickname}
                                    {snapshot.meta.mode === 'team' && (
                                      <em className={`team-dot ${p.team}`}>
                                        {p.team === 'red' ? '紅' : '藍'}
                                      </em>
                                    )}
                                  </span>
                                  <span className={`brb-delta ${qAns?.ok ? 'ok' : 'miss'}`}>
                                    {qAns?.ok ? `+${qAns.pts}` : '+0'}
                                  </span>
                                  <strong className="brb-total">{p.score}</strong>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {isHost && (
                        <div className="brb-next-bar">
                          <button
                            type="button"
                            className="primary-btn full-width"
                            onClick={() =>
                              advanceBattleQuestion(
                                roomCode,
                                snapshot.state.qIndex + 1,
                                snapshot.questions.length
                              )
                            }
                          >
                            <span>
                              {snapshot.state.qIndex + 1 >= snapshot.questions.length
                                ? '查看最終戰報 🏆'
                                : '進入下一題'}
                            </span>
                            <ArrowRight size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 搶答空檔／揭曉時互動表情列 */}
              {(snapshot.state.phase === 'reveal' || Boolean(myCurrentAnswer) || isMySpectator) && (
                <div className="battle-reaction-dock compact">
                  <div className="battle-emoji-row">
                    {BATTLE_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        className="battle-emoji-btn"
                        disabled={reactionCooling}
                        onClick={() => handleSendReaction('emoji', em)}
                      >
                        {em}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`battle-phrase-toggle ${showPhraseBar ? 'active' : ''}`}
                      onClick={() => setShowPhraseBar((p) => !p)}
                    >
                      快捷語
                    </button>
                  </div>
                  {showPhraseBar && (
                    <div className="battle-phrase-row">
                      {BATTLE_PHRASES.map((ph) => (
                        <button
                          key={ph}
                          type="button"
                          className="battle-phrase-chip"
                          disabled={reactionCooling}
                          onClick={() => handleSendReaction('phrase', ph)}
                        >
                          {ph}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ===== 戰局結算畫面（finished） ===== */
            <div className="battle-summary-stack">
              {/* 勝負頭條 */}
              <div className="battle-winner-banner">
                <Trophy size={30} className="icon-amber" />
                {snapshot.meta.mode === 'team' ? (
                  <>
                    <h4>
                      {teamStats.redAvg > teamStats.blueAvg
                        ? '🔴 紅刃隊 獲勝！'
                        : teamStats.blueAvg > teamStats.redAvg
                          ? '🔵 藍焰隊 獲勝！'
                          : '⚔️ 紅藍勢均力敵・平手！'}
                    </h4>
                    <p>
                      紅隊均分 <strong>{teamStats.redAvg}</strong>（總 {teamStats.redTotal}） vs
                      藍隊均分 <strong>{teamStats.blueAvg}</strong>（總 {teamStats.blueTotal}）
                    </p>
                  </>
                ) : rankedContestants.length === 0 ? (
                  <h4>對戰結束</h4>
                ) : (
                  <>
                    <h4>
                      {rankedContestants[0].avatarEmoji} {rankedContestants[0].nickname} 奪下本局冠軍！
                    </h4>
                    <p>
                      冠軍積分 <strong>{rankedContestants[0].score}</strong> 分・答對{' '}
                      {rankedContestants[0].correctCount}/{snapshot.questions.length} 題・最高連擊{' '}
                      {rankedContestants[0].maxCombo}
                    </p>
                  </>
                )}
              </div>

              {/* F13 排位賽 Elo 積分結算卡 */}
              {snapshot.meta.isRanked && lastEloDelta && (
                <div
                  className={`ranked-elo-delta-card ${
                    lastEloDelta.delta >= 0 ? 'up' : 'down'
                  }`}
                >
                  <div className="redc-head">
                    <Crown size={18} />
                    <strong>
                      {lastEloDelta.promoted
                        ? `🎉 恭喜晉級「${getRankTierMeta(lastEloDelta.nextTier).label}」！`
                        : '🏆 排位賽 Elo 積分結算'}
                    </strong>
                  </div>
                  <div className="redc-nums">
                    <span>
                      {getRankTierMeta(lastEloDelta.nextTier).emoji}{' '}
                      {getRankTierMeta(lastEloDelta.nextTier).label}
                    </span>
                    <strong>
                      {lastEloDelta.prevElo} → {lastEloDelta.nextElo} 分（
                      {lastEloDelta.delta >= 0 ? `+${lastEloDelta.delta}` : lastEloDelta.delta}）
                    </strong>
                  </div>
                  {(lastEloDelta.accuracyBonus > 0 || lastEloDelta.streakBonus > 0) && (
                    <div className="redc-breakdown">
                      <span className="redc-chip">
                        基礎{' '}
                        {lastEloDelta.baseDelta >= 0
                          ? `+${lastEloDelta.baseDelta}`
                          : lastEloDelta.baseDelta}
                      </span>
                      {lastEloDelta.accuracyBonus > 0 && (
                        <span className="redc-chip bonus">
                          🎯 {lastEloDelta.accuracyPct ?? 0}% 高答對率 +
                          {lastEloDelta.accuracyBonus}
                        </span>
                      )}
                      {lastEloDelta.streakBonus > 0 && (
                        <span className="redc-chip streak">
                          🔥 {lastEloDelta.winStreak} 連勝 +{lastEloDelta.streakBonus}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 紅藍隊內 MVP 雙卡 */}
              {snapshot.meta.mode === 'team' && (teamStats.redMvp || teamStats.blueMvp) && (
                <div className="battle-mvp-grid">
                  {teamStats.redMvp && (
                    <div className="battle-mvp-card red">
                      <span className="mvp-badge">🔴 紅隊 MVP</span>
                      <strong>
                        {teamStats.redMvp.avatarEmoji} {teamStats.redMvp.nickname}
                      </strong>
                      <span>
                        {teamStats.redMvp.score} 分・答對 {teamStats.redMvp.correctCount} 題
                      </span>
                    </div>
                  )}
                  {teamStats.blueMvp && (
                    <div className="battle-mvp-card blue">
                      <span className="mvp-badge">🔵 藍隊 MVP</span>
                      <strong>
                        {teamStats.blueMvp.avatarEmoji} {teamStats.blueMvp.nickname}
                      </strong>
                      <span>
                        {teamStats.blueMvp.score} 分・答對 {teamStats.blueMvp.correctCount} 題
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* 完整結算排行榜 */}
              <div className="battle-final-board">
                <div className="bfb-head">
                  <Award size={15} />
                  <strong>本局最終戰報（{rankedContestants.length} 位參賽者）</strong>
                </div>
                <div className="bfb-rows">
                  {rankedContestants.map((p, idx) => (
                    <div
                      key={p.uid}
                      className={`bfb-row ${idx < 3 ? `rank-${idx + 1}` : ''} ${
                        p.uid === myUid ? 'is-me' : ''
                      }`}
                    >
                      <span className="bfb-rank">
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                      </span>
                      <span className="bfb-avatar">{p.avatarEmoji}</span>
                      <div className="bfb-name-col">
                        <strong>
                          {p.nickname}
                          {p.uid === myUid && <em className="me-tag">你</em>}
                          {snapshot.meta.mode === 'team' && (
                            <em className={`team-dot ${p.team}`}>
                              {p.team === 'red' ? '紅' : '藍'}
                            </em>
                          )}
                        </strong>
                        <span>
                          答對 {p.correctCount}/{snapshot.questions.length} 題・最高連擊{' '}
                          {p.maxCombo}
                        </span>
                      </div>
                      <div className="bfb-right-group">
                        <strong className="bfb-score">{p.score} 分</strong>
                        {p.uid !== myUid && (
                          <button
                            type="button"
                            className="lb-micro-btn"
                            onClick={() => {
                              setBattleReportTarget(p);
                              setBattleReportReason('suspected_cheating');
                              setBattleReportNote('');
                            }}
                            title="檢舉此玩家（異常秒答／不雅暱稱）"
                          >
                            <Flag size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {battleReportTarget && (
                <div className="lb-mod-panel">
                  <div className="lb-mod-head">
                    <strong>
                      <Flag size={14} className="icon-danger" /> 檢舉對手「{battleReportTarget.nickname}」
                    </strong>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => setBattleReportTarget(null)}
                    >
                      取消
                    </button>
                  </div>
                  <div className="export-scope-pills">
                    {(
                      ['suspected_cheating', 'inappropriate_nickname', 'other'] as ModerationReportReason[]
                    ).map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`choice-pill ${battleReportReason === r ? 'active' : ''}`}
                        onClick={() => setBattleReportReason(r)}
                      >
                        {REPORT_REASON_LABELS[r]}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    className="export-text-input"
                    maxLength={120}
                    value={battleReportNote}
                    onChange={(e) => setBattleReportNote(e.target.value)}
                    placeholder="選填補充說明..."
                  />
                  <button
                    type="button"
                    className="primary-btn compact full-width"
                    disabled={battleReportBusy}
                    onClick={() => void handleSubmitBattleReport()}
                  >
                    {battleReportBusy ? '送出中...' : '送出檢舉至教師後台'}
                  </button>
                </div>
              )}

              {/* 結算互動表情 */}
              <div className="battle-reaction-dock compact">
                <div className="battle-emoji-row">
                  {BATTLE_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      className="battle-emoji-btn"
                      disabled={reactionCooling}
                      onClick={() => handleSendReaction('emoji', em)}
                    >
                      {em}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`battle-phrase-toggle ${showPhraseBar ? 'active' : ''}`}
                    onClick={() => setShowPhraseBar((p) => !p)}
                  >
                    快捷語
                  </button>
                </div>
                {showPhraseBar && (
                  <div className="battle-phrase-row">
                    {BATTLE_PHRASES.map((ph) => (
                      <button
                        key={ph}
                        type="button"
                        className="battle-phrase-chip"
                        disabled={reactionCooling}
                        onClick={() => handleSendReaction('phrase', ph)}
                      >
                        {ph}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 逐題詳解回顧（已自動寫入個人錯題本） */}
              <div className="battle-review-block">
                <button
                  type="button"
                  className="secondary-btn full-width"
                  onClick={() => setShowReviewList((v) => !v)}
                >
                  {showReviewList ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  <span>
                    {showReviewList
                      ? '收合本局逐題詳解'
                      : `展開逐題詳解回顧（共 ${builtQuestions.length} 題，錯題已自動收進錯題本）`}
                  </span>
                </button>
                {showReviewList && (
                  <div className="battle-review-list">
                    {builtQuestions.map((q, idx) => {
                      const myRec = myUid ? snapshot.answers?.[String(idx)]?.[myUid] : undefined;
                      const ok = Boolean(myRec?.ok);
                      return (
                        <div
                          key={idx}
                          className={`battle-review-item ${
                            isMySpectator ? '' : ok ? 'ok' : 'miss'
                          }`}
                        >
                          <div className="bri-head">
                            <span>
                              Q{idx + 1}・{q.concept.id}・{battleKindLabel(q.kind)}
                            </span>
                            {!isMySpectator && (
                              <strong>{ok ? `✅ +${myRec?.pts ?? 0}` : '❌ 答錯／超時'}</strong>
                            )}
                          </div>
                          <div className="bri-prompt">
                            {q.kind === 'cloze' ? (
                              renderClozePrompt(q.prompt)
                            ) : (
                              <MathText text={q.prompt} />
                            )}
                          </div>
                          <div className="bri-ans">
                            正解：<MathText text={q.correctAnswer} />
                          </div>
                          <div className="bri-exp">
                            <MathText text={q.explanation} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 底部再戰／回大廳／離開 */}
              <div className="battle-footer-actions">
                <button
                  type="button"
                  className="ghost-btn danger-ghost"
                  onClick={handleLeaveCurrentRoom}
                >
                  <LogOut size={15} />
                  <span>離開房間</span>
                </button>
                {isHost ? (
                  <div className="battle-host-end-btns">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() =>
                        returnBattleToLobby(
                          roomCode,
                          snapshot.players,
                          snapshot.meta.roundNo ?? 1
                        )
                      }
                    >
                      <RotateCcw size={15} />
                      <span>回大廳調隊</span>
                    </button>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={busy}
                      onClick={handleRematchClick}
                    >
                      <Zap size={16} />
                      <span>原房再戰一局！</span>
                    </button>
                  </div>
                ) : (
                  <span className="battle-wait-host-note">
                    等待房主開啟下一局，或可先離開房間
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
