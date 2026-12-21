import { useEffect, useState } from "react";
import type { GarageCar, LibraryItem } from "../library/types";
import { BUILTIN, builtinSound, guessBuiltin } from "../lib/sfx";

type Props = {
  item: LibraryItem | null;
  cars: GarageCar[];
  onClose: () => void;
  onPick: (carId: string | undefined) => void;
  onImport: () => void;
  onImportFolder: () => void;
  onFlip: (car: GarageCar) => void;
  onDelete: (car: GarageCar) => void;
  onPickSound: (car: GarageCar, kind: SoundKind) => void;
  onClearSound: (car: GarageCar, kind: SoundKind) => void;
  onTestSound: (car: GarageCar, kind: SoundKind) => void;
  onSetBuiltin: (car: GarageCar, builtin: string | undefined) => void;
  usage: Record<string, number>;
};
type SoundKind = "start" | "rev";


/**
 * Bảng "Đổi xe" bên phải. Không che showroom: bấm xe nào là xe đó lên bục ngay để xem thử.
 */
export function CarPicker({ item, cars, onClose, onPick, onImport, onImportFolder, onFlip, onDelete, onPickSound, onClearSound, onTestSound, onSetBuiltin, usage }: Props) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [soundOf, setSoundOf] = useState<string | null>(null);
  const open = !!item;

  useEffect(() => {
    if (!open) return;
    setConfirm(null);
    setSoundOf(null);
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
              <button className={`icon-btn ${soundOf === c.id ? "is-on" : ""} ${c.startSound || c.revSound ? "has-sound" : ""}`}
                title="Tiếng nổ máy / rồ ga của xe này" aria-label={`Âm thanh của ${c.name}`} aria-expanded={soundOf === c.id}
                onClick={() => setSoundOf((v) => (v === c.id ? null : c.id))}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
                </svg>
              </button>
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
            {soundOf === c.id && (
              <div className="garage-sounds">
                <div className="gs-row gs-set">
                  <span className="gs-label">Bộ tiếng</span>
                  <select className="select gs-select" aria-label={`Bộ tiếng của ${c.name}`} value={c.builtin ?? ""}
                    onChange={(e) => onSetBuiltin(c, e.target.value || undefined)}>
                    <option value="">Tự nhận: {guessBuiltin(c)?.label ?? "không rõ (tiếng chung)"}</option>
                    {BUILTIN.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                    <option value="none">Tiếng chung (trong Cài đặt)</option>
                  </select>
                </div>
                {(["start", "rev"] as const).map((kind) => {
                  const file = kind === "start" ? c.startSound : c.revSound;
                  const builtin = !file && builtinSound(c);
                  return (
                    <div className="gs-row" key={kind}>
                      <span className="gs-label" title={kind === "start" ? "Phát khi bấm CHƠI" : "Phát khi bấm vào xe"}>{kind === "start" ? "Nổ máy" : "Rồ ga"}</span>
                      <span className={`gs-file ${file ? "is-own" : builtin ? "is-builtin" : ""}`} title={file || (builtin ? `Tiếng ${builtin.label} thu thật, có sẵn trong app` : undefined)}>
                        {file ? "Tiếng riêng" : builtin ? builtin.label : "Tiếng chung"}
                      </span>
                      <button className="icon-btn" title="Nghe thử" aria-label="Nghe thử" onClick={() => onTestSound(c, kind)}>
                        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>
                      </button>
                      <button className="btn is-small" onClick={() => onPickSound(c, kind)}>{file ? "Đổi…" : "Chọn…"}</button>
                      {file && <button className="icon-btn" title="Dùng lại tiếng chung" aria-label="Bỏ tiếng riêng" onClick={() => onClearSound(c, kind)}>✕</button>}
                    </div>
                  );
                })}
                <p className="gs-note">Nổ máy phát khi bấm CHƠI, rồ ga khi bấm vào xe. Có sẵn tiếng thu thật của Audi R8, Porsche, BMW: app tự nhận theo tên xe, hoặc bạn chọn ở ô Bộ tiếng. Xe khác dùng tiếng chung trong Cài đặt, hoặc chọn file riêng (mp3, m4a, wav, ogg…, tối đa 8 giây).</p>
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="garage-import-row">
        <button className="btn btn-primary garage-import" onClick={onImport}>+ Nhập file xe</button>
        <button className="btn garage-import" onClick={onImportFolder}>+ Nhập thư mục</button>
      </div>
      <p className="garage-note">
        File .glb hoặc .zip; chọn được nhiều file một lúc, hoặc chọn một thư mục để nhập mọi xe bên trong (cả thư mục con, thư mục .gltf
        đã giải nén). File .zip tải từ Sketchfab không cần giải nén.
        Xe trong gara dùng chung cho mọi game/app; khi thêm mục mới, app tự chọn xe ít được dùng nhất.
      </p>
    </aside>
  );
}
