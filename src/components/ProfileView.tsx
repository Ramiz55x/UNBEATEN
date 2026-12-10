import { useEffect, useRef, useState } from "react";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import type { Rating } from "../lib/storage";
import {
  AVATAR_PX,
  MAX_PHOTO_BYTES,
  NAME_MAX,
  addFriend,
  cleanName,
  deleteAccount,
  loadImage,
  removeFriend,
  renderAvatar,
  setAvatar,
  setName,
  useProfile,
  validName,
  type AddFriendResult,
} from "../lib/profile";
import { validCode } from "../online/net";
import { Avatar } from "./Avatar";
import { AchievementsTab } from "./AchievementsTab";
import { IconClose, IconPlay } from "./Icons";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  rating: Rating;
  online: boolean;
  onClose: () => void;
  /** open the online lobby inside this friend's room */
  onPlayFriend: (code: string) => void;
}

type Tab = "account" | "friends" | "ach";

export function ProfileView({ t, lang, rating, online, onClose, onPlayFriend }: Props) {
  const profile = useProfile();
  const [tab, setTab] = useState<Tab>("account");
  const [draft, setDraft] = useState(profile.name);
  const [nameMsg, setNameMsg] = useState<"saved" | "invalid" | null>(null);
  const [photo, setPhoto] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [photoErr, setPhotoErr] = useState<TKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const nameChanged = cleanName(draft) !== profile.name;

  useEffect(() => {
    if (!nameMsg) return;
    const id = setTimeout(() => setNameMsg(null), 2200);
    return () => clearTimeout(id);
  }, [nameMsg]);

  // close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmDelete && !photo) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, confirmDelete, photo]);

  const saveName = () => {
    if (!validName(draft)) return setNameMsg("invalid");
    if (setName(draft)) {
      sfx.select();
      setDraft(cleanName(draft));
      setNameMsg("saved");
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setPhotoErr(null);
    if (!file.type.startsWith("image/")) return setPhotoErr("photoErr");
    if (file.size > MAX_PHOTO_BYTES) return setPhotoErr("photoBig");
    try {
      setPhoto(await loadImage(file));
    } catch {
      setPhotoErr("photoErr");
    }
  };

  const closePhoto = () => {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(null);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const doDelete = async () => {
    setDeleting(true);
    await deleteAccount();
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-scroll" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t("profile")}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-white">{t("profile")}</h3>
          <button className="icon-btn !h-9 !w-9" onClick={onClose} aria-label={t("close")}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="seg mb-4 grid-cols-3">
          {(["account", "friends", "ach"] as const).map((k) => (
            <button key={k} onClick={() => (sfx.click(), setTab(k))} className={`seg-item ${tab === k ? "seg-item-active" : ""}`} aria-pressed={tab === k}>
              {k === "account" ? t("tabAccount") : k === "friends" ? `${t("tabFriends")} (${profile.friends.length})` : t("tabAch")}
            </button>
          ))}
        </div>

        {tab === "account" ? (
          <div className="flex flex-col gap-4">
            {/* photo */}
            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                className="group relative rounded-[28px] outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                onClick={() => (sfx.click(), fileRef.current?.click())}
                aria-label={t("changePhoto")}
              >
                <Avatar src={profile.avatar} size={104} />
                <span className="absolute -bottom-1.5 -end-1.5 grid h-8 w-8 place-items-center rounded-full bg-sky-400 text-slate-900 shadow-lg ring-2 ring-[#101820]">
                  <CameraIcon />
                </span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0]);
                  e.target.value = ""; // allow choosing the same file again
                }}
              />
              <div className="flex flex-wrap justify-center gap-2">
                <button className="ctl-btn !px-4 !py-2 text-xs" onClick={() => (sfx.click(), fileRef.current?.click())}>
                  {t("changePhoto")}
                </button>
                {profile.avatar && (
                  <button className="ctl-btn !px-4 !py-2 text-xs" onClick={() => (sfx.click(), setAvatar(null))}>
                    {t("removePhoto")}
                  </button>
                )}
              </div>
              {photoErr && <p className="text-center text-xs font-semibold text-rose-300">{t(photoErr)}</p>}
            </div>

            {/* name */}
            <div>
              <h4 className="section-title">{t("yourName")}</h4>
              <div className="flex gap-2">
                <input
                  value={draft}
                  maxLength={NAME_MAX}
                  onChange={(e) => (setDraft(e.target.value.replace(/[\u0000-\u001f\u007f<>]/g, "")), setNameMsg(null))}
                  onKeyDown={(e) => e.key === "Enter" && nameChanged && saveName()}
                  placeholder={t("namePlaceholder")}
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/25 px-4 py-3 text-base font-bold text-white outline-none focus:border-sky-300/60"
                  style={{ userSelect: "text", WebkitUserSelect: "text" }}
                />
                <button className="play-btn !w-auto !px-5" onClick={saveName} disabled={!nameChanged}>
                  {t("save")}
                </button>
              </div>
              <p className={`mt-1.5 text-[11px] font-semibold ${nameMsg === "invalid" ? "text-rose-300" : nameMsg === "saved" ? "text-emerald-300" : "text-slate-500"}`}>
                {nameMsg === "invalid" ? t("nameInvalid") : nameMsg === "saved" ? `✓ ${t("saved")}` : t("nameRule")}
              </p>
            </div>

            {/* code + rating */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center">
                <h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("playerCode")}</h4>
                <div className="mt-1 select-all text-2xl font-black tracking-[0.18em] text-white" dir="ltr">
                  {profile.id}
                </div>
                <button className="mt-1 text-[11px] font-bold text-sky-300" onClick={copyCode}>
                  {copied ? t("copied") : t("copy")}
                </button>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center">
                <h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("yourRating")}</h4>
                <div className="mt-1 text-2xl font-black text-white" dir="ltr">
                  {rating.elo}
                </div>
                <div className="mt-1 text-[11px] text-slate-400" dir="ltr">
                  {rating.w}W · {rating.d}D · {rating.l}L
                </div>
              </div>
            </div>
            <p className="-mt-2 text-center text-[11px] text-slate-500">{t("playerCodeHint")}</p>

            {/* danger zone */}
            <div className="rounded-2xl border border-rose-300/20 bg-rose-300/5 p-3">
              <h4 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-rose-200/80">{t("dangerZone")}</h4>
              <button className="ctl-btn ctl-btn-danger w-full !py-2.5" onClick={() => (sfx.click(), setConfirmDelete(true))}>
                {t("deleteAccount")}
              </button>
            </div>
            <p className="text-center text-[10px] text-slate-500">{t("localData")}</p>
          </div>
        ) : tab === "friends" ? (
          <FriendsTab t={t} online={online} onPlayFriend={onPlayFriend} />
        ) : (
          <AchievementsTab t={t} lang={lang} rating={rating} />
        )}
      </div>

      {photo && (
        <PhotoCropper
          t={t}
          img={photo.img}
          src={photo.url}
          onCancel={closePhoto}
          onSave={(dataUrl) => {
            setAvatar(dataUrl);
            sfx.select();
            closePhoto();
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="overlay"
          style={{ zIndex: 70 }}
          onClick={(e) => {
            e.stopPropagation();
            if (!deleting) setConfirmDelete(false);
          }}
        >
          <div className="modal modal-lose" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-label={t("deleteConfirmTitle")}>
            <p className="mb-2 text-center text-lg font-extrabold text-white">{t("deleteConfirmTitle")}</p>
            <p className="mb-5 text-center text-[13px] leading-relaxed text-slate-300">{t("deleteConfirmBody")}</p>
            <div className="grid grid-cols-2 gap-3">
              <button className="ctl-btn !py-3" disabled={deleting} onClick={() => setConfirmDelete(false)}>
                {t("no")}
              </button>
              <button className="ctl-btn ctl-btn-danger !py-3" disabled={deleting} onClick={doDelete}>
                {deleting ? t("deleting") : t("deleteYes")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── friends ────────────────────────────────────────────────────
function FriendsTab({ t, online, onPlayFriend }: { t: (k: TKey) => string; online: boolean; onPlayFriend: (code: string) => void }) {
  const profile = useProfile();
  const [code, setCode] = useState("");
  const [fname, setFname] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; key: TKey } | null>(null);
  const [askRemove, setAskRemove] = useState<string | null>(null);

  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(id);
  }, [msg]);

  const add = () => {
    const r: AddFriendResult = addFriend(code, fname);
    if (r === "ok") {
      sfx.select();
      setCode("");
      setFname("");
      setMsg({ ok: true, key: "friendAdded" });
    } else setMsg({ ok: false, key: r === "badCode" ? "friendBadCode" : r === "self" ? "friendSelf" : "friendExists" });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h4 className="section-title">{t("addFriend")}</h4>
        <div className="flex flex-col gap-2">
          <input
            value={code}
            onChange={(e) => (setCode(e.target.value.replace(/\D/g, "").slice(0, 6)), setMsg(null))}
            onKeyDown={(e) => e.key === "Enter" && validCode(code) && add()}
            inputMode="numeric"
            placeholder={t("friendCode")}
            maxLength={6}
            dir="ltr"
            className="min-w-0 rounded-xl border border-white/15 bg-black/25 px-4 py-3 text-center text-lg font-bold tracking-[0.25em] text-white outline-none placeholder:text-sm placeholder:font-semibold placeholder:tracking-normal focus:border-sky-300/60"
            style={{ userSelect: "text", WebkitUserSelect: "text" }}
          />
          <div className="flex gap-2">
            <input
              value={fname}
              maxLength={NAME_MAX}
              onChange={(e) => setFname(e.target.value.replace(/[\u0000-\u001f\u007f<>]/g, ""))}
              placeholder={t("friendNameOpt")}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/25 px-4 py-2.5 text-sm font-semibold text-white outline-none focus:border-sky-300/60"
              style={{ userSelect: "text", WebkitUserSelect: "text" }}
            />
            <button className="play-btn !w-auto !px-5" onClick={add} disabled={!validCode(code)}>
              {t("friendAdd")}
            </button>
          </div>
          <p className={`min-h-4 text-[11px] font-semibold ${msg ? (msg.ok ? "text-emerald-300" : "text-rose-300") : "text-transparent"}`}>{msg ? t(msg.key) : "."}</p>
        </div>
      </div>

      <div>
        <h4 className="section-title">{t("friendsCount")}</h4>
        {profile.friends.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-5 text-center text-xs leading-relaxed text-slate-400">{t("noFriends")}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {profile.friends.map((f) => (
              <div key={f.id} className="player-card !gap-2.5">
                <Avatar src={f.avatar} size={38} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-bold text-white">{f.name}</div>
                  <div className="text-[10px] tracking-widest text-slate-500" dir="ltr">
                    {f.id}
                  </div>
                </div>
                {askRemove === f.id ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-rose-200">{t("removeFriend")}</span>
                    <button className="ctl-btn !px-2.5 !py-1 text-xs" onClick={() => setAskRemove(null)}>
                      {t("no")}
                    </button>
                    <button
                      className="ctl-btn ctl-btn-danger !px-2.5 !py-1 text-xs"
                      onClick={() => {
                        removeFriend(f.id);
                        setAskRemove(null);
                      }}
                    >
                      {t("yes")}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      className="ctl-btn ctl-btn-accent !px-3 !py-1.5 text-xs"
                      disabled={!online}
                      onClick={() => {
                        sfx.click();
                        onPlayFriend(f.id);
                      }}
                    >
                      <IconPlay size={12} className="me-1" /> {t("friendPlay")}
                    </button>
                    <button className="icon-btn !h-8 !w-8" onClick={() => (sfx.click(), setAskRemove(f.id))} aria-label={t("removeFriend")}>
                      <IconClose size={14} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-center text-[10px] leading-relaxed text-slate-500">{t("friendPlayHint")}</p>
      </div>
    </div>
  );
}

// ── photo cropper: drag + zoom, outputs the final square avatar ──
const VIEW = 240; // px of the square viewport

function PhotoCropper({ t, img, src, onCancel, onSave }: { t: (k: TKey) => string; img: HTMLImageElement; src: string; onCancel: () => void; onSave: (dataUrl: string) => void }) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const base = VIEW / Math.min(w, h); // "cover" scale
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [err, setErr] = useState(false);
  const drag = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const scale = base * zoom;

  const clamp = (x: number, y: number, sc = scale) => {
    const mx = Math.max(0, (w * sc - VIEW) / 2);
    const my = Math.max(0, (h * sc - VIEW) / 2);
    return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  };

  const changeZoom = (z: number) => {
    setZoom(z);
    setOff((o) => clamp(o.x, o.y, base * z));
  };

  const save = () => {
    try {
      const side = VIEW / scale;
      const sx = w / 2 - (VIEW / 2 + off.x) / scale;
      const sy = h / 2 - (VIEW / 2 + off.y) / scale;
      onSave(renderAvatar(img, sx, sy, side));
    } catch {
      setErr(true);
    }
  };

  return (
    <div className="overlay" style={{ zIndex: 60 }} onClick={(e) => e.stopPropagation()}>
      <div className="modal" style={{ maxWidth: 340 }} role="dialog" aria-modal="true" aria-label={t("photoTitle")} onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-center text-lg font-extrabold text-white">{t("photoTitle")}</h3>
        <p className="mb-3 text-center text-[11px] text-slate-400">{t("photoHint")}</p>

        <div
          className="relative mx-auto overflow-hidden bg-black/40 ring-1 ring-white/20"
          style={{ width: VIEW, height: VIEW, borderRadius: Math.round(VIEW * 0.28), touchAction: "none", cursor: "grab", maxWidth: "100%" }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { px: e.clientX, py: e.clientY, ox: off.x, oy: off.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            setOff(clamp(d.ox + (e.clientX - d.px), d.oy + (e.clientY - d.py)));
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          <img
            src={src}
            alt=""
            draggable={false}
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: w,
              height: h,
              maxWidth: "none",
              transformOrigin: "center",
              transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px) scale(${scale})`,
              pointerEvents: "none",
            }}
          />
        </div>

        <div className="mt-4 flex items-center gap-3" dir="ltr">
          <span className="text-xs font-bold text-slate-400" aria-hidden>
            −
          </span>
          <input
            type="range"
            className="elo-range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            style={{ ["--p" as string]: `${((zoom - 1) / 2) * 100}%` }}
            onChange={(e) => changeZoom(Number(e.target.value))}
            aria-label={t("zoom")}
          />
          <span className="text-xs font-bold text-slate-400" aria-hidden>
            +
          </span>
        </div>
        {err && <p className="mt-2 text-center text-xs font-semibold text-rose-300">{t("photoErr")}</p>}

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="ctl-btn !py-3" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button className="play-btn !py-3" onClick={save}>
            {t("save")}
          </button>
        </div>
        <p className="mt-2 text-center text-[10px] text-slate-600" dir="ltr">
          {AVATAR_PX}×{AVATAR_PX}
        </p>
      </div>
    </div>
  );
}

function CameraIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.2" r="3.6" />
    </svg>
  );
}
