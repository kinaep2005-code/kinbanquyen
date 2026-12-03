import { apps, appById, type AppId } from "../apps/registry";
import { ModeKnob } from "./ModeKnob";
import { useCockpit } from "../lib/cockpit";

type Props = { active: AppId; onSelect: (id: AppId) => void };

/** Màn hình trung tâm: cột ứng dụng – màn hình – khu núm xoay. */
export function Console({ active, onSelect }: Props) {
  const { autostart } = useCockpit();
  const app = appById(active);

  return (
    <section className="console">
      <nav className="rail" aria-label="Ứng dụng">
        {apps.map((a) => (
          <button key={a.id} className={`rail-btn ${a.id === active ? "is-active" : ""}`}
            onClick={() => onSelect(a.id)} aria-current={a.id === active ? "page" : undefined}>
            <a.Icon />
            <span>{a.short}</span>
          </button>
        ))}
      </nav>

      <div className="screen">
        <header className="screen-head">
          <h2 className="screen-title">{app.title}</h2>
          {app.phase && <span className="badge">Giai đoạn {app.phase}</span>}
        </header>
        <div className="screen-body" key={app.id}>
          <app.Component />
        </div>
      </div>

      <aside className="tunnel">
        <ModeKnob />
        <button className={`hw-btn ${autostart.enabled ? "is-on" : ""}`} onClick={autostart.toggle}
          aria-pressed={autostart.enabled} title="Tự chạy cùng máy tính">
          <span className="hw-led" />
          <span className="hw-text">AUTO START</span>
        </button>
      </aside>
    </section>
  );
}
