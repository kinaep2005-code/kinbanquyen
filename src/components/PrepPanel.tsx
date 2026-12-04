import { useEffect, useState } from "react";
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { isTauri } from "../lib/env";
import { newId } from "../library/persisted";
import type { LibraryItem, PrepStep } from "../library/types";
import { nameFromPath } from "./ItemDialog";

type Props = {
  item: LibraryItem | null;
  onClose: () => void;
  onChange: (steps: PrepStep[]) => void;
  notify: (m: string) => void;
};

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const UP = "M12 19V5M6 11l6-6 6 6";
const DOWN = "M12 5v14M6 13l6 6 6-6";
const TRASH = "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12";

async function chooseProgram(): Promise<string | null> {
  if (!isTauri) return "C:\\Program Files\\Hola\\app\\Hola.exe";
  const p = await pickFile({
    multiple: false,
    directory: false,
    title: "Chọn app cần mở trước (VPN, app phụ…)",
    filters: [{ name: "Chương trình, shortcut", extensions: ["exe", "lnk", "url", "bat", "cmd"] }],
  });
  return typeof p === "string" ? p : null;
}

/** Bảng "Trước khi chơi": danh sách bước làm trước khi mở game, mỗi game một danh sách riêng. */
export function PrepPanel({ item, onClose, onChange, notify }: Props) {
  const open = !!item;
  const steps = item?.prep ?? [];
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!open) return;
    setDraft("");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const set = (next: PrepStep[]) => onChange(next);
  const patch = (id: string, p: Partial<PrepStep>) => set(steps.map((s) => (s.id === id ? ({ ...s, ...p } as PrepStep) : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const n = [...steps];
    [n[i], n[j]] = [n[j], n[i]];
    set(n);
  };

  const addOpen = async (withVpnReminder = false) => {
    try {
      const path = await chooseProgram();
      if (!path) return;
      const name = nameFromPath(path) || "App";
      const add: PrepStep[] = [{ id: newId(), kind: "open", name, path, wait: 4 }];
      if (withVpnReminder) add.push({ id: newId(), kind: "confirm", text: `Bấm Connect trong ${name} và đợi báo đã kết nối` });
      set([...steps, ...add]);
    } catch (e) {
      notify(`Không chọn được file: ${e}`);
    }
  };
  const addConfirm = () => {
    const text = draft.trim();
    if (!text) return;
    set([...steps, { id: newId(), kind: "confirm", text }]);
    setDraft("");
  };

  return (
    <aside className={`drawer garage prep ${open ? "is-open" : ""}`} aria-hidden={!open} aria-label="Trước khi chơi">
      <div className="drawer-head">
        <h2>Trước khi chơi</h2>
        <button className="btn" onClick={onClose}>Đóng</button>
      </div>
      <p className="garage-for">Mỗi lần bấm CHƠI <strong>{item?.name}</strong>, app sẽ làm lần lượt các bước dưới đây rồi mới mở game.</p>

      {steps.length === 0 ? (
        <div className="prep-empty">Chưa có bước nào. Bấm CHƠI sẽ mở game luôn.</div>
      ) : (
        <ol className="prep-list">
          {steps.map((s, i) => (
            <li key={s.id} className="prep-step">
              <span className="prep-no">{i + 1}</span>
              <div className="prep-body">
                {s.kind === "open" ? (
                  <>
                    <div className="prep-title">Mở <input className="prep-inline" value={s.name} aria-label="Tên app" onChange={(e) => patch(s.id, { name: e.target.value })} /></div>
                    <div className="prep-path" title={s.path}>{s.path}</div>
                    <label className="prep-wait">
                      rồi đợi
                      <input className="input prep-num" type="number" min={0} max={120} value={s.wait}
                        onChange={(e) => patch(s.id, { wait: Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0))) })} />
                      giây
                    </label>
                  </>
                ) : (
                  <>
                    <div className="prep-title">Nhắc rồi đợi bạn bấm “Xong”</div>
                    <textarea className="input prep-text" rows={2} value={s.text} aria-label="Lời nhắc" onChange={(e) => patch(s.id, { text: e.target.value })} />
                  </>
                )}
              </div>
              <div className="prep-tools">
                <button className="icon-btn" title="Lên" aria-label="Chuyển lên" disabled={i === 0} onClick={() => move(i, -1)}><Icon d={UP} /></button>
                <button className="icon-btn" title="Xuống" aria-label="Chuyển xuống" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><Icon d={DOWN} /></button>
                <button className="icon-btn" title="Xóa bước" aria-label="Xóa bước" onClick={() => set(steps.filter((x) => x.id !== s.id))}><Icon d={TRASH} /></button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="prep-add">
        <button className="btn btn-primary" onClick={() => addOpen(true)}>+ Bật VPN trước</button>
        <button className="btn" onClick={() => addOpen(false)}>+ Mở app khác</button>
      </div>
      <form className="prep-remind" onSubmit={(e) => { e.preventDefault(); addConfirm(); }}>
        <input className="input" placeholder="Thêm lời nhắc, vd: Cắm tay cầm" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn" type="submit" disabled={!draft.trim()}>Thêm</button>
      </form>

      <div className="acc-notes">
        <p><b>Bật VPN trước</b>: chọn file của VPN (vd Hola VPN trong Start Menu hoặc Desktop). App sẽ mở VPN, đợi vài giây rồi nhắc bạn bấm Connect.</p>
        <p>App không tự bấm Connect giúp được, vì mỗi bản VPN đặt nút một chỗ và có thể đổi sau mỗi lần cập nhật. Bấm nhầm chỗ còn tệ hơn. Bạn bấm Connect, thấy đã kết nối thì bấm <b>Xong</b>, game sẽ mở ngay.</p>
      </div>
    </aside>
  );
}
