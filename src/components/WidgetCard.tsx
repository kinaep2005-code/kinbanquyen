import type { ReactNode } from "react";

type Props = {
  index: number;
  title: string;
  phase?: number; // giai đoạn sẽ hoàn thiện widget này
  children: ReactNode;
};

/** Khung chung cho mọi widget. */
export function WidgetCard({ index, title, phase, children }: Props) {
  return (
    <article className="bay">
      <header className="bay-head">
        <span className="bay-index">{String(index).padStart(2, "0")}</span>
        <h2 className="bay-title">{title}</h2>
        {phase && <span className="bay-phase">GĐ {phase}</span>}
      </header>
      <div className="bay-body">{children}</div>
    </article>
  );
}
