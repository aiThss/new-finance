import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { loadEnv, type Plugin } from "vite";
import pkg from "./package.json" with { type: "json" };

/** Bản build chỉ được nối tới GitHub (cập nhật), Google (key cá nhân) và máy chủ AI đã khai báo. */
function contentSecurity(api?: string): Plugin {
  const connect = ["'self'", "https://api.github.com", "https://raw.githubusercontent.com", "https://generativelanguage.googleapis.com", ...(api ? [new URL(api).origin] : [])];
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")} data: blob:`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "content-security",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
}

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __UPDATE_REPO__: JSON.stringify(pkg.repository) },
  plugins: [
    contentSecurity(loadEnv(mode, import.meta.dirname).VITE_API_BASE_URL),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        name: "Túi Nhỏ — sổ thu chi cá nhân",
        short_name: "Túi Nhỏ",
        description: "Ghi thu chi, chốt sổ, ngân sách. Dữ liệu nằm trên máy bạn.",
        lang: "vi",
        display: "standalone",
        start_url: "/",
        theme_color: "#101010",
        background_color: "#101010",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [
          { name: "Ghi chi tiêu", url: "/?add=expense" },
          { name: "Ghi thu nhập", url: "/?add=income" },
        ],
        // Hiện trong bảng chia sẻ của điện thoại khi gửi ảnh; public/share-target.js nhận.
        share_target: {
          action: "/share",
          method: "POST",
          enctype: "multipart/form-data",
          params: { files: [{ name: "image", accept: ["image/*"] }] },
        },
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallbackDenylist: [/^\/api\//],
        importScripts: ["share-target.js"],
      },
    }),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:3000" } },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: { include: ["src/**/*.test.ts"], environment: "node", env: { TZ: "Asia/Ho_Chi_Minh" } },
}));
