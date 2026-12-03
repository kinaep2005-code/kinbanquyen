import { useCockpit } from "../../lib/cockpit";
import { useNow } from "../../lib/useNow";
import { formatDuration } from "../../lib/format";

/**
 * GĐ 4: điều khiển OBS qua WebSocket.
 * Hiện tại nút LIVE chạy "chế độ thử": bật đèn LIVE và đồng hồ ON AIR, chưa phát gì thật.
 */
export function LiveApp() {
  const { liveSince, toggleLive, notify } = useCockpit();
  const now = useNow();
  const onAir = liveSince != null;
  const scenes = ["Camera", "Màn hình", "Nghỉ"];

  const press = () => {
    toggleLive();
    notify(onAir ? "Đã dừng (chế độ thử)" : "Chế độ thử: chưa kết nối OBS, không phát thật");
  };

  return (
    <div className="live">
      <button className={`start-btn ${onAir ? "is-on" : ""}`} onClick={press} aria-pressed={onAir}>
        <span className="start-ring" />
        <span className="start-face">
          <span className="start-top">LIVE</span>
          <span className="start-bottom">{onAir ? "STOP" : "START · STOP"}</span>
        </span>
      </button>

      <div className="live-panel">
        <div className="readouts">
          <div className="ro">
            <div className="eyebrow">OBS</div>
            <div className="ro-value ro-dim">Chưa kết nối</div>
          </div>
          <div className="ro">
            <div className="eyebrow">Thời lượng</div>
            <div className={`ro-value ${onAir ? "ro-live" : ""}`}>
              {liveSince != null ? formatDuration((now.getTime() - liveSince) / 1000) : "00:00:00"}
            </div>
          </div>
          <div className="ro">
            <div className="eyebrow">Bitrate</div>
            <div className="ro-value ro-dim">— kbps</div>
          </div>
          <div className="ro">
            <div className="eyebrow">Rớt khung</div>
            <div className="ro-value ro-dim">—</div>
          </div>
        </div>

        <div className="eyebrow" style={{ marginTop: 18 }}>Cảnh</div>
        <div className="chips">
          {scenes.map((s) => (
            <button key={s} className="chip" onClick={() => notify(`Chuyển cảnh "${s}" sẽ có ở giai đoạn 4`)}>{s}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
