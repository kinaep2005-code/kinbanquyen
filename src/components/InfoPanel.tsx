import { useEffect, useRef, useState } from "react";
import { TYPE_LABEL, type LibraryItem, type RiotAccount } from "../library/types";
import { timeAgo } from "../lib/time";

type Props = {
  item: LibraryItem | null; // null = đang chọn thẻ "Thêm"
  position: string; // "3 / 12"
  onLaunch: () => void;
  onAdd: () => void;
  onScan: () => void;
  onEdit: () => void;
  onCover: () => void;
  onCar: () => void;
  /** số tài khoản Riot đã lưu; null = không phải game Riot (ẩn nút) */
  /** game Riot: danh sách tài khoản đã lưu (null nếu không phải game Riot) */
  riotAccounts: RiotAccount[] | null;
  /** chọn tài khoản tự đăng nhập khi bấm CHƠI (undefined = không tự đăng nhập) */
  onPickAccount: (id: string | undefined) => void;
  onAccounts: () => void;
  onPrep: () => void;
  onReveal: () => void;
  onRemove: () => void;
};

/** Bảng thông tin góc dưới trái: tên, loại, nút CHƠI và menu thao tác. */
export function InfoPanel({ item, position, onLaunch, onAdd, onScan, onEdit, onCover, onCar, riotAccounts, onPickAccount, onAccounts, onPrep, onReveal, onRemove }: Props) {
  const [menu, setMenu] = useState(false);
  const [accMenu, setAccMenu] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(false);
    setAccMenu(false);
    setConfirmDel(false);
  }, [item?.id]);

  useEffect(() => {
    if (!menu && !accMenu) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        setMenu(false);
        setAccMenu(false);
      }
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu, accMenu]);

  if (!item) {
    return (
      <div className="info" key="add">
        <div className="eyebrow">Thư viện · {position}</div>
        <h1 className="info-name">Thêm game, app<br />hoặc công cụ</h1>
        <div className="info-meta">Quét máy để tìm game Steam, Epic, Riot… và app đã cài, hoặc tự chọn file .exe / shortcut.</div>
        <div className="info-actions">
          <button className="play-btn" onClick={onScan}>QUÉT MÁY</button>
          <button className="btn btn-secondary" onClick={onAdd}>+ CHỌN FILE</button>
        </div>
      </div>
    );
  }

  const chosen = riotAccounts?.find((a) => a.id === item.account);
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
        <button className="ghost-btn" onClick={() => { setAccMenu(false); setMenu((v) => !v); }} aria-label="Thao tác khác" aria-expanded={menu}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="currentColor">
            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
        {riotAccounts !== null && (
          <span className="acc-wrap">
          <button className={`btn btn-secondary is-small acc-pick ${chosen ? "is-set" : ""}`} aria-expanded={accMenu}
            onClick={() => { setMenu(false); riotAccounts.length ? setAccMenu((v) => !v) : onAccounts(); }}
            title={chosen ? `Bấm CHƠI sẽ tự đăng nhập ${chosen.label}` : "Chọn tài khoản tự đăng nhập khi bấm CHƠI"}>
            <span className="acc-pick-label">{chosen ? "TK" : "TÀI KHOẢN"}</span>
            {chosen && <span className="acc-pick-name">{chosen.label}</span>}
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden className="acc-pick-caret"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          {accMenu && (
          <div className="menu acc-menu" role="menu" aria-label="Chọn tài khoản">
            <div className="menu-head">Bấm CHƠI sẽ tự đăng nhập</div>
            <div className="acc-menu-list">
            {(riotAccounts ?? []).map((a) => (
              <button key={a.id} role="menuitemradio" aria-checked={a.id === item.account}
                className={a.id === item.account ? "is-on" : ""} onClick={() => { setAccMenu(false); onPickAccount(a.id); }}>
                <span className="menu-dot" aria-hidden />
                <span className="menu-main">{a.label}<small>{a.username}</small></span>
              </button>
            ))}
            <button role="menuitemradio" aria-checked={!chosen} className={!chosen ? "is-on" : ""} onClick={() => { setAccMenu(false); onPickAccount(undefined); }}>
              <span className="menu-dot" aria-hidden />
              <span className="menu-main">Không tự đăng nhập</span>
            </button>
            </div>
            <div className="menu-sep" />
            <button role="menuitem" onClick={() => { setAccMenu(false); onAccounts(); }}>Quản lý tài khoản…</button>
          </div>
          )}
          </span>
        )}
        {!!item.prep?.length && (
          <button className="prep-chip" onClick={onPrep} title="Các bước làm trước khi mở">
            {item.prep.length} bước trước khi {item.type === "game" ? "chơi" : "mở"}
          </button>
        )}
        {item.type === "game" && riotAccounts === null && !item.prep?.length && <span className="soon-chip" title="Tự đổi cấu hình chuột, phím khi bật game">Hồ sơ chuột/phím · sắp có</span>}

        {menu && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={run(onCover)}>Đổi ảnh bìa</button>
            <button role="menuitem" onClick={run(onCar)}>Đổi xe…</button>
            <button role="menuitem" onClick={run(onPrep)}>Trước khi {item.type === "game" ? "chơi" : "mở"} (VPN, app phụ…)</button>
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
