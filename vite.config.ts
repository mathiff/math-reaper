import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // 使用相對路徑，確保部署至 GitHub Pages 子路徑、本機預覽或 Capacitor 封裝皆可正常載入資源
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      // 保留手寫 public/manifest.webmanifest（確保相對路徑 icons 與 shortcuts 穩定相容子路徑部署）
      manifest: false,
      injectRegister: false,
      workbox: {
        // 現代支援 Service Worker 之瀏覽器皆支援 woff2；排除舊版 woff/ttf 與動態載入的 gsat 資產節省首屏快取
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        globIgnores: ['gsat/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/__\/auth/],
        runtimeCaching: [
          {
            urlPattern: /\/gsat\/.*\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'math-reaper-gsat-data',
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 30
              }
            }
          },
          {
            urlPattern: /\/gsat\/fig\/.*\.svg$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'math-reaper-gsat-figs',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 90
              }
            }
          },
          {
            urlPattern: /\.(?:woff|ttf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'math-reaper-legacy-fonts',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 90
              }
            }
          }
        ]
      }
    })
  ],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/')) {
            if (normalized.includes('/firebase/') || normalized.includes('/@firebase/')) {
              return 'vendor-firebase';
            }
            if (normalized.includes('/katex/')) {
              return 'vendor-katex';
            }
            if (normalized.includes('/react/') || normalized.includes('/react-dom/')) {
              return 'vendor-react';
            }
            if (normalized.includes('/lucide-react/') || normalized.includes('/qrcode/')) {
              return 'vendor-ui';
            }
            return 'vendor-misc';
          }
          if (normalized.includes('/data/math1/') || normalized.includes('/data/math2/')) {
            return 'data-books-hs1';
          }
          if (
            normalized.includes('/data/math3a/') ||
            normalized.includes('/data/math3b/') ||
            normalized.includes('/data/math4a/') ||
            normalized.includes('/data/math4b/')
          ) {
            return 'data-books-hs2';
          }
          if (
            normalized.includes('/data/math_jia_1/') ||
            normalized.includes('/data/math_jia_2/') ||
            normalized.includes('/data/math_yi_1/') ||
            normalized.includes('/data/math_yi_2/')
          ) {
            return 'data-books-hs3';
          }
          return undefined;
        }
      }
    }
  },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true
  },
  preview: {
    port: 4173,
    host: true,
    allowedHosts: true
  }
});
