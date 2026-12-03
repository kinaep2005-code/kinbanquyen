import type { WidgetDef } from "./types";
import { MusicWidget } from "./music/MusicWidget";
import { NotesWidget } from "./notes/NotesWidget";
import { StreamWidget } from "./stream/StreamWidget";

/**
 * Danh sách widget trên dashboard.
 * Thêm chức năng mới: tạo thư mục trong src/widgets/, rồi thêm một dòng vào đây.
 */
export const widgets: WidgetDef[] = [
  { id: "music", title: "Âm nhạc", phase: 3, Component: MusicWidget },
  { id: "stream", title: "Livestream", phase: 4, Component: StreamWidget },
  { id: "notes", title: "Ghi chú", phase: 2, Component: NotesWidget },
];
