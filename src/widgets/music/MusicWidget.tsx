import type { WidgetProps } from "../types";

/** GĐ 3: phát nhạc. Hiện tại chỉ có giao diện. */
export function MusicWidget({ notify }: WidgetProps) {
  const soon = () => notify("Trình phát nhạc sẽ hoạt động ở giai đoạn 3");
  return (
    <div className="music">
      <div className="music-art" aria-hidden>
        <svg viewBox="0 0 40 40" width="40" height="40">
          <circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="20" cy="20" r="5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </div>
      <div className="music-meta">
        <div className="eyebrow">Đang phát</div>
        <div className="music-title">Chưa có bài hát</div>
        <div className="music-artist">Thêm thư mục nhạc ở giai đoạn 3</div>
      </div>
      <div className="music-progress"><span style={{ width: "0%" }} /></div>
      <div className="music-transport">
        <button className="round-btn" onClick={soon} aria-label="Bài trước">
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        </button>
        <button className="round-btn round-btn-lg" onClick={soon} aria-label="Phát">
          <svg viewBox="0 0 24 24" width="20" height="20"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
        </button>
        <button className="round-btn" onClick={soon} aria-label="Bài tiếp">
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </div>
  );
}
