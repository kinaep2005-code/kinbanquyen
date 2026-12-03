import { useCockpit } from "../../lib/cockpit";

/** GĐ 3: phát nhạc từ thư mục trên máy. Hiện tại chỉ có giao diện. */
export function MediaApp() {
  const { notify } = useCockpit();
  const soon = () => notify("Trình phát nhạc sẽ hoạt động ở giai đoạn 3");

  return (
    <div className="media">
      <div className="media-now">
        <div className="media-art" aria-hidden>
          <svg viewBox="0 0 100 100" width="100%" height="100%">
            {[46, 40, 34, 28].map((r) => (
              <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth="0.6" opacity="0.5" />
            ))}
            <circle cx="50" cy="50" r="12" fill="var(--accent)" opacity="0.85" />
            <circle cx="50" cy="50" r="2.5" fill="#0b0b0d" />
          </svg>
        </div>
        <div className="media-info">
          <div className="eyebrow">Đang phát</div>
          <div className="media-title">Chưa có bài hát</div>
          <div className="media-artist">Chọn thư mục nhạc để bắt đầu</div>
          <div className="media-progress"><span style={{ width: "0%" }} /></div>
          <div className="media-times"><span>0:00</span><span>0:00</span></div>
          <div className="media-transport">
            <button className="round-btn round-btn-sm" onClick={soon} aria-label="Trộn bài">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 7h3l9 10h6M3 17h3l3-3.4M15 7h6M18 4l3 3-3 3M18 14l3 3-3 3" /></svg>
            </button>
            <button className="round-btn" onClick={soon} aria-label="Bài trước">
              <svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
            </button>
            <button className="round-btn round-btn-lg" onClick={soon} aria-label="Phát">
              <svg viewBox="0 0 24 24" width="20" height="20"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
            </button>
            <button className="round-btn" onClick={soon} aria-label="Bài tiếp">
              <svg viewBox="0 0 24 24" width="16" height="16"><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
            </button>
            <button className="round-btn round-btn-sm" onClick={soon} aria-label="Lặp lại">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" /></svg>
            </button>
          </div>
        </div>
      </div>

      <div className="media-queue">
        <div className="eyebrow">Danh sách phát</div>
        <div className="empty">
          <p>Chưa có bài nào.</p>
          <button className="btn" onClick={soon}>Chọn thư mục nhạc</button>
        </div>
      </div>
    </div>
  );
}
