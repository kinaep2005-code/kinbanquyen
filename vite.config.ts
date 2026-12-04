import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;

// Cấu hình chuẩn cho Tauri: cổng cố định 1420, không theo dõi thư mục Rust.
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 2000 }, // thư viện 3D lớn, app desktop nên không sao
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
