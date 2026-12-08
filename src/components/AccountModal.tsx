import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Flame,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  X
} from 'lucide-react';
import { UseCloudSyncResult } from '../hooks/useCloudSync';
import { AVATAR_EMOJIS } from '../firebase/helpers';
import { validateNickname } from '../utils/moderation';
import { getRankTierMeta, INITIAL_ELO } from '../utils/rankedElo';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  cloud: UseCloudSyncResult;
  onOpenBackup: () => void;
  onOpenTeacherDashboard: () => void;
  onOpenLeaderboard: () => void;
}

const RANK_TIER_LABELS: Record<string, string> = {
  apprentice: '見習衝刺者',
  bronze: '青銅速算師',
  silver: '白銀速算師',
  gold: '黃金速算師',
  reaper: '極速宗師'
};

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  cloud,
  onOpenBackup,
  onOpenTeacherDashboard,
  onOpenLeaderboard
}) => {
  const [nickname, setNickname] = useState('');
  const [avatarEmoji, setAvatarEmoji] = useState<string>(AVATAR_EMOJIS[0]);
  const [showOnLeaderboard, setShowOnLeaderboard] = useState(false);
  const [savingPref, setSavingPref] = useState(false);
  const [prefSavedNotice, setPrefSavedNotice] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (cloud.profile) {
      setNickname(cloud.profile.nickname);
      setAvatarEmoji(cloud.profile.avatarEmoji || AVATAR_EMOJIS[0]);
      setShowOnLeaderboard(cloud.profile.showOnLeaderboard);
      setPrefSavedNotice(null);
    }
  }, [cloud.profile, open]);

  if (!open) return null;

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // 忽略剪貼簿權限失敗
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefSavedNotice(null);
    if (!cloud.profile?.moderation.nicknameLocked) {
      const check = validateNickname(nickname);
      if (!check.valid) {
        setPrefSavedNotice(`⚠️ ${check.reason ?? '請換一個友善的匿名暱稱。'}`);
        return;
      }
    }
    setSavingPref(true);
    const ok = await cloud.savePreferences({
      nickname,
      avatarEmoji,
      showOnLeaderboard
    });
    setSavingPref(false);
    if (ok) {
      setPrefSavedNotice('已儲存暱稱與排行榜偏好，並同步至雲端！');
    }
  };

  const formatSyncTime = (iso: string | null) => {
    if (!iso) return '尚未同步';
    try {
      return new Date(iso).toLocaleTimeString('zh-TW', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    } catch {
      return '剛剛';
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet account-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              {cloud.configured ? (
                <Cloud size={19} className="icon-indigo" />
              ) : (
                <CloudOff size={19} className="icon-muted" />
              )}
              <h3>帳號與雲端同步</h3>
            </div>
            <p className="modal-sub">
              {!cloud.configured
                ? '本機離線模式運行中・免登入即可完整使用'
                : cloud.user
                  ? '已連線雲端，進度與排行統計自動跨裝置同步'
                  : 'Google 登入後自動合併本機進度並支援自動歸班'}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="關閉帳號視窗">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* 1. 未填入 Firebase Config 的優雅降級畫面 */}
          {!cloud.configured && (
            <div className="cloud-section-stack">
              <div className="cloud-info-box">
                <div className="cloud-info-head">
                  <CloudOff size={16} />
                  <strong>雲端同步尚未啟用（本機離線模式）</strong>
                </div>
                <p>
                  目前網站以純本機模式運行，所有精熟進度、星號收藏與個人筆記皆安全存在你的瀏覽器中。待管理員填入 Firebase 設定檔（詳見專案內 <code>FIREBASE_SETUP.md</code>）後，此處將自動開啟 Google 登入、跨裝置同步、全班答對率統計與排行榜資料累積。
                </p>
              </div>

              <div className="future-feature-grid">
                <div className="future-feature-card">
                  <div className="future-feature-head">
                    <Trophy size={15} className="icon-amber" />
                    <strong>排行榜欄位已預留（F11）</strong>
                  </div>
                  <p>已預先規劃週榜、最高連擊、總精熟數與匿名暱稱資料結構，啟用雲端即可自動累積。</p>
                </div>
                <div className="future-feature-card">
                  <div className="future-feature-head">
                    <Swords size={15} className="icon-red" />
                    <strong>對戰與段位欄位已預留（F12／F13）</strong>
                  </div>
                  <p>使用者雲端檔已內建對戰勝場、Elo 積分與段位結構，日後擴充零遷移。</p>
                </div>
              </div>

              <button
                type="button"
                className="secondary-btn full-width"
                onClick={() => {
                  onClose();
                  onOpenBackup();
                }}
              >
                <Save size={16} />
                <span>使用本機 JSON 備份／還原</span>
              </button>
            </div>
          )}

          {/* 2. 已設定 Firebase 但尚未登入 */}
          {cloud.configured && !cloud.user && (
            <div className="cloud-section-stack">
              {cloud.inAppWarning && (
                <div className="inapp-warning-box">
                  <div className="inapp-warning-head">
                    <AlertTriangle size={16} />
                    <strong>請改用外部瀏覽器登入</strong>
                  </div>
                  <p>{cloud.inAppWarning}</p>
                  <button
                    type="button"
                    className="secondary-btn compact"
                    onClick={handleCopyCurrentUrl}
                  >
                    {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedUrl ? '已複製網址！請貼到 Chrome / Safari' : '複製本頁網址'}</span>
                  </button>
                </div>
              )}

              {cloud.errorMessage && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{cloud.errorMessage}</span>
                </div>
              )}

              <div className="cloud-benefit-list">
                <div className="cloud-benefit-item">
                  <Cloud size={15} className="icon-indigo" />
                  <span>手機／電腦跨裝置無損合併本機學習進度、星號與筆記</span>
                </div>
                <div className="cloud-benefit-item">
                  <UserCheck size={15} className="icon-green" />
                  <span>名冊內同學登入自動歸班，名冊外帳號同樣完整保存個人進度</span>
                </div>
                <div className="cloud-benefit-item">
                  <Trophy size={15} className="icon-amber" />
                  <span>自動累積週答對、最高連擊與總精熟數據，為排行榜做好準備</span>
                </div>
              </div>

              <button
                type="button"
                className="primary-btn full-width large"
                disabled={Boolean(cloud.inAppWarning) || cloud.signingIn}
                onClick={() => cloud.signInWithGoogle()}
              >
                <LogIn size={17} />
                <span>{cloud.signingIn ? '開啟 Google 登入視窗中...' : '使用 Google 帳號登入'}</span>
              </button>

              <p className="cloud-privacy-note">
                <ShieldCheck size={14} />
                <span>
                  免登入仍可正常使用本 App；登入僅儲存學習統計與自訂匿名暱稱，絕不公開真實姓名與個人筆記。
                </span>
              </p>
            </div>
          )}

          {/* 3. 已登入狀態 */}
          {cloud.configured && cloud.user && (
            <div className="cloud-section-stack">
              {cloud.errorMessage && (
                <div className="cloud-error-box">
                  <AlertTriangle size={15} />
                  <span>{cloud.errorMessage}</span>
                </div>
              )}

              {/* 使用者身份與歸班狀態卡片 */}
              <div className="profile-summary-card">
                <div className="profile-avatar-badge">
                  {cloud.profile?.avatarEmoji || AVATAR_EMOJIS[0]}
                </div>
                <div className="profile-identity">
                  <div className="profile-name-row">
                    <strong>{cloud.profile?.nickname || '載入中...'}</strong>
                    {cloud.isTeacher && <span className="role-pill teacher">教師權限</span>}
                    {cloud.profile?.classId ? (
                      <span className="role-pill class-tag">
                        {cloud.profile.classId}
                        {cloud.profile.seatNo ? `・${cloud.profile.seatNo} 號` : ''}
                      </span>
                    ) : (
                      <span className="role-pill guest">一般會員</span>
                    )}
                  </div>
                  <div className="profile-email">{cloud.user.email}</div>
                  <div className="profile-sync-row">
                    <span className={`sync-dot ${cloud.syncState}`} />
                    <span>
                      {cloud.syncState === 'syncing'
                        ? '正在同步至雲端...'
                        : cloud.syncState === 'error'
                          ? '同步異常（已保留本機進度）'
                          : `已同步・${formatSyncTime(cloud.lastSyncedAt)}`}
                    </span>
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => cloud.syncNow()}
                      disabled={cloud.syncState === 'syncing'}
                    >
                      <RefreshCw size={12} />
                      <span>立即同步</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* 教師專屬後台入口 */}
              {cloud.isTeacher && (
                <button
                  type="button"
                  className="primary-btn full-width"
                  onClick={() => {
                    onClose();
                    onOpenTeacherDashboard();
                  }}
                >
                  <BarChart3 size={17} />
                  <span>開啟教師後台（全班答對率統計＋名冊歸班）</span>
                </button>
              )}

              {/* 個人數據摘要（對齊 F11 排行榜指標＋F07 連勝預留） */}
              {cloud.profile && (
                <div className="cloud-stats-grid">
                  <div className="cloud-stat-tile">
                    <span className="cst-label">本週答對（{cloud.profile.stats.weekKey}）</span>
                    <strong className="cst-value">{cloud.profile.stats.weeklyCorrect} 題</strong>
                  </div>
                  <div className="cloud-stat-tile">
                    <span className="cst-label">歷史最高連擊</span>
                    <strong className="cst-value">
                      <Flame size={14} className="icon-amber" /> {cloud.profile.stats.maxCombo}
                    </strong>
                  </div>
                  <div className="cloud-stat-tile">
                    <span className="cst-label">已精熟總觀念</span>
                    <strong className="cst-value">{cloud.profile.stats.masteredCount} 則</strong>
                  </div>
                  <div className="cloud-stat-tile">
                    <span className="cst-label">連續學習</span>
                    <strong className="cst-value">{cloud.profile.stats.streakDays} 天</strong>
                  </div>
                  {(() => {
                    const elo = cloud.profile.competitive?.eloRating ?? INITIAL_ELO;
                    const tier = getRankTierMeta(elo);
                    return (
                      <div className="cloud-stat-tile span-2">
                        <span className="cst-label">
                          賽季排位段位（{cloud.profile.competitive?.seasonId || 'S1'}）
                        </span>
                        <strong className="cst-value">
                          {tier.emoji} {tier.label}・{elo} 分
                          <small className="cst-sub">
                            （{cloud.profile.competitive?.battleWins ?? 0} 勝 /{' '}
                            {cloud.profile.competitive?.battlePlayed ?? 0} 場）
                          </small>
                        </strong>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 個人暱稱、頭像與排行榜意願設定（含 F13 暱稱過濾與教師鎖定狀態） */}
              {cloud.profile && (
                <form className="pref-card" onSubmit={handleSavePrefs}>
                  <div className="pref-card-head">
                    <Trophy size={16} className="icon-amber" />
                    <strong>排行榜公開檔案設定</strong>
                  </div>

                  {cloud.profile.moderation.nicknameLocked && (
                    <div className="cloud-error-box">
                      <AlertTriangle size={14} />
                      <span>你的暱稱目前由教師鎖定中，無法自行修改。</span>
                    </div>
                  )}

                  {cloud.profile.moderation.isBannedFromLeaderboard && (
                    <div className="cloud-error-box">
                      <AlertTriangle size={14} />
                      <span>此帳號目前暫停公開上榜，個人學習同步功能不受影響。</span>
                    </div>
                  )}

                  <label className="pref-field">
                    <span>公開暱稱（最多 16 字，絕不公開真實姓名）</span>
                    <input
                      type="text"
                      maxLength={16}
                      value={nickname}
                      disabled={cloud.profile.moderation.nicknameLocked}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="輸入你的速練代號..."
                      className="text-input"
                    />
                  </label>

                  <div className="pref-field">
                    <span>頭像徽章</span>
                    <div className="emoji-picker-row">
                      {AVATAR_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={`emoji-chip ${avatarEmoji === emoji ? 'active' : ''}`}
                          onClick={() => setAvatarEmoji(emoji)}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={showOnLeaderboard}
                      disabled={cloud.profile.moderation.isBannedFromLeaderboard}
                      onChange={(e) => setShowOnLeaderboard(e.target.checked)}
                    />
                    <span>
                      <strong>允許我的暱稱參與排行榜</strong>
                      <small>
                        開啟後僅會公開暱稱、頭像、班級代碼與刷題指標，不含 Email 或個人筆記。
                      </small>
                    </span>
                  </label>

                  <button
                    type="submit"
                    className="secondary-btn full-width"
                    disabled={savingPref}
                  >
                    <Check size={15} />
                    <span>{savingPref ? '儲存中...' : '儲存公開檔案設定'}</span>
                  </button>

                  {prefSavedNotice && <div className="backup-notice">{prefSavedNotice}</div>}
                </form>
              )}

              {/* 排行榜直達入口與未來對戰預留 */}
              {cloud.profile && (
                <div className="future-feature-grid">
                  <button
                    type="button"
                    className="future-feature-card interactive"
                    onClick={() => {
                      onClose();
                      onOpenLeaderboard();
                    }}
                  >
                    <div className="future-feature-head">
                      <Trophy size={15} className="icon-amber" />
                      <strong>班級／全站排行榜</strong>
                      <span className="live-badge">立即查看</span>
                    </div>
                    <p>
                      比拼本週答對、最高連擊、總精熟數與精準勝率（≥20 題），支援本班與全站 Top 20 切榜。
                    </p>
                  </button>
                  <div className="future-feature-card">
                    <div className="future-feature-head">
                      <Sparkles size={15} className="icon-indigo" />
                      <strong>即時對戰與段位</strong>
                      <span className="soon-badge">F12／F13</span>
                    </div>
                    <p>
                      目前段位：{RANK_TIER_LABELS[cloud.profile.competitive.rankTier] ?? '見習衝刺者'}（
                      {cloud.profile.competitive.eloRating} Elo）・對戰 {cloud.profile.competitive.battleWins} 勝 /{' '}
                      {cloud.profile.competitive.battlePlayed} 場
                    </p>
                  </div>
                </div>
              )}

              <div className="account-footer-actions">
                <button
                  type="button"
                  className="ghost-btn compact"
                  onClick={() => {
                    onClose();
                    onOpenBackup();
                  }}
                >
                  <Save size={14} />
                  <span>本機 JSON 備份</span>
                </button>
                <button
                  type="button"
                  className="ghost-btn compact danger-ghost"
                  onClick={() => cloud.signOutUser()}
                >
                  <LogOut size={14} />
                  <span>登出 Google 帳號</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
