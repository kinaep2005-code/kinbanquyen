import { useEffect, useState } from "react";
import type { RiotAccount } from "../library/types";
import type { useAccounts } from "../library/useAccounts";

type Props = {
  open: boolean;
  api: ReturnType<typeof useAccounts>;
  onClose: () => void;
  notify: (m: string) => void;
};

type Form = { id?: string; label: string; username: string; password: string };
const EMPTY: Form = { label: "", username: "", password: "" };

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const COPY = "M9 9h10v10H9zM5 15V5h10";
const KEY = "M14 10a4 4 0 1 0-3.5 4L12 15.5h2V18h2.5v2.5H20V17l-6.3-6.3";
const EDIT = "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4";
const TRASH = "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12";
const EYE = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";

/** Bảng "Tài khoản Riot": lưu nhiều tài khoản, bấm Đăng nhập là tự điền vào Riot Client. */
export function AccountsPanel({ open, api, onClose, notify }: Props) {
  const [form, setForm] = useState<Form | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm(api.accounts.length ? null : { ...EMPTY });
    setConfirm(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  const sorted = [...api.accounts].sort((a, b) => (b.lastUsed ?? 0) - (a.lastUsed ?? 0) || a.addedAt - b.addedAt);

  const edit = (a: RiotAccount) => {
    setShowPw(false);
    setForm({ id: a.id, label: a.label, username: a.username, password: "" });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.username.trim() || (!form.id && !form.password)) return;
    try {
      await api.save({ id: form.id, label: form.label.trim() || form.username.trim(), username: form.username.trim(), password: form.password || undefined });
      notify(form.id ? "Đã lưu thay đổi" : "Đã lưu tài khoản");
      setForm(null);
    } catch (err) {
      notify(`Không lưu được: ${err}`);
    }
  };

  const toggleShow = async () => {
    if (!form) return;
    if (!showPw && form.id && !form.password) {
      try {
        const pw = await api.reveal(form.id);
        setForm({ ...form, password: pw });
      } catch (err) {
        return notify(`${err}`);
      }
    }
    setShowPw((v) => !v);
  };

  const signIn = async (a: RiotAccount) => {
    setBusy(a.id);
    notify(`Đang đăng nhập ${a.label}… đừng bấm chuột hay gõ phím vài giây`);
    try {
      await api.signIn(a);
      notify(`Đã điền tài khoản ${a.label} vào Riot Client`);
    } catch (err) {
      notify(`${err}`);
    } finally {
      setBusy(null);
    }
  };

  const copy = async (what: "user" | "pass", a: RiotAccount) => {
    try {
      if (what === "user") await navigator.clipboard.writeText(a.username);
      else await api.copyPassword(a.id);
      notify(what === "user" ? "Đã chép tên đăng nhập" : "Đã chép mật khẩu (tự xóa khỏi clipboard sau 30 giây)");
    } catch (err) {
      notify(`Không chép được: ${err}`);
    }
  };

  return (
    <aside className={`drawer garage accounts ${open ? "is-open" : ""}`} aria-hidden={!open} aria-label="Tài khoản Riot">
      <div className="drawer-head">
        <h2>Tài khoản Riot</h2>
        <button className="btn" onClick={onClose}>Đóng</button>
      </div>
      <p className="garage-for">Lưu nhiều tài khoản, bấm <strong>Đăng nhập</strong> là app tự điền vào Riot Client.</p>

      {form ? (
        <form className="acc-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">Tên gợi nhớ</span>
            <input className="input" value={form.label} placeholder="Ví dụ: Acc chính, Acc smurf" onChange={(e) => setForm({ ...form, label: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Tên đăng nhập Riot</span>
            <input className="input" value={form.username} autoComplete="off" spellCheck={false} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Mật khẩu</span>
            <div className="field-row">
              <input className="input" type={showPw ? "text" : "password"} value={form.password} autoComplete="new-password"
                placeholder={form.id ? "Để trống nếu giữ nguyên" : ""} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <button type="button" className="icon-btn" onClick={toggleShow} aria-label={showPw ? "Ẩn mật khẩu" : "Hiện mật khẩu"} title={showPw ? "Ẩn" : "Hiện"}><Icon d={EYE} /></button>
            </div>
          </label>
          <div className="modal-actions">
            {api.accounts.length > 0 && <button type="button" className="btn" onClick={() => setForm(null)}>Hủy</button>}
            <button type="submit" className="btn btn-primary" disabled={!form.username.trim() || (!form.id && !form.password)}>{form.id ? "Lưu" : "Lưu tài khoản"}</button>
          </div>
        </form>
      ) : (
        <>
          <ul className="acc-list">
            {sorted.map((a, i) => (
              <li key={a.id} className="acc" style={{ "--i": Math.min(i, 24) } as React.CSSProperties}>
                <div className="acc-info">
                  <div className="acc-label">{a.label}</div>
                  <div className="acc-user">{a.username}</div>
                </div>
                <div className="acc-actions">
                  <button className="btn btn-primary acc-go" onClick={() => signIn(a)} disabled={!!busy}>{busy === a.id ? "Đang điền…" : "Đăng nhập"}</button>
                  <div className="acc-tools">
                    <button className="icon-btn" title="Chép tên đăng nhập" aria-label={`Chép tên đăng nhập ${a.label}`} onClick={() => copy("user", a)}><Icon d={COPY} /></button>
                    <button className="icon-btn" title="Chép mật khẩu" aria-label={`Chép mật khẩu ${a.label}`} onClick={() => copy("pass", a)}><Icon d={KEY} /></button>
                    <button className="icon-btn" title="Sửa" aria-label={`Sửa ${a.label}`} onClick={() => edit(a)}><Icon d={EDIT} /></button>
                    <button className={`icon-btn ${confirm === a.id ? "is-danger" : ""}`} title={confirm === a.id ? "Bấm lần nữa để xóa" : "Xóa"} aria-label={`Xóa ${a.label}`}
                      onClick={() => (confirm === a.id ? api.remove(a.id).then(() => notify(`Đã xóa ${a.label}`)) : setConfirm(a.id))}>
                      {confirm === a.id ? <span className="icon-btn-text">Xóa?</span> : <Icon d={TRASH} />}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="music-add">
            <button className="btn btn-primary" onClick={() => { setShowPw(false); setForm({ ...EMPTY }); }}>+ Thêm tài khoản</button>
            <button className="btn" onClick={() => api.openClient().catch((e) => notify(`${e}`))}>Mở Riot Client</button>
          </div>
        </>
      )}

      <div className="acc-notes">
        <p><b>Tự đăng nhập khi bấm CHƠI:</b> chọn tài khoản ở nút “TÀI KHOẢN” cạnh nút CHƠI. Riot Client chưa mở thì app đợi nó hiện màn đăng nhập rồi tự điền; đang mở sẵn thì app hỏi bạn trước. Nên bỏ tick “Duy trì đăng nhập” trong Riot Client để lần nào cũng vào đúng tài khoản đã chọn.</p>
        <p><b>Cách dùng:</b> Riot Client cần đang ở màn đăng nhập. Nếu đang vào acc khác thì Đăng xuất trong Riot Client trước (bỏ tick "Duy trì đăng nhập" để đổi acc nhanh hơn). Khi app đang điền thì đừng bấm chuột hay gõ phím.</p>
        <p><b>An toàn:</b> mật khẩu lưu trong Windows Credential Manager, mã hóa theo tài khoản Windows của bạn; không nằm trong file của app, không gửi đi đâu. App chỉ gõ phím vào cửa sổ Riot Client như bạn tự gõ, và tự dừng nếu cửa sổ khác nhảy lên. Không đọc, không sửa file game, không đụng tới VALORANT hay Vanguard.</p>
      </div>
    </aside>
  );
}
