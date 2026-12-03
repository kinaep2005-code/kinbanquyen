import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { exit } from "@tauri-apps/plugin-process";
import { isTauri } from "../../lib/env";
import { useCockpit } from "../../lib/cockpit";
import type { UpdaterState } from "../../lib/useUpdater";

function updateText(s: UpdaterState) {
  switch (s.status) {
    case "idle": return "Chưa kiểm tra";
    case "checking": return "Đang kiểm tra…";
    case "uptodate": return "Bạn đang dùng bản mới nhất";
    case "available": return `Có bản mới ${s.version}`;
    case "downloading": return `Đang tải bản ${s.version}… ${Math.round(s.progress * 100)}%`;
    case "error": return `Lỗi: ${s.message}`;
  }
}

export function SettingsApp() {
  const { autostart, updater } = useCockpit();
  const [version, setVersion] = useState("dev");

  useEffect(() => {
    if (isTauri) getVersion().then(setVersion).catch(() => {});
  }, []);

  const busy = updater.state.status === "checking" || updater.state.status === "downloading";

  return (
    <div className="settings">
      <section className="setting">
        <div>
          <div className="setting-title">Khởi động cùng máy tính</div>
          <div className="setting-desc">Cockpit tự chạy và nằm sẵn dưới khay hệ thống</div>
        </div>
        <button role="switch" aria-checked={autostart.enabled} aria-label="Khởi động cùng máy tính"
          className={`switch ${autostart.enabled ? "is-on" : ""}`} onClick={autostart.toggle}>
          <span className="switch-knob" />
        </button>
      </section>

      <section className="setting">
        <div>
          <div className="setting-title">Cập nhật · phiên bản {version}</div>
          <div className={`setting-desc ${updater.state.status === "error" ? "is-error" : ""}`}>
            {updateText(updater.state)}
          </div>
        </div>
        <div className="setting-actions">
          <button className="btn" onClick={updater.checkNow} disabled={busy}>Kiểm tra</button>
          {updater.state.status === "available" && (
            <button className="btn btn-primary" onClick={updater.install}>Cập nhật & khởi động lại</button>
          )}
        </div>
      </section>

      <section className="setting">
        <div>
          <div className="setting-title">Thoát hẳn</div>
          <div className="setting-desc">Nút ✕ chỉ ẩn app xuống khay. Muốn tắt hoàn toàn thì bấm ở đây.</div>
        </div>
        <button className="btn btn-danger" onClick={() => isTauri && exit(0)}>Thoát Cockpit</button>
      </section>
    </div>
  );
}
