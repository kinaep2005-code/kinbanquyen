import { fmtTime, PLAY_MODES, type Music, type PlayMode } from "../music/useMusic";

const Prev = () => <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="M7 6v12M18 6l-9 6 9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>;
const Next = () => <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="M17 6v12M6 6l9 6-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>;
export const PlayIcon = ({ playing, size = 16 }: { playing: boolean; size?: number }) =>
  playing ? (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
  );

/** Trình nhạc mini góc dưới phải. Bấm vào tên bài để mở danh sách nhạc. */
export function MiniPlayer({ music, onOpen }: { music: Music; onOpen: () => void }) {
  const { current, playing, time, duration, tracks } = music;
  const pct = duration ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <div className={`player ${playing ? "is-playing" : ""}`}>
      <button className={`player-art ${playing ? "is-spinning" : ""}`} onClick={onOpen} aria-label="Mở danh sách nhạc">
        <span />
      </button>
      <button className="player-meta" onClick={onOpen} title="Mở danh sách nhạc">
        <div className="eyebrow">Âm nhạc{tracks.length ? ` · ${tracks.length} bài` : ""}</div>
        <div className="player-title" key={current?.id ?? "none"}>{current ? current.title : tracks.length ? "Chưa chọn bài" : "Chưa có nhạc"}</div>
        <div className="player-sub">{current ? (current.artist ?? `${fmtTime(time)} / ${fmtTime(duration)}`) : "Bấm để thêm file nhạc"}</div>
      </button>
      <div className="player-ctrl">
        {tracks.length > 1 && <ModeButton mode={music.mode} onClick={music.cycleMode} size={14} />}
        <button className="mini-btn" onClick={music.prev} aria-label="Bài trước" disabled={!tracks.length}><Prev /></button>
        <button className="mini-btn mini-btn-main" onClick={tracks.length ? music.toggle : onOpen} aria-label={playing ? "Tạm dừng" : "Phát"}>
          <PlayIcon key={String(playing)} playing={playing} />
        </button>
        <button className="mini-btn" onClick={music.next} aria-label="Bài tiếp" disabled={!tracks.length}><Next /></button>
      </div>
      {current && (
        <div className="player-progress" role="slider" aria-label="Tua" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            music.seek(((e.clientX - r.left) / r.width) * duration);
          }}>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/** Nút chế độ phát (kiểu Spotify): bấm để đổi lần lượt → ngẫu nhiên → lặp 1 bài. */
export function ModeButton({ mode, onClick, size = 16 }: { mode: PlayMode; onClick: () => void; size?: number }) {
  const nextLabel = PLAY_MODES[mode === "order" ? "shuffle" : mode === "shuffle" ? "one" : "order"];
  return (
    <button className={`icon-btn mode-btn ${mode !== "order" ? "is-on" : ""}`} onClick={onClick}
      title={`${PLAY_MODES[mode]} · bấm để chuyển sang ${nextLabel.toLowerCase()}`} aria-label={`${PLAY_MODES[mode]}, bấm để đổi`}>
      <svg key={mode} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {mode === "shuffle" ? (
          <path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.6 0 2.8-1.6 3.9-3.6M14 9.6C15 8.1 16 7 17 7h3M18 4l3 3-3 3M18 14l3 3-3 3" />
        ) : (
          <>
            <path d="M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1" />
            {mode === "one" && <path d="M11 10.5l1.5-1V15" strokeWidth="1.6" />}
          </>
        )}
      </svg>
      {mode !== "order" && <span className="mode-dot" aria-hidden />}
    </button>
  );
}
