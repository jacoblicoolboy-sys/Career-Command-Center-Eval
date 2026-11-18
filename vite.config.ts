import devServer from "@hono/vite-dev-server"
import path from "path"
const __dirname = import.meta.dirname
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    {
      name: "kimi-preview-host",
      config(config) {
        const hosts = config.server?.allowedHosts;
        if (hosts === true || hosts?.includes("3000.proxy.internal")) return;
        return { server: { allowedHosts: ["3000.proxy.internal"] } };
      },
    },
    // 密码页与退出接口即使在 Vite 开发环境也交给 Hono；其余页面仍走 Vite。
    devServer({ entry: "api/boot.ts", exclude: [/^\/(?!api\/|login$|logout$).*$/] }),
    inspectAttr(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
      manifest: {
        name: "职业作战指挥台",
        short_name: "作战指挥台",
        description: "个人职业发展指挥台：现状、待办、方向、薪资、纪律与话术。",
        theme_color: "#f5f6f9",
        background_color: "#f5f6f9",
        display: "standalone",
        start_url: "./",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // 不预缓存 HTML，导航请求走网络，保证每次发布/回滚后立即生效
        navigateFallback: undefined,
        globPatterns: ["**/*.{js,css,png,svg,woff2}"],
      },
    }),
  ],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@contracts": path.resolve(__dirname, "./contracts"),
      "@db": path.resolve(__dirname, "./db"),
      "db": path.resolve(__dirname, "./db"),
    },
  },
  envDir: path.resolve(__dirname),
  build: {
    outDir: path.resolve(__dirname, "dist/public"),
    // 公开目录由 scripts/prepare-public.mjs 在 Vite 前复制；FUSE 工作区里
    // Vite 的递归 publicDir 拷贝偶发 ENOENT，不适合生产构建。
    emptyOutDir: false,
    copyPublicDir: false,
  },
});
