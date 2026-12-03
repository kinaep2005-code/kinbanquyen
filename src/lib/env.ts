/** true khi chạy trong app Tauri, false khi mở bằng trình duyệt (npm run dev) để thiết kế giao diện. */
export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
