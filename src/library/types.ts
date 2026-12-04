export type ItemType = "game" | "app" | "tool";

export type LibraryItem = {
  id: string;
  name: string;
  path: string; // .exe, .lnk, .url… trên máy
  type: ItemType;
  cover?: string; // đường dẫn ảnh bìa trong AppData (nếu người dùng chọn)
  color?: string; // màu sơn xe tự dựng (mã hex)
  car?: string; // id xe trong gara; không có = xe tự dựng
  addedAt: number;
  lastLaunched?: number;
};

/** Một mẫu xe 3D trong gara (đã chép vào AppData/models), dùng chung cho nhiều mục được. */
export type GarageCar = {
  id: string;
  name: string;
  path: string; // file .glb hoặc .gltf trong AppData
  flip?: boolean; // xoay 180° nếu đầu xe quay ngược
  addedAt: number;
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
