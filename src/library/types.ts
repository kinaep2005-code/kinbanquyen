export type ItemType = "game" | "app" | "tool";

export type LibraryItem = {
  id: string;
  name: string;
  path: string; // .exe, .lnk, .url… trên máy
  type: ItemType;
  cover?: string; // đường dẫn ảnh bìa trong AppData (nếu người dùng chọn)
  addedAt: number;
  lastLaunched?: number;
};

export const TYPE_LABEL: Record<ItemType, string> = {
  game: "Game",
  app: "Ứng dụng",
  tool: "Công cụ",
};

export type Category = "all" | ItemType;

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: "all", label: "Tất cả" },
  { id: "game", label: "Game" },
  { id: "app", label: "Ứng dụng" },
  { id: "tool", label: "Công cụ" },
];
