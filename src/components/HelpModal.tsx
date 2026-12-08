import React, { useState } from 'react';
import {
  BookOpen,
  GraduationCap,
  HelpCircle,
  Layers,
  Printer,
  QrCode,
  Save,
  Share2,
  ShieldCheck,
  Sparkles,
  Swords,
  UserCheck,
  X
} from 'lucide-react';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  const [audience, setAudience] = useState<'student' | 'teacher'>('student');

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet help-modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="share-modal-head-title">
            <div className="share-title-row">
              <HelpCircle size={19} className="icon-red" />
              <h3>數練速練 MathSprint｜快速上手指南</h3>
            </div>
            <p className="modal-sub">先熟練觀念，再速練解題・108 課綱高中全 10 冊免登入可用</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="關閉使用說明">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* 角色分頁切換 */}
          <div className="help-role-tabs" role="tablist" aria-label="切換閱讀對象">
            <button
              type="button"
              role="tab"
              aria-selected={audience === 'student'}
              className={`share-mode-btn ${audience === 'student' ? 'active' : ''}`}
              onClick={() => setAudience('student')}
            >
              <GraduationCap size={15} />
              <span>學生怎麼刷</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={audience === 'teacher'}
              className={`share-mode-btn ${audience === 'teacher' ? 'active' : ''}`}
              onClick={() => setAudience('teacher')}
            >
              <UserCheck size={15} />
              <span>老師課堂派題</span>
            </button>
          </div>

          {audience === 'student' ? (
            <div className="help-section-list">
              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <Layers size={16} />
                  </span>
                  <strong>1. 單元庫｜切換冊別與掌握進度</strong>
                </div>
                <p>
                  上方冊別列涵蓋高一至高三全 10 冊（必修、數 A／數 B、選修數甲／數乙）。可一眼查看每單元精熟進度，或點「本冊課綱」對照 108 課綱條目。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <BookOpen size={16} />
                  </span>
                  <strong>2. 背誦清單｜快刷遮罩＋前提陷阱</strong>
                </div>
                <p>
                  開啟上方「<strong>遮敘述（看名背式）</strong>」或「<strong>遮名稱（看式猜名）</strong>」，先默背再點擊揭曉。展開卡片可檢視適用前提、標準範例、高頻陷阱並記錄個人口訣；搜尋框輸入 <code>CON-...</code> 編碼可跨 10 冊秒查。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <Swords size={16} />
                  </span>
                  <strong>3. 速練測驗｜段考組合＆錯題狙擊</strong>
                </div>
                <p>
                  提供各冊段考快捷範圍、自訂跨單元複選與跨冊大考組合，混合四種觀念題型；亦內建「<strong>歷屆學測真題實戰室（83–115 年）</strong>」支援單選、多選計分與選填自動批改，展開背誦清單的觀念卡也可直接預覽對應歷屆學測考題與官方答對率。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <Sparkles size={16} />
                  </span>
                  <strong>4. 閃卡快刷、遺忘曲線＆段位排位賽</strong>
                </div>
                <p>
                  手機單手左右滑動（電腦可用 <code>Space</code> 翻面、<code>←/→</code> 評分）快速標記熟悉度。系統會依 <strong>1 → 3 → 7 → 14 → 30 天</strong> 記憶曲線自動排定下次複習日；點擊「<strong>即時對戰</strong>」還可參加 1v1 <strong>排位賽</strong>（5 階速練段位・Elo 積分）衝刺「👑 賽季段位榜」！
                </p>
              </div>

              <div className="help-tip-box">
                <div className="help-tip-head">
                  <Save size={15} />
                  <span>離線 App 安裝、本機備份與 Google 雲端同步</span>
                </div>
                <p>
                  已內建完整離線快取（PWA），加到手機主畫面後即使斷網教室或通勤也能照常刷全 10 冊（點右上角「備份」可看一鍵安裝或 iOS 加入主畫面步驟）。免登入即可使用，登入 Google 帳號則自動合併進度、跨裝置同步與自動歸班；若從 LINE／IG 開啟，請先切換至 Chrome 或 Safari 再登入。
                </p>
              </div>
            </div>
          ) : (
            <div className="help-section-list">
              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <QrCode size={16} />
                  </span>
                  <strong>課堂投影派題（掃碼直接開考）</strong>
                </div>
                <p>
                  在「速練測驗」勾選段考或指定單元、題型與題數後，點擊「<strong>分享這份測驗（連結／QR Code）</strong>」。預設開啟「掃碼後直接開考」，投到布幕給全班掃碼，學生點開即進入第一題免設定。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <Share2 size={16} />
                  </span>
                  <strong>單元分享與單一觀念直達</strong>
                </div>
                <p>
                  在「單元庫」點單元卡的「<strong>分享</strong>」，可切換產生該單元的測驗／背誦／閃卡 QR Code，並可下載高解析 PNG 貼進簡報或講義；在「背誦清單」點卡片右上角分享鈕，學生點開將自動切冊、定位並展開該則詳解。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <Printer size={16} />
                  </span>
                  <strong>A4 小考卷列印＆Obsidian Markdown 匯出</strong>
                </div>
                <p>
                  點右上角「<strong>印表機</strong>」鈕（或在背誦清單篩選後點「匯出這批」、教師後台點「印易錯卷／MD」），可依指定單元、段考範圍或錯題本一鍵排版「<strong>條件填充卷／綜合小考／公式默寫卷</strong>」，自由切換學生卷、教師紅字解答卷或一次印雙份自動換頁，並附右上角線上複習 QR Code；另支援匯出完整保留 <code>$LaTeX$</code> 與 <code>CON-</code> 編碼的 Obsidian Markdown 複習單。
                </p>
              </div>

              <div className="help-card">
                <div className="help-card-head">
                  <span className="help-step-icon">
                    <HelpCircle size={16} />
                  </span>
                  <strong>網址參數速查（手動組連結也適用）</strong>
                </div>
                <div className="help-code-list">
                  <div>
                    <span className="help-code-label">派題直考</span>
                    <code>?book=math2&amp;tab=quiz&amp;units=1,2,3&amp;count=10&amp;autostart=1</code>
                  </div>
                  <div>
                    <span className="help-code-label">指定單元</span>
                    <code>?book=math2&amp;tab=list&amp;unit=3</code>
                  </div>
                  <div>
                    <span className="help-code-label">直達觀念</span>
                    <code>?concept=CON-10-1-U01-01</code>
                  </div>
                </div>
              </div>

              <div className="help-tip-box">
                <div className="help-tip-head">
                  <ShieldCheck size={15} />
                  <span>離線產碼、暱稱淨化與安全審核機制</span>
                </div>
                <p>
                  QR Code 由瀏覽器本機即時運算生成，全站觀念題目依 108 課綱原創編寫；暱稱設定內建不雅詞過濾，學生可於排行榜與對戰結算一鍵檢舉不當暱稱，教師登入後可於排行榜或「教師後台 → 安全審核」直接改名、鎖定暱稱或暫停上榜。
                </p>
              </div>
            </div>
          )}

          <button type="button" className="primary-btn full-width" onClick={onClose}>
            我知道了，開始速練觀念
          </button>
        </div>
      </div>
    </div>
  );
};
