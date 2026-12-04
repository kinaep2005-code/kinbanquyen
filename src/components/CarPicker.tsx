import { useEffect, useState } from "react";
import type { GarageCar, LibraryItem } from "../library/types";

type Props = {
  item: LibraryItem | null;
  cars: GarageCar[];
  onClose: () => void;
  onPick: (carId: string | undefined) => void;
  onImport: () => void;
  onFlip: (car: GarageCar) => void;
  onDelete: (car: GarageCar) => void;
  usage: Record<string, number>;
};

/**
 * Bảng "Đổi xe" bên phải. Không che showroom: bấm xe nào là xe đó lên bục ngay để xem thử.
 */
export function CarPicker({ item, cars, onClose, onPick, onImport, onFlip, onDelete, usage }: Props) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const open = !!item;

  useEffect(() => {
    if (!open) return;
    setConfirm(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const current = item?.car && cars.some((c) => c.id === item.car) ? item.car : undefined;

  return (
    <aside className={`drawer garage ${open ? "is-open" : ""}`} aria-hidden={!open} aria-label="Đổi xe">
      <div className="drawer-head">
        <h2>Đổi xe</h2>
        <button className="btn" onClick={onClose}>Xong</button>
      </div>
      <p className="garage-for">Cho <strong>{item?.name}</strong> · bấm để xem thử trên bục</p>

      <ul className="garage-list" role="radiogroup">
        <li>
          <button role="radio" aria-checked={!current} className={`garage-row ${!current ? "is-active" : ""}`} onClick={() => onPick(undefined)}>
            <span className="garage-dot" />
            <span className="garage-name">Xe tự dựng</span>
            <span className="garage-sub">đổi màu sơn trong Sửa</span>
          </button>
        </li>
        {cars.map((c) => (
          <li key={c.id} className="garage-item">
            <button role="radio" aria-checked={current === c.id} className={`garage-row ${current === c.id ? "is-active" : ""}`} onClick={() => onPick(c.id)}>
              <span className="garage-dot" />
              <span className="garage-name" title={c.name}>{c.name}</span>
              <span className="garage-sub">{usage[c.id] ? `${usage[c.id]} mục đang dùng` : "chưa dùng"}</span>
            </button>
            <div className="garage-tools">
              <button className="icon-btn" title="Xoay đầu xe 180°" aria-label={`Xoay ${c.name} 180 độ`} onClick={() => onFlip(c)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                  <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
                </svg>
              </button>
              <button className={`icon-btn ${confirm === c.id ? "is-danger" : ""}`}
                title={confirm === c.id ? "Bấm lần nữa để xóa khỏi gara" : "Xóa khỏi gara"}
                aria-label={`Xóa ${c.name} khỏi gara`}
                onClick={() => (confirm === c.id ? onDelete(c) : setConfirm(c.id))}>
                {confirm === c.id ? <span className="icon-btn-text">Xóa?</span> : (
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                    <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
                  </svg>
                )}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <button className="btn btn-primary garage-import" onClick={onImport}>+ Nhập xe vào gara (.glb, .zip)</button>
      <p className="garage-note">
        Chọn được nhiều file một lúc. File .zip tải từ Sketchfab không cần giải nén.
        Xe trong gara dùng chung cho mọi game/app; khi thêm mục mới, app tự chọn xe ít được dùng nhất.
      </p>
    </aside>
  );
}
