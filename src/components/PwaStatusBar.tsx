import React from 'react';
import { CheckCircle2, RefreshCw, WifiOff, X } from 'lucide-react';
import { PwaStatus } from '../hooks/usePwaStatus';

interface PwaOfflineBannerProps {
  isOffline: boolean;
}

export const PwaOfflineBanner: React.FC<PwaOfflineBannerProps> = ({ isOffline }) => {
  if (!isOffline) return null;
  return (
    <div className="pwa-offline-banner" role="status" aria-live="polite">
      <WifiOff size={14} />
      <span>目前離線中・全 10 冊題庫與本機學習進度仍可完整刷題（連網後自動同步）</span>
    </div>
  );
};

interface PwaToastProps {
  pwa: PwaStatus;
}

export const PwaUpdateToast: React.FC<PwaToastProps> = ({ pwa }) => {
  if (pwa.needRefresh) {
    return (
      <div className="pwa-floating-toast update" role="status" aria-live="polite">
        <div className="pwa-toast-text">
          <RefreshCw size={15} className="icon-indigo" />
          <span>發現新版《死神數學》（含最新題庫與功能）</span>
        </div>
        <div className="pwa-toast-actions">
          <button type="button" className="pwa-toast-btn" onClick={() => void pwa.applyUpdate()}>
            立即更新
          </button>
          <button
            type="button"
            className="pwa-toast-close"
            onClick={pwa.dismissUpdate}
            aria-label="稍後更新"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (pwa.offlineReady) {
    return (
      <div className="pwa-floating-toast ready" role="status" aria-live="polite">
        <div className="pwa-toast-text">
          <CheckCircle2 size={15} className="icon-green" />
          <span>已完成全 10 冊離線快取，斷網教室或通勤皆可刷題！</span>
        </div>
        <button
          type="button"
          className="pwa-toast-close"
          onClick={pwa.dismissOfflineReady}
          aria-label="關閉提示"
        >
          <X size={15} />
        </button>
      </div>
    );
  }

  return null;
};
