// ──────────────────────────────────────────────────────────────
//  Player profile – name, photo, friends. Everything lives on THIS device only (localStorage).
//  Deleting the account wipes every bit of data the game ever stored, as if it was freshly installed.
// ──────────────────────────────────────────────────────────────
import { useSyncExternalStore } from "react";
import { lockStorage, storeGet, storeSet } from "./storage";
import { newCode, validCode } from "../online/net";

export const NAME_MIN = 2;
export const NAME_MAX = 16;
/** side length (px) of the stored / sent avatar */
export const AVATAR_PX = 160;
/** a received avatar bigger than this is ignored */
const AVATAR_MAX_CHARS = 40_000;
const AVATAR_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

export interface Friend {
  /** the friend's permanent 6-digit player code */
  id: string;
  name: string;
  avatar: string | null;
  addedAt: number;
}

export interface Profile {
  v: 1;
  /** permanent 6-digit player code (also the room code friends use to reach you) */
  id: string;
  name: string;
  /** JPEG data-URL, null = default chess pawn */
  avatar: string | null;
  friends: Friend[];
  createdAt: number;
}

const KEY = "unbeaten.profile";

// ── validation ───────────────────────────────────────────────
export const cleanName = (s: unknown): string =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX);

export const validName = (s: string) => {
  const n = cleanName(s);
  return n.length >= NAME_MIN && n.length <= NAME_MAX;
};

/** only our own JPEG data-URLs are accepted (also for avatars received from an opponent) */
export const safeAvatar = (v: unknown): string | null =>
  typeof v === "string" && v.length <= AVATAR_MAX_CHARS && AVATAR_RE.test(v) ? v : null;

const defaultName = () => {
  const lang = (() => {
    try {
      return localStorage.getItem("unbeaten.lang");
    } catch {
      return null;
    }
  })();
  const n = String(1000 + Math.floor(Math.random() * 9000));
  return lang === "en" ? `Player ${n}` : `لاعب ${n}`;
};

const sanitize = (raw: Partial<Profile> | null): Profile => {
  const r = raw ?? {};
  const friends: Friend[] = Array.isArray(r.friends)
    ? r.friends
        .filter((f): f is Friend => !!f && validCode(String(f.id)))
        .map((f) => ({ id: String(f.id), name: cleanName(f.name) || String(f.id), avatar: safeAvatar(f.avatar), addedAt: Number(f.addedAt) || Date.now() }))
    : [];
  return {
    v: 1,
    id: validCode(String(r.id)) ? String(r.id) : newCode(),
    name: validName(String(r.name ?? "")) ? cleanName(r.name) : defaultName(),
    avatar: safeAvatar(r.avatar),
    friends,
    createdAt: Number(r.createdAt) || Date.now(),
  };
};

// ── tiny external store so every screen shows the same, live profile ──
let current: Profile = load();
const listeners = new Set<() => void>();

function load(): Profile {
  const stored = storeGet<Partial<Profile> | null>(KEY, null);
  const p = sanitize(stored);
  if (!stored) storeSet(KEY, p); // first launch: the account is created automatically
  return p;
}

const commit = (p: Profile) => {
  current = p;
  storeSet(KEY, p);
  listeners.forEach((l) => l());
};

export const getProfile = (): Profile => current;
export const useProfile = (): Profile =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );

// ── edits ────────────────────────────────────────────────────
export const setName = (name: string): boolean => {
  if (!validName(name)) return false;
  commit({ ...current, name: cleanName(name) });
  return true;
};
export const setAvatar = (avatar: string | null) => commit({ ...current, avatar: avatar ? safeAvatar(avatar) : null });

export type AddFriendResult = "ok" | "badCode" | "self" | "exists";

export const addFriend = (id: string, name?: string, avatar?: string | null): AddFriendResult => {
  if (!validCode(id)) return "badCode";
  if (id === current.id) return "self";
  if (current.friends.some((f) => f.id === id)) return "exists";
  const f: Friend = { id, name: cleanName(name) || id, avatar: safeAvatar(avatar), addedAt: Date.now() };
  commit({ ...current, friends: [f, ...current.friends] });
  return "ok";
};
export const removeFriend = (id: string) => commit({ ...current, friends: current.friends.filter((f) => f.id !== id) });
export const isFriend = (id: string) => current.friends.some((f) => f.id === id);

/** a friend showed up in a match: keep his name + photo fresh */
export const refreshFriend = (id: string, name?: string, avatar?: string | null) => {
  const f = current.friends.find((x) => x.id === id);
  if (!f) return;
  const n = cleanName(name) || f.name;
  const a = avatar === undefined ? f.avatar : safeAvatar(avatar);
  if (n === f.name && a === f.avatar) return;
  commit({ ...current, friends: current.friends.map((x) => (x.id === id ? { ...x, name: n, avatar: a } : x)) });
};

// ── profile card sent to the opponent right after a match connects ──
export interface PublicProfile {
  id: string;
  name: string;
  avatar: string | null;
}
export const myPublicProfile = (): { t: "profile" } & PublicProfile => ({ t: "profile", id: current.id, name: current.name, avatar: current.avatar });
export const readPublicProfile = (m: any): PublicProfile | null => {
  if (!m || !validCode(String(m.id))) return null;
  const name = cleanName(m.name);
  if (!name) return null;
  return { id: String(m.id), name, avatar: safeAvatar(m.avatar) };
};

// ── photo processing ─────────────────────────────────────────
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const loadImage = (file: File): Promise<{ img: HTMLImageElement; url: string }> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => (img.naturalWidth > 0 ? resolve({ img, url }) : (URL.revokeObjectURL(url), reject(new Error("empty"))));
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("decode")));
    img.src = url;
  });

/** renders the square crop (viewport coordinates → source image) into the final avatar JPEG */
export const renderAvatar = (img: HTMLImageElement, sx: number, sy: number, side: number): string => {
  const cv = document.createElement("canvas");
  cv.width = cv.height = AVATAR_PX;
  const ctx = cv.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#1b2733"; // transparent PNGs get a dark background instead of black
  ctx.fillRect(0, 0, AVATAR_PX, AVATAR_PX);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  // keep the picture small enough to be sent to an opponent (≈ 10 KB)
  for (const q of [0.82, 0.7, 0.58, 0.45]) {
    const out = cv.toDataURL("image/jpeg", q);
    if (out.length <= AVATAR_MAX_CHARS) return out;
  }
  throw new Error("too-big");
};

// ── delete account ───────────────────────────────────────────
/**
 * Deletes EVERYTHING this game stored on the device (profile, friends, photo, settings, language, rating, stats,
 * saved / last game…) and restarts the app – exactly like a fresh install.
 */
export async function deleteAccount(): Promise<void> {
  lockStorage(); // nothing may be written back while we wipe
  try {
    localStorage.clear();
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  try {
    const dbs = await (indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }).databases?.();
    for (const d of dbs ?? []) if (d.name) indexedDB.deleteDatabase(d.name);
  } catch {
    /* ignore */
  }
  try {
    if ("cookieStore" in window) {
      const cs = (window as unknown as { cookieStore: { getAll(): Promise<{ name: string }[]>; delete(n: string): Promise<void> } }).cookieStore;
      for (const c of await cs.getAll()) await cs.delete(c.name);
    }
  } catch {
    /* ignore */
  }
  location.reload();
}
