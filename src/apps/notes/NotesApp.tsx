import { useCockpit } from "../../lib/cockpit";

/** GĐ 2: ghi chú lưu bằng SQLite. Hiện tại chỉ có giao diện. */
export function NotesApp() {
  const { notify } = useCockpit();
  return (
    <div className="notes">
      <input className="notes-input" placeholder="Viết ghi chú nhanh rồi nhấn Enter…"
        onKeyDown={(e) => e.key === "Enter" && notify("Lưu ghi chú sẽ có ở giai đoạn 2")} />
      <div className="notes-empty">
        Chưa có ghi chú. Ở giai đoạn 2, ghi chú sẽ được lưu trên máy và vẫn còn nguyên sau mỗi lần cập nhật.
      </div>
    </div>
  );
}
