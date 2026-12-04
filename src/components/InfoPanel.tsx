import { useEffect, useRef, useState } from "react";
import { TYPE_LABEL, type LibraryItem } from "../library/types";
import { timeAgo } from "../lib/time";

type Props = {
  item: LibraryItem | null; // null = đang chọn thẻ "Thêm"
  position: string; // "3 / 12"
  onLaunch: () => void;
  onAdd: () => void;
  onEdit: () => void;
  onCover: () => void;
  onModel: () => void;
  onModelFlip: () => void;
  onModelReset: () => void;
  onReveal: () => void;
  onRemove: () => void;
};

/** Bảng thông tin góc dưới trái: tên, loại, nút CHƠI và menu thao tác. */
export function InfoPanel({ item, position, onLaunch, onAdd, onEdit, onCover, onModel, onModelFlip, onModelReset, onReveal, onRemove }: Props) {
  const [menu, setMenu] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(false);
    setConfirmDel(false);
  }, [item?.id]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  if (!item) {
    return (
      <div className="info" key="add">
        <div className="eyebrow">Thư viện · {position}</div>
        <h1 className="info-name">Thêm game, app<br />hoặc công cụ</h1>
        <div className="info-meta">Chọn file .exe hoặc shortcut trên máy. Ảnh bìa có thể đổi sau.</div>
        <div className="info-actions">
          <button className="play-btn" onClick={onAdd}>+ THÊM</button>
        </div>
      </div>
    );
  }

  const run = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  return (
    <div className="info" key={item.id}>
      <div className="eyebrow">{TYPE_LABEL[item.type]} · {position}</div>
      <h1 className="info-name">{item.name}</h1>
      <div className="info-meta">
        <span>{timeAgo(item.lastLaunched)}</span>
        <span className="info-path" title={item.path}>{item.path}</span>
      </div>
      <div className="info-actions" ref={ref}>
        <button className="play-btn" onClick={onLaunch}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M7 4.5l13 7.5-13 7.5z" fill="currentColor" /></svg>
          {item.type === "game" ? "CHƠI" : "MỞ"}
        </button>
        <button className="ghost-btn" onClick={() => setMenu((v) => !v)} aria-label="Thao tác khác" aria-expanded={menu}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="currentColor">
            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
        {item.type === "game" && <span className="soon-chip" title="Tự đổi cấu hình chuột, phím khi bật game">Hồ sơ chuột/phím · sắp có</span>}

        {menu && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={run(onCover)}>Đổi ảnh bìa</button>
            <button role="menuitem" onClick={run(onModel)}>{item.model ? "Đổi mẫu xe 3D…" : "Nhập mẫu xe 3D (.glb, .zip)…"}</button>
            {item.model && <button role="menuitem" onClick={run(onModelFlip)}>Xoay mẫu xe 180°</button>}
            {item.model && <button role="menuitem" onClick={run(onModelReset)}>Dùng lại xe mặc định</button>}
            <button role="menuitem" onClick={run(onEdit)}>Sửa tên, loại, màu xe</button>
            <button role="menuitem" onClick={run(onReveal)}>Mở thư mục chứa file</button>
            <button role="menuitem" className="danger"
              onClick={() => (confirmDel ? run(onRemove)() : setConfirmDel(true))}>
              {confirmDel ? "Bấm lần nữa để xóa" : "Xóa khỏi thư viện"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
