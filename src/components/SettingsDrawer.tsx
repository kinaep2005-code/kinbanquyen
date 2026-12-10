import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { exit } from "@tauri-apps/plugin-process";
import { isTauri } from "../lib/env";
import type { UpdaterState } from "../lib/useUpdater";
import { invoke } from "@tauri-apps/api/core";
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { load, save } from "../lib/storage";
import { ENGINE_SOUNDS, getSfxSettings, setSfxSettings, sfx, type EngineSound } from "../lib/sfx";
import { DAY_MODES, WEATHER_MODES, getDayMode, getWeatherMode, setDayMode, setWeatherMode, type DayMode, type WeatherMode } from "../showroom/garage/garden/weather";
import { getWeatherSound, setWeatherSound } from "../lib/weatherSound";
import { FPS_OPTIONS, QUALITY_OPTIONS, setPerf, usePerf, type Quality } from "../lib/perf";

type Props = {
  open: boolean;
  onClose: () => void;
  autostart: { enabled: boolean; toggle: () => void };
  updater: { state: UpdaterState; checkNow: () => void; install: () => void };
};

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

export function SettingsDrawer({ open, onClose, autostart, updater }: Props) {
  const [version, setVersion] = useState("dev");
  const [fx, setFx] = useState(getSfxSettings);
  const updateFx = (next: Partial<typeof fx>) => {
    setSfxSettings(next);
    setFx(getSfxSettings());
  };

  const [introOn, setIntroOn] = useState(() => load<boolean>("cockpit.intro", true));
  const [weather, setWeather] = useState(getWeatherMode);
  const [weatherSnd, setWeatherSnd] = useState(getWeatherSound);
  const [dayMode, setDayModeS] = useState(getDayMode);
  const perf = usePerf();
  const [soundMsg, setSoundMsg] = useState("");
  const chooseEngine = async () => {
    if (!isTauri) return setSoundMsg("Chỉ chọn được trong app");
    const p = await pickFile({ multiple: false, directory: false, title: "Chọn file tiếng nổ máy",
      filters: [{ name: "Âm thanh", extensions: ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "webm"] }] });
    if (typeof p !== "string") return;
    try {
      const dest = await invoke<string>("save_asset", { kind: "sounds", id: "engine", src: p });
      updateFx({ engineFile: dest, engineSound: "file" });
      setSoundMsg("Đã đổi tiếng nổ máy");
      window.setTimeout(() => sfx.engine(), 400); // đợi giải mã xong rồi phát thử
    } catch (e) {
      setSoundMsg(`Không dùng được file này: ${e}`);
    }
  };
  const pickSound = (id: EngineSound) => {
    if (id === "file" && !fx.engineFile) return void chooseEngine();
    updateFx({ engineSound: id });
    setSoundMsg("");
    window.setTimeout(() => sfx.engine(), 150);
  };

  useEffect(() => {
    if (isTauri) getVersion().then(setVersion).catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className={`scrim ${open ? "is-open" : ""}`} onClick={onClose} />
      <aside className={`drawer ${open ? "is-open" : ""}`} aria-hidden={!open} aria-label="Cài đặt">
        <header className="drawer-head">
          <h2>Cài đặt</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Đóng">✕</button>
        </header>

        <section className="setting">
          <div>
            <div className="setting-title">Khởi động cùng máy tính</div>
            <div className="setting-desc">kinbanquyen tự chạy và nằm sẵn dưới khay hệ thống</div>
          </div>
          <button role="switch" aria-checked={autostart.enabled}
            className={`switch ${autostart.enabled ? "is-on" : ""}`} onClick={autostart.toggle}>
            <span className="switch-knob" />
          </button>
        </section>

        <section className="setting">
          <div>
            <div className="setting-title">Intro khi mở app</div>
            <div className="setting-desc">Cửa cuốn gara kéo lên, đèn pha bật, đèn showroom sáng dần (~4 giây, bấm phím bất kỳ để bỏ qua)</div>
          </div>
          <button role="switch" aria-checked={introOn} aria-label="Intro khi mở app"
            className={`switch ${introOn ? "is-on" : ""}`} onClick={() => { save("cockpit.intro", !introOn); setIntroOn(!introOn); }}>
            <span className="switch-knob" />
          </button>
        </section>

        <section className="setting setting-col">
          <div className="setting-row">
            <div>
              <div className="setting-title">Tốc độ khung hình & đồ hoạ</div>
              <div className="setting-desc">Số khung hình tối đa mỗi giây của gara. Chất lượng tự động: máy không theo kịp thì tự hạ độ nét, bóng khuất, phản chiếu sàn; dư sức thì nâng lại</div>
            </div>
          </div>
          <div className="setting-actions setting-fx">
            <select className="select" style={{ flex: 1 }} aria-label="Số khung hình tối đa" value={perf.fps}
              onChange={(e) => setPerf({ fps: Number(e.target.value) })}>
              {FPS_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
          <div className="setting-actions setting-fx" style={{ marginTop: 6 }}>
            <select className="select" style={{ flex: 1 }} aria-label="Chất lượng đồ hoạ" value={perf.quality}
              onChange={(e) => setPerf({ quality: e.target.value as Quality })}>
              {QUALITY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
          <div className="setting-row" style={{ marginTop: 10 }}>
            <div className="setting-desc">Hiện số khung hình (FPS) trên thanh trên cùng</div>
            <button role="switch" aria-checked={perf.showFps} aria-label="Hiện FPS"
              className={`switch ${perf.showFps ? "is-on" : ""}`} onClick={() => setPerf({ showFps: !perf.showFps })}>
              <span className="switch-knob" />
            </button>
          </div>
        </section>

        <section className="setting setting-col">
          <div className="setting-row">
            <div>
              <div className="setting-title">Thời tiết ngoài vườn</div>
              <div className="setting-desc">Ngẫu nhiên: tự đổi vài phút một lần giữa trời quang (ban ngày là nắng), nhiều mây, mưa phùn, mưa to, giông sét, sương mù</div>
            </div>
          </div>
          <div className="setting-actions setting-fx">
            <select className="select" style={{ flex: 1 }} aria-label="Thời tiết" value={weather}
              onChange={(e) => { const m = e.target.value as WeatherMode; setWeatherMode(m); setWeather(m); }}>
              {WEATHER_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div className="setting-actions setting-fx" style={{ marginTop: 6 }}>
            <select className="select" style={{ flex: 1 }} aria-label="Ngày / đêm" value={dayMode}
              onChange={(e) => { const m = e.target.value as DayMode; setDayMode(m); setDayModeS(m); }}>
              {DAY_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <div className="setting-row" style={{ marginTop: 10 }}>
            <div className="setting-desc">Tiếng ngoài vườn: mưa, gió, sấm, chim hót, ve, dế, ếch, nước chảy (theo âm lượng hiệu ứng)</div>
            <button role="switch" aria-checked={weatherSnd} aria-label="Tiếng ngoài vườn"
              className={`switch ${weatherSnd ? "is-on" : ""}`} onClick={() => { setWeatherSound(!weatherSnd); setWeatherSnd(!weatherSnd); }}>
              <span className="switch-knob" />
            </button>
          </div>
        </section>

        <section className="setting setting-col">
          <div className="setting-row">
            <div>
              <div className="setting-title">Âm thanh hiệu ứng</div>
              <div className="setting-desc">Nổ máy khi bấm CHƠI, rồ ga khi bấm vào xe, tiếng bấm nút, lướt xe…</div>
            </div>
            <button role="switch" aria-checked={fx.enabled} aria-label="Bật âm thanh hiệu ứng"
              className={`switch ${fx.enabled ? "is-on" : ""}`} onClick={() => updateFx({ enabled: !fx.enabled })}>
              <span className="switch-knob" />
            </button>
          </div>
          <div className="setting-actions setting-fx">
            <input type="range" className="range" min={0} max={1} step={0.05} value={fx.volume} disabled={!fx.enabled}
              aria-label="Âm lượng hiệu ứng" onChange={(e) => updateFx({ volume: Number(e.target.value) })} />
            <button className="btn" data-sfx="off" disabled={!fx.enabled} onClick={() => sfx.engine()}>Nghe thử tiếng nổ máy</button>
          </div>
          <div className="setting-desc" style={{ marginTop: 8 }}>Tiếng nổ máy chung khi bấm CHƠI (cho xe không có tiếng riêng; R8, Porsche, BMW dùng tiếng riêng của xe)</div>
          <div className="setting-actions setting-fx" style={{ marginTop: 0 }}>
            <select className="select" style={{ flex: 1 }} aria-label="Tiếng nổ máy" value={fx.engineSound} disabled={!fx.enabled}
              onChange={(e) => pickSound(e.target.value as EngineSound)}>
              {ENGINE_SOUNDS.map((s) => <option key={s.id} value={s.id}>{s.id === "file" && !fx.engineFile ? "Chọn file riêng…" : s.label}</option>)}
            </select>
            <button className="btn" onClick={chooseEngine} disabled={!fx.enabled}>Chọn file…</button>
          </div>
          {soundMsg && <div className="setting-status">{soundMsg}</div>}
        </section>

        <section className="setting setting-col">
          <div className="setting-title">Cập nhật</div>
          <div className="setting-desc">Phiên bản hiện tại: <b>{version}</b></div>
          <div className={`setting-status ${updater.state.status === "error" ? "is-error" : ""}`}>
            {updateText(updater.state)}
          </div>
          <div className="setting-actions">
            <button className="btn" onClick={updater.checkNow}
              disabled={updater.state.status === "checking" || updater.state.status === "downloading"}>
              Kiểm tra cập nhật
            </button>
            {updater.state.status === "available" && (
              <button className="btn btn-primary" onClick={updater.install}>Cập nhật & khởi động lại</button>
            )}
          </div>
        </section>

        <section className="setting setting-col">
          <div className="setting-title">Thoát</div>
          <div className="setting-desc">Nút ✕ trên thanh tiêu đề chỉ ẩn app xuống khay. Muốn tắt hẳn thì bấm ở đây.</div>
          <div className="setting-actions">
            <button className="btn btn-danger" onClick={() => isTauri && exit(0)}>Thoát hẳn kinbanquyen</button>
          </div>
        </section>
      </aside>
    </>
  );
}
