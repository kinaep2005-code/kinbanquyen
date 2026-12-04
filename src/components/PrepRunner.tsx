import { useEffect, useRef, useState } from "react";
import type { LibraryItem, PrepStep } from "../library/types";

type Props = {
  item: LibraryItem | null;
  /** mở app/file/link của một bước; ném lỗi nếu không mở được */
  openTarget: (path: string) => Promise<void>;
  onDone: (item: LibraryItem) => void;
  onCancel: () => void;
};

/** Chạy các bước "Trước khi chơi" lần lượt, xong thì gọi onDone để mở game. */
export function PrepRunner({ item, openTarget, onDone, onCancel }: Props) {
  const steps: PrepStep[] = item?.prep ?? [];
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState("");
  const finished = useRef(false);

  useEffect(() => {
    setAt(0);
    setError("");
    finished.current = false;
  }, [item]);

  const next = () => setAt((i) => i + 1);

  // chạy bước hiện tại
  useEffect(() => {
    if (!item) return;
    if (at >= steps.length) {
      if (!finished.current) {
        finished.current = true;
        onDone(item);
      }
      return;
    }
    const s = steps[at];
    setError("");
    if (s.kind !== "open") return;
    let alive = true;
    let timer: number | undefined;
    openTarget(s.path)
      .then(() => {
        if (!alive) return;
        let n = s.wait;
        setLeft(n);
        if (n <= 0) return next();
        timer = window.setInterval(() => {
          n -= 1;
          setLeft(n);
          if (n <= 0) {
            window.clearInterval(timer);
            next();
          }
        }, 1000);
      })
      .catch((e) => alive && setError(`Không mở được ${s.name}: ${e}`));
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, at]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      // chặn luôn phím này, không cho nó tới phím tắt của màn chính (Enter = mở game)
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.key === "Escape") onCancel();
      else if (e.key === "Enter" && steps[at]?.kind === "confirm") next();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [item, at, steps, onCancel]);

  if (!item || at >= steps.length) return null;
  const cur = steps[at];

  return (
    <div className="modal-scrim">
      <div className="modal runner" role="dialog" aria-label={`Chuẩn bị chơi ${item.name}`}>
        <div className="eyebrow">Chuẩn bị · {item.name}</div>
        <ol className="runner-steps">
          {steps.map((s, i) => (
            <li key={s.id} className={i < at ? "is-done" : i === at ? "is-on" : ""}>
              <span className="runner-dot">{i < at ? "✓" : i + 1}</span>
              <span>{s.kind === "open" ? `Mở ${s.name}` : s.text}</span>
            </li>
          ))}
          <li><span className="runner-dot">▶</span><span>Mở {item.name}</span></li>
        </ol>

        <div className="runner-now">
          {error ? (
            <span className="is-error">{error}</span>
          ) : cur.kind === "open" ? (
            <><span className="spinner" aria-hidden /> Đang mở {cur.name}{left > 0 ? `… đợi ${left} giây` : "…"}</>
          ) : (
            <strong>{cur.text}</strong>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onCancel}>Hủy</button>
          {(cur.kind === "open" || error) && <button type="button" className="btn" onClick={next}>Bỏ qua bước này</button>}
          {cur.kind === "confirm" && !error && <button type="button" className="btn btn-primary" data-sfx="off" onClick={next} autoFocus>Xong, chơi tiếp</button>}
        </div>
      </div>
    </div>
  );
}
