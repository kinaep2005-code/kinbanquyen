import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../lib/env";
import { useInk } from "../lib/useInk";
import { TYPE_LABEL, type Category, type FoundItem, type ItemType, type LibraryItem } from "../library/types";

type Props = {
  open: boolean;
  existing: LibraryItem[];
  onClose: () => void;
  onAdd: (items: FoundItem[]) => Promise<void>;
};

/** Dữ liệu giả khi xem trên trình duyệt. */
const DEMO: FoundItem[] = [
  { name: "Counter-Strike 2", path: "steam://rungameid/730", kind: "game", source: "steam", cover: "x", hero: "x", suggested: true },
  { name: "Grand Theft Auto V", path: "steam://rungameid/271590", kind: "game", source: "steam", cover: "x", suggested: true },
  { name: "Rocket League", path: "com.epicgames.launcher://apps/x", kind: "game", source: "epic", suggested: true },
  { name: "VALORANT", path: "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Riot Games\\VALORANT.lnk", kind: "game", source: "shortcut", suggested: true },
  { name: "League of Legends", path: "C:\\…\\Riot Games\\League of Legends.lnk", kind: "game", source: "shortcut", suggested: true },
  { name: "Logitech G HUB", path: "C:\\…\\Logitech G HUB.lnk", kind: "tool", source: "shortcut", suggested: true },
  { name: "NVIDIA App", path: "C:\\…\\NVIDIA App.lnk", kind: "tool", source: "shortcut", suggested: true },
  { name: "Discord", path: "C:\\…\\Discord.lnk", kind: "app", source: "shortcut", suggested: true },
  { name: "OBS Studio", path: "C:\\…\\OBS Studio.lnk", kind: "app", source: "shortcut", suggested: true },
  { name: "Google Chrome", path: "C:\\…\\Google Chrome.lnk", kind: "app", source: "shortcut", suggested: false },
  { name: "Notepad++", path: "C:\\…\\Notepad++.lnk", kind: "app", source: "shortcut", suggested: false },
  { name: "Steam", path: "C:\\…\\Steam.lnk", kind: "app", source: "shortcut", suggested: false },
];

const SOURCE_LABEL: Record<FoundItem["source"], string> = { steam: "Steam", epic: "Epic", shortcut: "Shortcut" };
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

type Row = FoundItem & { have: boolean };

