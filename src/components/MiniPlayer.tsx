/** Trình nhạc mini góc dưới phải. Phát nhạc thật sẽ làm ở giai đoạn sau. */
export function MiniPlayer({ notify }: { notify: (m: string) => void }) {
  const soon = () => notify("Trình phát nhạc sẽ có ở giai đoạn sau");
  return (
    <div className="player">
      <div className="player-art" aria-hidden>
        <span />
      </div>
      <div className="player-meta">
        <div className="eyebrow">Âm nhạc</div>
        <div className="player-title">Chưa phát nhạc</div>
        <div className="player-sub">Sắp có</div>
      </div>
      <div className="player-ctrl">
        <button className="mini-btn" onClick={soon} aria-label="Bài trước">
          <svg viewBox="0 0 24 24" width="14" height="14"><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        </button>
        <button className="mini-btn mini-btn-main" onClick={soon} aria-label="Phát">
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
        </button>
        <button className="mini-btn" onClick={soon} aria-label="Bài tiếp">
          <svg viewBox="0 0 24 24" width="14" height="14"><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </div>
  );
}
