import { RankTierId } from '../types';

export interface RankTierMeta {
  id: RankTierId;
  label: string;
  shortLabel: string;
  emoji: string;
  minElo: number;
  nextMinElo: number | null;
  colorClass: string;
}

export const RANK_TIERS: RankTierMeta[] = [
  {
    id: 'apprentice',
    label: '見習死神',
    shortLabel: '見習',
    emoji: '🌑',
    minElo: 800,
    nextMinElo: 1050,
    colorClass: 'tier-apprentice'
  },
  {
    id: 'bronze',
    label: '青銅收割者',
    shortLabel: '青銅',
    emoji: '🥉',
    minElo: 1050,
    nextMinElo: 1200,
    colorClass: 'tier-bronze'
  },
  {
    id: 'silver',
    label: '白銀收割者',
    shortLabel: '白銀',
    emoji: '🥈',
    minElo: 1200,
    nextMinElo: 1400,
    colorClass: 'tier-silver'
  },
  {
    id: 'gold',
    label: '黃金收割者',
    shortLabel: '黃金',
    emoji: '🥇',
    minElo: 1400,
    nextMinElo: 1600,
    colorClass: 'tier-gold'
  },
  {
    id: 'reaper',
    label: '死神段位',
    shortLabel: '死神',
    emoji: '💀',
    minElo: 1600,
    nextMinElo: null,
    colorClass: 'tier-reaper'
  }
];

export const RANK_TIER_BY_ID: Record<RankTierId, RankTierMeta> = {
  apprentice: RANK_TIERS[0],
  bronze: RANK_TIERS[1],
  silver: RANK_TIERS[2],
  gold: RANK_TIERS[3],
  reaper: RANK_TIERS[4]
};

export const INITIAL_ELO = 1000;
export const MIN_ELO_FLOOR = 800;

/** 取得目前賽季代號（依年份與季度，如 2026-S4） */
export function getCurrentSeasonId(date: Date = new Date()): string {
  const year = date.getFullYear();
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `${year}-S${quarter}`;
}

/** 依 Elo 積分判定對應段位 */
export function eloToRankTier(elo: number): RankTierId {
  if (elo >= 1600) return 'reaper';
  if (elo >= 1400) return 'gold';
  if (elo >= 1200) return 'silver';
  if (elo >= 1050) return 'bronze';
  return 'apprentice';
}

export function getRankTierMeta(tierOrElo: RankTierId | number): RankTierMeta {
  if (typeof tierOrElo === 'number') {
    return RANK_TIER_BY_ID[eloToRankTier(tierOrElo)];
  }
  return RANK_TIER_BY_ID[tierOrElo] ?? RANK_TIERS[0];
}

export interface EloDeltaResult {
  prevElo: number;
  nextElo: number;
  delta: number;
  prevTier: RankTierId;
  nextTier: RankTierId;
  promoted: boolean;
  demoted: boolean;
}

/**
 * 輕量 Elo 排位積分計算（K = 32）：
 * - 勝利保底至少 +8 分，落敗於 900 分以下扣分減半並保底 800 分，讓學生有持續爬分動力
 */
export function computeRankedEloDelta(params: {
  myElo: number;
  opponentElo: number;
  outcome: 'win' | 'draw' | 'loss';
}): EloDeltaResult {
  const prevElo = Math.max(MIN_ELO_FLOOR, Math.round(params.myElo || INITIAL_ELO));
  const oppElo = Math.max(MIN_ELO_FLOOR, Math.round(params.opponentElo || INITIAL_ELO));
  const expected = 1 / (1 + Math.pow(10, (oppElo - prevElo) / 400));
  const score = params.outcome === 'win' ? 1 : params.outcome === 'draw' ? 0.5 : 0;

  let rawDelta = Math.round(32 * (score - expected));
  if (params.outcome === 'win') {
    rawDelta = Math.max(8, rawDelta);
  } else if (params.outcome === 'loss') {
    if (prevElo < 920) {
      rawDelta = Math.round(rawDelta * 0.5);
    }
    rawDelta = Math.min(-4, rawDelta);
  }

  const nextElo = Math.max(MIN_ELO_FLOOR, prevElo + rawDelta);
  const actualDelta = nextElo - prevElo;
  const prevTier = eloToRankTier(prevElo);
  const nextTier = eloToRankTier(nextElo);
  const tierOrder: RankTierId[] = ['apprentice', 'bronze', 'silver', 'gold', 'reaper'];
  const promoted = tierOrder.indexOf(nextTier) > tierOrder.indexOf(prevTier);
  const demoted = tierOrder.indexOf(nextTier) < tierOrder.indexOf(prevTier);

  return {
    prevElo,
    nextElo,
    delta: actualDelta,
    prevTier,
    nextTier,
    promoted,
    demoted
  };
}
