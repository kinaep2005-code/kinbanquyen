import { useEffect } from "react";
import type { LibraryItem, RiotAccount } from "../library/types";

type Props = {
  ask: { item: LibraryItem; acc: RiotAccount } | null;
  onSignIn: () => void;
  onPlay: () => void;
  onCancel: () => void;
};

/** Riot Client đang mở sẵn: không biết đang ở màn đăng nhập hay đã đăng nhập rồi, nên hỏi bạn. */
export function RiotChoice({ ask, onSignIn, onPlay, onCancel }: Props) {
  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") onCancel();
      else onSignIn();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ask, onSignIn, onCancel]);

  if (!ask) return null;
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" role="dialog" aria-label="Riot Client đang mở">
        <h2 className="modal-title">Riot Client đang mở sẵn</h2>
        <p className="riot-ask">
          Nếu Riot Client đang ở <b>màn đăng nhập</b>, app sẽ điền tài khoản <b>{ask.acc.label}</b> rồi mở {ask.item.name}.
          Nếu bạn <b>đã đăng nhập sẵn</b> thì chọn “Chơi luôn”.
        </p>
        <p className="riot-ask small">Muốn đổi sang tài khoản khác: đăng xuất trong Riot Client trước, rồi bấm “Đăng nhập”.</p>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>Hủy</button>
          <button type="button" className="btn" data-sfx="off" onClick={onPlay}>Chơi luôn</button>
          <button type="button" className="btn btn-primary" data-sfx="off" onClick={onSignIn} autoFocus>Đăng nhập {ask.acc.label}</button>
        </div>
      </div>
    </div>
  );
}
