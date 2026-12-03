import type { WidgetProps } from "../types";

/** GĐ 4: điều khiển OBS qua WebSocket. Hiện tại chỉ có giao diện. */
export function StreamWidget({ notify }: WidgetProps) {
  const scenes = ["Camera", "Màn hình", "Nghỉ"];
  return (
    <div className="stream">
      <button className="start-btn" onClick={() => notify("Nút LIVE sẽ điều khiển OBS ở giai đoạn 4")}>
        <span className="start-ring" />
        <span className="start-face">
          <span className="start-top">LIVE</span>
          <span className="start-bottom">START · STOP</span>
        </span>
      </button>
      <div className="stream-side">
        <div className="eyebrow">Trạng thái</div>
        <div className="stream-status"><span className="dot" /> OBS chưa kết nối</div>
        <div className="eyebrow" style={{ marginTop: 14 }}>Cảnh</div>
        <div className="chips">
          {scenes.map((s) => (
            <button key={s} className="chip" onClick={() => notify(`Chuyển cảnh "${s}" sẽ có ở giai đoạn 4`)}>{s}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
