import { ModerationReportReason } from '../types';

/**
 * F13 校園友善暱稱過濾表（過濾常見不雅粗口、人身攻擊與不當詞彙）
 * 過濾比對前會先正規化：轉小寫、移除空白與常見干擾符號。
 */
const BLOCKED_NICKNAME_TERMS: string[] = [
  // 中文不雅／人身攻擊
  '你媽',
  '妳媽',
  '他媽',
  '她媽',
  '操你',
  '草泥馬',
  '幹你',
  '幹林',
  '林娘',
  '靠北',
  '靠腰',
  '機掰',
  '雞掰',
  '雞巴',
  '懶覺',
  '覽叫',
  '屄',
  '傻逼',
  '煞筆',
  '智障',
  '白痴',
  '白癡',
  '腦殘',
  '低能',
  '北七',
  '王八蛋',
  '賤人',
  '婊子',
  '死全家',
  '去死',
  '色情',
  '約炮',
  '約砲',
  '口交',
  '性交',
  '自慰',
  // 英文常見粗口
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'dick',
  'pussy',
  'cock',
  'cunt',
  'whore',
  'slut',
  'nigger',
  'faggot',
  'retard',
  'porn',
  'hentai',
  'nmsl',
  'cnm',
  'sb'
];

function normalizeForCheck(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\-_.,!！?？~～@#$%^&*()+=\[\]{}|\\/:;"'<>`·•。，、]/g, '');
}

export interface NicknameValidationResult {
  valid: boolean;
  cleaned: string;
  reason?: string;
}

/** 驗證並清理暱稱（長度 1–16 字、排除不雅詞彙） */
export function validateNickname(raw: string): NicknameValidationResult {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 16);
  if (!cleaned) {
    return { valid: false, cleaned: '', reason: '請輸入至少 1 個字的匿名暱稱。' };
  }

  const normalized = normalizeForCheck(cleaned);
  for (const term of BLOCKED_NICKNAME_TERMS) {
    // 過短的兩字英文詞（如 sb）僅在完整相等或非單純數學詞時阻擋
    if (term.length <= 2 && /^[a-z]+$/.test(term)) {
      if (normalized === term) {
        return {
          valid: false,
          cleaned,
          reason: '此暱稱包含不適合校園排行榜的字眼，請換一個友善的匿名代號！'
        };
      }
      continue;
    }
    if (normalized.includes(term)) {
      return {
        valid: false,
        cleaned,
        reason: '此暱稱包含不適合校園排行榜的字眼，請換一個友善的匿名代號！'
      };
    }
  }

  return { valid: true, cleaned };
}

export const REPORT_REASON_LABELS: Record<ModerationReportReason, string> = {
  inappropriate_nickname: '不雅／不當暱稱',
  suspected_cheating: '異常秒答／疑似作弊',
  other: '其他違規行為'
};
