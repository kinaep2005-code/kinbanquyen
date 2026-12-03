import type { ComponentType } from "react";
import { IconLive, IconMedia, IconNotes, IconSettings, IconSystem } from "../components/icons";
import { MediaApp } from "./media/MediaApp";
import { LiveApp } from "./live/LiveApp";
import { NotesApp } from "./notes/NotesApp";
import { SystemApp } from "./system/SystemApp";
import { SettingsApp } from "./settings/SettingsApp";

export type AppId = "media" | "live" | "notes" | "system" | "settings";

export type AppDef = {
  id: AppId;
  title: string; // tiêu đề trên màn hình
  short: string; // nhãn dưới icon ở cột trái
  phase?: number; // giai đoạn sẽ hoàn thiện
  Icon: ComponentType;
  Component: ComponentType;
};

/**
 * Các ứng dụng trên màn hình trung tâm.
 * Thêm ứng dụng mới: tạo thư mục trong src/apps/, thêm id vào AppId và thêm một dòng vào đây.
 */
export const apps: AppDef[] = [
  { id: "media", title: "Âm nhạc", short: "MEDIA", phase: 3, Icon: IconMedia, Component: MediaApp },
  { id: "live", title: "Livestream", short: "LIVE", phase: 4, Icon: IconLive, Component: LiveApp },
  { id: "notes", title: "Ghi chú", short: "NOTES", phase: 2, Icon: IconNotes, Component: NotesApp },
  { id: "system", title: "Hệ thống", short: "SYSTEM", Icon: IconSystem, Component: SystemApp },
  { id: "settings", title: "Cài đặt", short: "SETUP", Icon: IconSettings, Component: SettingsApp },
];

export const appById = (id: AppId) => apps.find((a) => a.id === id) ?? apps[0];
