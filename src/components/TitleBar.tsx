import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "../lib/env";
import { setAppHidden } from "../lib/appHidden";
import type { UpdaterState } from "../lib/useUpdater";

type Props = {
  update: UpdaterState;
  onInstall: () => void;
};

const win = () => getCurrentWindow();

/** Thanh tiêu đề tự vẽ (đã tắt thanh mặc định của hệ điều hành). Kéo ở vùng trống để di chuyển. */
export function TitleBar({ update, onInstall }: Props) {
  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12 12 L18 7" stroke="var(--red)" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <span className="brand-word" data-tauri-drag-region>KINBANQUYEN</span>
      </div>

      <div className="titlebar-right">
        {update.status === "available" && (
          <button className="pill pill-warn" onClick={onInstall}>
            Có bản {update.version} · Cập nhật
          </button>
        )}
        {update.status === "downloading" && (
          <span className="pill pill-warn">Đang tải {Math.round(update.progress * 100)}%</span>
        )}

        <div className="win-controls">
          <button className="win-btn" aria-label="Thu nhỏ" onClick={() => isTauri && win().minimize()}>
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><path d="M1 5h8" stroke="currentColor" /></svg>
          </button>
          <button className="win-btn" aria-label="Phóng to" onClick={() => isTauri && win().toggleMaximize()}>
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" /></svg>
          </button>
          <button className="win-btn win-close" aria-label="Ẩn xuống khay" title="Ẩn xuống khay"
            onClick={() => { if (!isTauri) return; setAppHidden(true); win().close(); }}>
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" /></svg>
          </button>
        </div>
      </div>
    </header>
  );
}
