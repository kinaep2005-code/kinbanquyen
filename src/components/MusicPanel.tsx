import { useEffect } from "react";
import { fmtTime, type Music } from "../music/useMusic";
import { PlayIcon } from "./MiniPlayer";

/** Bảng nhạc bên phải: bài đang phát, âm lượng, danh sách bài, thêm file / thư mục. */
export function MusicPanel({ open, music, onClose }: { open: boolean; music: Music; onClose: () => void }) {
  const { tracks, current, playing, time, duration, volume, shuffle } = music;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <aside className={`drawer garage music ${open ? "is-open" : ""}`} aria-hidden={!open} aria-label="Âm nhạc">
      <div className="drawer-head">
        <h2>Âm nhạc</h2>
        <button className="btn" onClick={onClose}>Đóng</button>
      </div>

      <div className="np">
        <div className="np-title" key={current?.id ?? "none"}>{current?.title ?? "Chưa phát bài nào"}</div>
        <div className="np-artist">{current?.artist ?? (current ? "" : `${tracks.length} bài trong danh sách`)}</div>
        <input type="range" className="range np-seek" min={0} max={duration || 1} step={0.5} value={Math.min(time, duration || 1)}
          disabled={!current} aria-label="Tua" onChange={(e) => music.seek(Number(e.target.value))} />
        <div className="np-times"><span>{fmtTime(time)}</span><span>{fmtTime(duration)}</span></div>
        <div className="np-ctrl">
          <button className={`icon-btn ${shuffle ? "is-on" : ""}`} onClick={() => music.setShuffle(!shuffle)} title="Phát ngẫu nhiên" aria-pressed={shuffle}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.6 0 2.8-1.6 3.9-3.6M14 9.6C15 8.1 16 7 17 7h3M18 4l3 3-3 3M18 14l3 3-3 3" /></svg>
          </button>
          <button className="mini-btn" onClick={music.prev} aria-label="Bài trước" disabled={!tracks.length}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
          </button>
          <button className="mini-btn mini-btn-main np-play" onClick={music.toggle} aria-label={playing ? "Tạm dừng" : "Phát"} disabled={!tracks.length}>
            <PlayIcon key={String(playing)} playing={playing} size={20} />
          </button>
          <button className="mini-btn" onClick={music.next} aria-label="Bài tiếp" disabled={!tracks.length}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
          </button>
          <label className="np-vol" title="Âm lượng">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7" /></svg>
            <input type="range" className="range" min={0} max={1} step={0.01} value={volume} aria-label="Âm lượng" onChange={(e) => music.setVolume(Number(e.target.value))} />
          </label>
        </div>
      </div>

      <div className="music-add">
        <button className="btn btn-primary" onClick={music.addFiles}>+ Thêm file nhạc</button>
        <button className="btn" onClick={music.addFolder}>+ Thêm cả thư mục</button>
      </div>

      {tracks.length === 0 ? (
        <p className="garage-note">Chưa có bài nào. Nhận mp3, m4a, flac, wav, ogg, opus. File nhạc để nguyên chỗ cũ trên máy, app không chép lại cho đỡ tốn ổ.</p>
      ) : (
        <ol className="tracks">
          {tracks.map((t, i) => {
            const on = t.id === current?.id;
            return (
              <li key={t.id} className={`track ${on ? "is-on" : ""}`} style={{ "--i": Math.min(i, 24) } as React.CSSProperties}>
                <button className="track-main" onClick={() => (on ? music.toggle() : music.play(t))} title={t.path}>
                  <span className="track-no">{on && playing ? <span className="eq"><i /><i /><i /></span> : i + 1}</span>
                  <span className="track-text">
                    <span className="track-title">{t.title}</span>
                    {t.artist && <span className="track-artist">{t.artist}</span>}
                  </span>
                </button>
                <button className="icon-btn track-x" onClick={() => music.remove(t.id)} aria-label={`Bỏ ${t.title} khỏi danh sách`} title="Bỏ khỏi danh sách">✕</button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}
