export type ItemType = "game" | "app" | "tool";

export type LibraryItem = {
  id: string;
  name: string;
  path: string; // .exe, .lnk, .url… trên máy, hoặc steam://… / com.epicgames.launcher://…
  type: ItemType;
  cover?: string; // đường dẫn ảnh bìa trong AppData (nếu người dùng chọn)
  hero?: string; // ảnh ngang lớn cho tường sau (lấy từ Steam khi quét máy)
  color?: string; // màu sơn xe tự dựng (mã hex)
  car?: string; // id xe trong gara; không có = xe tự dựng
  addedAt: number;
  lastLaunched?: number;
  prep?: PrepStep[]; // các bước làm trước khi mở (bật VPN, mở app phụ…)
  account?: string; // game Riot: id tài khoản tự đăng nhập khi bấm CHƠI
};

/**
 * Một bước chuẩn bị trước khi chơi.
 * - open: mở một app/file/link rồi đợi vài giây cho nó lên
 * - confirm: hiện lời nhắc (vd "Bấm Connect trong Hola VPN"), đợi bạn bấm "Xong" mới làm tiếp
 */
export type PrepStep =
  | { id: string; kind: "open"; name: string; path: string; wait: number }
  | { id: string; kind: "confirm"; text: string };

/** Một mẫu xe 3D trong gara (đã chép vào AppData/models), dùng chung cho nhiều mục được. */
export type GarageCar = {
  id: string;
  name: string;
  path: string; // file .glb hoặc .gltf trong AppData
  flip?: boolean; // xoay 180° nếu đầu xe quay ngược
  addedAt: number;
  /** tiếng riêng của xe này (file trong AppData/sounds); không có thì dùng tiếng chung trong Cài đặt */
  startSound?: string; // nổ máy, khi bấm CHƠI
  revSound?: string; // rồ ga, khi bấm vào xe
  /** bộ tiếng thu thật có sẵn: không đặt = tự nhận theo tên xe; "none" = dùng tiếng chung */
  builtin?: string;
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

/** Một mục tìm thấy khi quét máy (từ lệnh scan_games bên Rust). */
export type FoundItem = {
  name: string;
  path: string;
  kind: ItemType;
  source: "steam" | "epic" | "shortcut";
  cover?: string | null;
  hero?: string | null;
  suggested: boolean;
};

/** Mở qua launcher (steam://, com.epicgames.launcher://) chứ không phải file trên máy. */
export const isLauncherUrl = (p: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(p);

/** Tài khoản Riot đã lưu. Mật khẩu KHÔNG nằm ở đây mà trong Windows Credential Manager. */
export type RiotAccount = {
  id: string;
  label: string; // tên gợi nhớ, ví dụ "Acc chính"
  username: string;
  addedAt: number;
  lastUsed?: number;
};

/** Game của Riot (đăng nhập qua Riot Client). */
export const isRiotGame = (it: { name: string; path: string }) =>
  /valorant|league of legends|liên minh|teamfight|runeterra|riot/i.test(`${it.name} ${it.path}`);