/** Quét máy rồi cho chọn những game/app muốn đưa vào showroom. */
export function ScanDialog({ open, existing, onClose, onAdd }: Props) {
  const [state, setState] = useState<"idle" | "scanning" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [kinds, setKinds] = useState<Record<string, ItemType>>({});
  const [filter, setFilter] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const ink = useInk<HTMLDivElement>(`${filter}|${state}|${rows.length}`);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setState("scanning");
    setFilter("all");
    setQuery("");
    const haveNames = new Set(existing.map((e) => key(e.name)));
    const havePaths = new Set(existing.map((e) => e.path.toLowerCase()));
    (isTauri ? invoke<FoundItem[]>("scan_games") : new Promise<FoundItem[]>((r) => setTimeout(() => r(DEMO), 500)))
      .then((found) => {
        if (!alive) return;
        const list = found.map((f) => ({ ...f, have: haveNames.has(key(f.name)) || havePaths.has(f.path.toLowerCase()) }));
        setRows(list);
        setPicked(new Set(list.filter((r) => r.suggested && !r.have).map((r) => r.path)));
        setKinds({});
        setState("done");
      })
      .catch((e) => {
        if (!alive) return;
        setError(String(e));
        setState("error");
      });
    return () => {
      alive = false;
    };
    // chỉ quét lại mỗi lần mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const kindOf = (r: Row) => kinds[r.path] ?? r.kind;
  const counts = useMemo(() => {
    const c: Record<Category, number> = { all: 0, game: 0, app: 0, tool: 0 };
    rows.forEach((r) => {
      if (r.have) return;
      c.all++;
      c[kinds[r.path] ?? r.kind]++;
    });
    return c;
  }, [rows, kinds]);

  const q = key(query);
  const visible = rows.filter((r) => (filter === "all" || kindOf(r) === filter) && (!q || key(r.name).includes(q)));
  const selectable = visible.filter((r) => !r.have);
  const allOn = selectable.length > 0 && selectable.every((r) => picked.has(r.path));
  const chosen = rows.filter((r) => !r.have && picked.has(r.path));

  const toggle = (path: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(path)) n.delete(path);
      else n.add(path);
      return n;
    });
  const toggleAll = () =>
    setPicked((s) => {
      const n = new Set(s);
      selectable.forEach((r) => (allOn ? n.delete(r.path) : n.add(r.path)));
      return n;
    });

  const submit = async () => {
    setBusy(true);
    try {
      await onAdd(chosen.map(({ have: _have, ...f }) => ({ ...f, kind: kinds[f.path] ?? f.kind })));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal scan" role="dialog" aria-label="Quét game và ứng dụng trên máy">
        <div className="scan-head">
          <div>
            <h2 className="modal-title">Quét máy</h2>
            <p className="scan-sub">Steam, Epic Games và shortcut trong Start Menu / Desktop (Riot, Battle.net, phần mềm chuột phím…)</p>
          </div>
        </div>

        {state === "scanning" && <div className="scan-empty"><span className="spinner" aria-hidden /> Đang quét…</div>}
        {state === "error" && <div className="scan-empty is-error">Không quét được: {error}</div>}
        {state === "done" && rows.length === 0 && <div className="scan-empty">Không tìm thấy game hay ứng dụng nào. Bạn vẫn thêm tay được bằng nút + Thêm.</div>}

        {state === "done" && rows.length > 0 && (
          <>
            <div className="scan-tools">
              <div className="tabs scan-tabs has-ink" role="tablist" ref={ink.ref}>
                <span className="tab-ink" style={ink.style} aria-hidden />
                {(["all", "game", "app", "tool"] as Category[]).map((c) => (
                  <button key={c} role="tab" aria-selected={filter === c} className={`tab ${filter === c ? "is-active" : ""}`} onClick={() => setFilter(c)}>
                    {c === "all" ? "Tất cả" : TYPE_LABEL[c]} <span className="tab-count">{counts[c]}</span>
                  </button>
                ))}
              </div>
              <input className="input scan-search" placeholder="Lọc theo tên…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>

            <div className="scan-list" role="list">
              <label className="scan-row scan-all">
                <input type="checkbox" checked={allOn} onChange={toggleAll} disabled={!selectable.length} />
                <span className="scan-name">{allOn ? "Bỏ chọn" : "Chọn"} tất cả trong danh sách này</span>
              </label>
              {visible.map((r, i) => (
                <div key={r.path} role="listitem" style={{ "--i": Math.min(i, 24) } as React.CSSProperties} className={`scan-row ${r.have ? "is-have" : ""} ${picked.has(r.path) && !r.have ? "is-on" : ""}`}>
                  <input type="checkbox" aria-label={r.name} checked={r.have || picked.has(r.path)} disabled={r.have} onChange={() => toggle(r.path)} />
                  <button type="button" className="scan-main" onClick={() => !r.have && toggle(r.path)} disabled={r.have}>
                    <span className="scan-name">{r.name}</span>
                    <span className="scan-meta">
                      <span className={`badge badge-${r.source}`}>{SOURCE_LABEL[r.source]}</span>
                      {r.cover && <span className="scan-flag">có ảnh bìa</span>}
                      {r.have && <span className="scan-flag">đã có trong thư viện</span>}
                    </span>
                  </button>
                  <select className="select scan-kind" aria-label={`Loại của ${r.name}`} value={kindOf(r)} disabled={r.have}
                    onChange={(e) => setKinds((k) => ({ ...k, [r.path]: e.target.value as ItemType }))}>
                    {(Object.keys(TYPE_LABEL) as ItemType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </select>
                </div>
              ))}
              {visible.length === 0 && <div className="scan-empty small">Không có mục nào khớp.</div>}
            </div>
          </>
        )}

        <div className="modal-actions scan-actions">
          <span className="scan-count">{state === "done" && rows.length > 0 ? `Đã chọn ${chosen.length}` : ""}</span>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Hủy</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy || chosen.length === 0}>
            {busy ? "Đang thêm…" : `Thêm ${chosen.length || ""} mục`.replace("  ", " ")}
          </button>
        </div>
      </div>
    </div>
  );
}
