import type { ComponentType } from "react";

export type WidgetProps = {
  notify: (message: string) => void;
};

export type WidgetDef = {
  id: string;
  title: string;
  phase?: number;
  Component: ComponentType<WidgetProps>;
};
