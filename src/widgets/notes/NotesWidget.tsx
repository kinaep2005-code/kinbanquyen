import type { WidgetProps } from "../types";

/** GĐ 2: ghi chú lưu bằng SQLite. Hiện tại chỉ có giao diện. */
export function NotesWidget({ notify }: WidgetProps) {
  return (
    <div className="notes">
      <input className="notes-input" placeholder="Viết ghi chú nhanh…"
        onKeyDown={(e) => e.key === "Enter" && notify("Lưu ghi chú sẽ có ở giai đoạn 2")} />
      <ul className="notes-list">
        <li className="notes-empty">
          Chưa có ghi chú. Ở giai đoạn 2, ghi chú sẽ được lưu trên máy và vẫn còn sau mỗi lần cập nhật.
        </li>
      </ul>
    </div>
  );
}
