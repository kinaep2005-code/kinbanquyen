import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { isTauri } from "../lib/env";
import { isLauncherUrl, TYPE_LABEL, type GarageCar, type ItemType, type LibraryItem } from "../library/types";
import { CAR_COLORS, defaultCarColor } from "../showroom/Car";

type Props = {
  open: boolean;
  editing: LibraryItem | null; // null = thêm mới
  onClose: () => void;
  cars: GarageCar[];
  /** xe gợi ý cho mục mới (xe trong gara ít được dùng nhất) */
  suggestedCar?: string;
  onSubmit: (data: { name: string; path: string; type: ItemType; color?: string; car?: string }) => void;
  onScan: () => void;
};

export const nameFromPath = (p: string) =>
  (p.split(/[\\/]/).pop() ?? "").replace(/\.(exe|lnk|url|bat|cmd)$/i, "").replace(/[_-]+/g, " ").trim();

/** Hộp thoại thêm / sửa một mục trong thư viện. */
export function ItemDialog({ open: isOpen, editing, cars, suggestedCar, onClose, onSubmit, onScan }: Props) {
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [type, setType] = useState<ItemType>("game");
  const [color, setColor] = useState<string | undefined>(undefined);
  const [car, setCar] = useState<string>("");

  useEffect(() => {
    if (!isOpen) return;
    setName(editing?.name ?? "");
    setPath(editing?.path ?? "");
    setType(editing?.type ?? "game");
    setColor(editing?.color);
    setCar((editing ? editing.car : suggestedCar) ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const pick = async () => {
    if (!isTauri) return;
    const p = await open({
      multiple: false,
      directory: false,
      title: "Chọn game, app hoặc shortcut",
      filters: [{ name: "Chương trình, shortcut", extensions: ["exe", "lnk", "url", "bat", "cmd"] }],
    });
    if (typeof p === "string") {
      setPath(p);
      if (!name.trim()) setName(nameFromPath(p));
    }
  };

  if (!isOpen) return null;
  const valid = name.trim() && path.trim();

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={(e) => { e.preventDefault(); if (valid) onSubmit({ name: name.trim(), path: path.trim(), type, color, car: car || undefined }); }}>
        <div className="modal-title-row">
          <h2 className="modal-title">{editing ? "Sửa mục" : "Thêm vào thư viện"}</h2>
          {!editing && <button type="button" className="link-btn" onClick={onScan}>Quét máy tự động →</button>}
        </div>

        <label className="field">
          <span className="field-label">File chương trình</span>
          <div className="field-row">
            <input value={path} onChange={(e) => setPath(e.target.value)} readOnly={isTauri && !isLauncherUrl(path)}
              placeholder="Chưa chọn file" className="input input-path" />
            <button type="button" className="btn" onClick={pick}>Chọn file…</button>
          </div>
        </label>

        <label className="field">
          <span className="field-label">Tên hiển thị</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className="input" placeholder="Ví dụ: Valorant" autoFocus={!!editing} />
        </label>

        <div className="field">
          <span className="field-label">Loại</span>
          <div className="segmented" role="radiogroup">
            {(Object.keys(TYPE_LABEL) as ItemType[]).map((t) => (
              <button type="button" key={t} role="radio" aria-checked={type === t}
                className={type === t ? "is-active" : ""} onClick={() => setType(t)}>
                {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">Xe trưng bày</span>
          <select className="select" value={cars.some((c) => c.id === car) ? car : ""} onChange={(e) => setCar(e.target.value)}>
            <option value="">Xe tự dựng (chọn màu bên dưới)</option>
            {cars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {cars.length === 0 && <span className="field-hint">Gara chưa có xe. Nhập xe ở nút ⋯ → Đổi xe.</span>}
        </label>

        {!cars.some((c) => c.id === car) && <div className="field">
          <span className="field-label">Màu sơn xe</span>
          <div className="swatches" role="radiogroup">
            {CAR_COLORS.map((c) => {
              const current = color ?? (editing ? defaultCarColor(editing.id + editing.name) : undefined);
              return (
                <button type="button" key={c.id} role="radio" aria-checked={current === c.hex} aria-label={c.label} title={c.label}
                  className={`swatch ${current === c.hex ? "is-active" : ""}`} style={{ background: c.hex }}
                  onClick={() => setColor(c.hex)} />
              );
            })}
          </div>
        </div>}

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Hủy</button>
          <button type="submit" className="btn btn-primary" disabled={!valid}>{editing ? "Lưu" : "Thêm"}</button>
        </div>
      </form>
    </div>
  );
}
