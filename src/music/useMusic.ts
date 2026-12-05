import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { isTauri } from "../lib/env";
import { load, save } from "../lib/storage";
import { toUrl } from "../library/covers";
import { newId, usePersistedList } from "../library/persisted";

/** Chế độ phát: lần lượt cả danh sách, ngẫu nhiên, lặp lại bài đang nghe. */
export type PlayMode = "order" | "shuffle" | "one";
export const PLAY_MODES: Record<PlayMode, string> = {
  order: "Phát lần lượt",
  shuffle: "Phát ngẫu nhiên",
  one: "Lặp lại bài này",
};
const NEXT_MODE: Record<PlayMode, PlayMode> = { order: "shuffle", shuffle: "one", one: "order" };

export type Track = { id: string; path: string; title: string; artist?: string; addedAt: number };

const AUDIO_EXTS = ["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "webm"];

/** "Sơn Tùng M-TP - Chúng Ta Của Hiện Tại.mp3" → nghệ sĩ + tên bài */
export function trackFromPath(path: string): Track {
  const base = (path.split(/[\\/]/).pop() ?? path).replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const i = base.indexOf(" - ");
  return {
    id: newId(),
    path,
    title: i > 0 ? base.slice(i + 3).trim() : base,
    artist: i > 0 ? base.slice(0, i).trim() : undefined,
    addedAt: Date.now(),
  };
}

/**
 * Trình phát nhạc: danh sách bài lưu trong library.json, file nhạc để nguyên chỗ cũ trên máy.
 * Nhạc vẫn phát khi cửa sổ thu nhỏ / đang chơi game.
 */
export function useMusic(notify: (m: string) => void) {
  const list = usePersistedList<Track>("music", "cockpit.music", []);
  const tracks = list.items;
  const audio = useMemo(() => {
    const a = new Audio();
    a.preload = "metadata";
    return a;
  }, []);
  const [currentId, setCurrentId] = useState<string | null>(() => load<string | null>("cockpit.musicCurrent", null));
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => load<number>("cockpit.musicVol", 0.6));
  const [mode, setModeState] = useState<PlayMode>(() => {
    const m = load<string | null>("cockpit.musicMode", null);
    if (m === "order" || m === "shuffle" || m === "one") return m;
    return load<boolean>("cockpit.musicShuffle", false) ? "shuffle" : "order"; // cài đặt cũ (chỉ có nút ngẫu nhiên)
  });
  const [allowed, setAllowed] = useState(!isTauri);
  const duck = useRef(1);

  const current = tracks.find((t) => t.id === currentId) ?? null;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  // Mỗi lần mở app phải xin lại quyền đọc các file nhạc
  useEffect(() => {
    if (!list.ready || allowed) return;
    if (!tracks.length) return setAllowed(true);
    invoke<string[]>("music_allow", { paths: tracks.map((t) => t.path) })
      .catch(() => [])
      .finally(() => setAllowed(true));
  }, [list.ready, allowed, tracks]);

  useEffect(() => {
    audio.volume = volume * duck.current;
  }, [audio, volume]);

  // lặp 1 bài: để thẻ audio tự phát lại từ đầu, không bị khựng giữa hai lần
  useEffect(() => {
    audio.loop = mode === "one";
  }, [audio, mode]);

  const loadTrack = useCallback(
    (t: Track, autoplay: boolean) => {
      setCurrentId(t.id);
      save("cockpit.musicCurrent", t.id);
      audio.src = toUrl(t.path);
      setTime(0);
      if (autoplay) audio.play().catch((e) => notify(`Không phát được "${t.title}": ${e?.message ?? e}`));
    },
    [audio, notify],
  );

  // nạp sẵn bài đang dở từ lần trước (chưa phát)
  useEffect(() => {
    if (!allowed || audio.src || !current) return;
    audio.src = toUrl(current.path);
  }, [allowed, audio, current]);

  const step = useCallback(
    (dir: 1 | -1, autoplay = true) => {
      const ts = tracksRef.current;
      if (!ts.length) return;
      const i = ts.findIndex((t) => t.id === currentId);
      let n: number;
      if (mode === "shuffle" && ts.length > 1) {
        do n = Math.floor(Math.random() * ts.length);
        while (n === i);
      } else n = (i + dir + ts.length) % ts.length;
      loadTrack(ts[n], autoplay);
    },
    [currentId, mode, loadTrack],
  );

  const toggle = useCallback(() => {
    if (!current) {
      if (tracksRef.current[0]) loadTrack(tracksRef.current[0], true);
      return;
    }
    if (!audio.src) audio.src = toUrl(current.path);
    if (audio.paused) audio.play().catch((e) => notify(`Không phát được: ${e?.message ?? e}`));
    else audio.pause();
  }, [audio, current, loadTrack, notify]);

  const prev = useCallback(() => {
    if (audio.currentTime > 3) audio.currentTime = 0;
    else step(-1);
  }, [audio, step]);
  const next = useCallback(() => step(1), [step]);

  // sự kiện của thẻ audio
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const on = (e: string, f: () => void) => audio.addEventListener(e, f);
    const handlers: [string, () => void][] = [
      ["play", () => setPlaying(true)],
      ["pause", () => setPlaying(false)],
      ["timeupdate", () => setTime(audio.currentTime)],
      ["durationchange", () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0)],
      ["ended", () => stepRef.current(1)],
      ["error", () => {
        if (!audio.src) return;
        setPlaying(false);
        notify("Không đọc được file nhạc (đã bị xóa hoặc chuyển chỗ?)");
      }],
    ];
    handlers.forEach(([e, f]) => on(e, f));
    return () => handlers.forEach(([e, f]) => audio.removeEventListener(e, f));
  }, [audio, notify]);

  // phím media trên bàn phím / khay Windows
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    ms.metadata = current ? new MediaMetadata({ title: current.title, artist: current.artist ?? "", album: "kinbanquyen" }) : null;
    ms.setActionHandler("play", toggle);
    ms.setActionHandler("pause", toggle);
    ms.setActionHandler("nexttrack", next);
    ms.setActionHandler("previoustrack", prev);
  }, [current, toggle, next, prev]);

  // nhỏ nhạc lại khi có tiếng nổ máy
  useEffect(() => {
    let timer: number | undefined;
    const onDuck = (e: Event) => {
      const ms = (e as CustomEvent<number>).detail ?? 2500;
      duck.current = 0.25;
      audio.volume = volume * duck.current;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        duck.current = 1;
        audio.volume = volume;
      }, ms);
    };
    window.addEventListener("cockpit-duck", onDuck);
    return () => {
      window.removeEventListener("cockpit-duck", onDuck);
      window.clearTimeout(timer);
    };
  }, [audio, volume]);

  const seek = useCallback((t: number) => {
    if (Number.isFinite(t)) audio.currentTime = t;
  }, [audio]);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    save("cockpit.musicVol", v);
  }, []);

  /** Bấm nút chế độ: lần lượt → ngẫu nhiên → lặp 1 bài → lần lượt… */
  const cycleMode = useCallback(() => {
    setModeState((m) => {
      const n = NEXT_MODE[m];
      save("cockpit.musicMode", n);
      return n;
    });
  }, []);

  const addPaths = useCallback(
    async (paths: string[]) => {
      const have = new Set(tracksRef.current.map((t) => t.path.toLowerCase()));
      const fresh = paths.filter((p) => !have.has(p.toLowerCase()));
      if (!fresh.length) return notify("Các bài này đã có trong danh sách");
      const made = fresh.map(trackFromPath);
      await list.add(...made);
      notify(`Đã thêm ${made.length} bài`);
      if (!currentId) loadTrack(made[0], false);
    },
    [list, notify, currentId, loadTrack],
  );

  const addFiles = useCallback(async () => {
    if (!isTauri) return notify("Thêm nhạc chỉ dùng được trong app");
    const picked = await open({ multiple: true, title: "Chọn file nhạc", filters: [{ name: "Nhạc", extensions: AUDIO_EXTS }] });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (!paths.length) return;
    const ok = await invoke<string[]>("music_allow", { paths });
    await addPaths(ok);
  }, [notify, addPaths]);

  const addFolder = useCallback(async () => {
    if (!isTauri) return notify("Thêm nhạc chỉ dùng được trong app");
    const dir = await open({ directory: true, title: "Chọn thư mục nhạc" });
    if (typeof dir !== "string") return;
    const paths = await invoke<string[]>("music_scan_dir", { dir });
    if (!paths.length) return notify("Thư mục này không có file nhạc");
    await addPaths(paths);
  }, [notify, addPaths]);

  const remove = useCallback(
    async (id: string) => {
      if (id === currentId) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        setCurrentId(null);
        setTime(0);
        setDuration(0);
      }
      await list.remove(id);
    },
    [audio, currentId, list],
  );

  const play = useCallback((t: Track) => loadTrack(t, true), [loadTrack]);

  return { tracks, current, playing, time, duration, volume, mode, toggle, next, prev, seek, setVolume, cycleMode, addFiles, addFolder, remove, play };
}

export type Music = ReturnType<typeof useMusic>;

export const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
