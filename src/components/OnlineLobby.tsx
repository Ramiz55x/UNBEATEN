import { useEffect, useRef, useState } from "react";
import type { Lang, TKey } from "../lib/i18n";
import { sfx } from "../lib/sound";
import type { Rating } from "../lib/storage";
import { Room, validCode, type Link, type Peer, type Scope } from "../online/net";
import { useProfile } from "../lib/profile";
import { Avatar } from "./Avatar";
import { IconBack } from "./Icons";
import { RookMark, Wordmark } from "./Logo";

interface Props {
  t: (k: TKey) => string;
  lang: Lang;
  online: boolean;
  rating: Rating;
  /** room code of a friend picked from the friends list */
  initialCode?: string | null;
  onBack: () => void;
  onLink: (l: Link) => void;
}

type Phase = { k: "idle" } | { k: "waiting"; peer: Peer } | { k: "linking"; peer: Peer };

export function OnlineLobby({ t, lang, online, rating, initialCode, onBack, onLink }: Props) {
  const profile = useProfile();
  const myCode = profile.id; // permanent player code: friends use it to reach you
  const myName = profile.name;
  const friendRoom = !!initialCode && validCode(initialCode) && initialCode !== myCode;
  const [mode, setMode] = useState<"code" | "lan" | "rand">("code");
  const [code, setCode] = useState(friendRoom ? (initialCode as string) : myCode);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<"connecting" | "ready" | "error" | "unconfigured">("connecting");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [incoming, setIncoming] = useState<Peer | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [note, setNote] = useState<TKey | null>(null);
  const [copied, setCopied] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const handedOver = useRef(false);
  const cb = useRef({ onLink, t });
  cb.current = { onLink, t };
  const eloRef = useRef(rating.elo);
  eloRef.current = rating.elo;

  // (re)create the room whenever the active code changes
  useEffect(() => {
    if (!online) return;
    setPeers([]);
    setIncoming(null);
    setPhase({ k: "idle" });
    const scope: Scope = mode === "lan" ? { kind: "lan" } : mode === "rand" ? { kind: "rand", elo: eloRef.current } : { kind: "code", code };
    const room = new Room(scope, myName, {
      onStatus: setStatus,
      onPeers: setPeers,
      onInvite: (p) => {
        sfx.select();
        setIncoming(p);
      },
      onLinking: (p) => {
        setIncoming(null);
        setPhase({ k: "linking", peer: p });
      },
      onInviteEnd: (_id, why) => {
        setIncoming(null);
        setPhase({ k: "idle" });
        setNote(why === "declined" ? "inviteDeclined" : why === "cancelled" ? "inviteCancelled" : "inviteFailed");
      },
      onLink: (l) => {
        handedOver.current = true;
        room.close();
        sfx.start();
        cb.current.onLink(l);
      },
    });
    roomRef.current = room;
    room.start();
    const unload = () => room.close();
    window.addEventListener("pagehide", unload);
    return () => {
      window.removeEventListener("pagehide", unload);
      room.close();
      roomRef.current = null;
    };
  }, [code, mode, online, myName]);

  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(id);
  }, [note]);

  const join = () => {
    if (!validCode(draft)) return;
    sfx.click();
    setCode(draft);
    setDraft("");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(myCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const invite = (p: Peer) => {
    sfx.click();
    setNote(null);
    setPhase({ k: "waiting", peer: p });
    roomRef.current?.invite(p.id);
  };
  const cancel = () => {
    roomRef.current?.cancelInvite();
    setPhase({ k: "idle" });
  };

  const busy = phase.k !== "idle";
  const inOwnRoom = code === myCode;
  const statusText = !online
    ? t("needNet")
    : status === "unconfigured"
      ? t("serverNotSet")
      : status === "ready"
        ? t("connReady")
        : status === "error"
          ? t("connError")
          : t("connServer");

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="menu-bg" aria-hidden />
      <div className="relative z-10 mx-auto flex h-full w-full max-w-md flex-col gap-3 overflow-y-auto px-4 py-3">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <button
            onClick={() => {
              sfx.click();
              onBack();
            }}
            className="icon-btn"
            aria-label={t("menu")}
          >
            <IconBack rtl={lang === "ar"} />
          </button>
          <div className="flex items-center gap-2">
            <RookMark size={16} className="text-sky-300" />
            <Wordmark className="text-sm text-white" />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
            <span className={`status-dot ${status === "ready" && online ? "bg-emerald-400" : status === "error" ? "bg-rose-400" : "bg-slate-500"}`} />
            {statusText}
          </div>
        </div>

        <h2 className="text-center text-xl font-extrabold text-white">{t("onlineTitle")}</h2>

        {mode === "rand" ? (
          <section className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-8 text-center">
            <span className="think-dots">
              <i />
              <i />
              <i />
            </span>
            <p className="text-lg font-extrabold text-white">{phase.k === "linking" ? t("foundOpponent") : t("searching")}</p>
            <p className="text-xs text-slate-300">{phase.k === "linking" ? `${phase.peer.name} — ${t("linking")}` : t("searchingSub")}</p>
            <p className="text-sm font-bold text-sky-200">
              {t("yourRating")}: <span dir="ltr">{rating.elo}</span>
            </p>
            {phase.k !== "linking" && (
              <button
                className="ghost-btn"
                onClick={() => {
                  sfx.click();
                  setMode("code");
                }}
              >
                {t("cancel")}
              </button>
            )}
          </section>
        ) : (
          <>

        <div className="grid shrink-0 grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-white/5 p-1">
          {(["code", "lan"] as const).map((k) => (
            <button
              key={k}
              disabled={busy}
              onClick={() => {
                if (mode === k) return;
                sfx.click();
                setMode(k);
              }}
              className={`rounded-xl px-3 py-2 text-[13px] font-bold transition ${mode === k ? "bg-sky-400/90 text-slate-950" : "text-slate-300"}`}
            >
              {k === "code" ? t("tabCode") : t("tabLan")}
            </button>
          ))}
        </div>

        {mode === "code" && (
          <section className="shrink-0 rounded-2xl border border-sky-300/25 bg-sky-300/10 p-3 text-center">
            <p className="mb-2 text-xs font-bold text-sky-100">
              {t("yourRating")}: <span dir="ltr" className="text-base font-black text-white">{rating.elo}</span>
            </p>
            <button
              className="play-btn !py-3"
              disabled={busy || !online || status === "unconfigured"}
              onClick={() => {
                sfx.click();
                setNote(null);
                setMode("rand");
              }}
            >
              {t("randomPlay")}
            </button>
            <p className="mt-2 text-[11px] text-slate-300">{t("randomSub")}</p>
          </section>
        )}

        {/* my code */}
        {mode === "code" && (
        <section className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
          <h3 className="section-title">{t("yourCode")}</h3>
          <div className="mt-1 flex items-center justify-center gap-3">
            <span className="select-all text-4xl font-black tracking-[0.25em] text-white" dir="ltr">
              {myCode}
            </span>
            <button className="ctl-btn !px-3 !py-1.5 text-xs" onClick={copy}>
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
        </section>
        )}

        {/* enter friend's code */}
        {mode === "code" && (
        <section>
          <h3 className="section-title">{t("enterCode")}</h3>
          <div className="flex gap-2" dir="ltr">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onKeyDown={(e) => e.key === "Enter" && join()}
              inputMode="numeric"
              placeholder="000000"
              maxLength={6}
              disabled={busy}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/25 px-4 py-3 text-center text-xl font-bold tracking-[0.3em] text-white outline-none focus:border-sky-300/60"
            />
            <button className="play-btn !w-auto !px-5" onClick={join} disabled={!validCode(draft) || busy}>
              {t("join")}
            </button>
          </div>
          {!inOwnRoom && (
            <button className="ghost-btn mt-2" disabled={busy} onClick={() => (sfx.click(), setCode(myCode))}>
              {t("backToMyCode")}
            </button>
          )}
        </section>
        )}

        {/* players in this room */}
        <section className="min-h-0">
          <div className="flex items-center justify-between">
            <h3 className="section-title !mb-0">
              {mode === "lan" ? t("lanPlayers") : t("playersHere")}
              {mode === "code" && (
                <>
                  {" "}
                  · <span dir="ltr">{code}</span>
                </>
              )}
            </h3>
            <button className="text-[11px] font-bold text-sky-300" onClick={() => roomRef.current?.refresh()}>
              {t("refresh")}
            </button>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            <div className="player-card">
              <Avatar src={profile.avatar} size={30} />
              <span className="truncate text-[13px] font-bold text-white">
                {myName} <span className="text-slate-400">({t("you")})</span>
              </span>
            </div>
            {peers.length === 0 && (
              <p className="px-1 py-3 text-center text-xs text-slate-400">{mode === "lan" ? t("lanEmpty") : friendRoom && code === initialCode ? t("friendRoomHint") : t("waitingFriend")}</p>
            )}
            {peers.map((p) => (
              <div key={p.id} className="player-card justify-between">
                <span className="flex min-w-0 items-center gap-2.5">
                  <Avatar src={null} size={30} />
                  <span className="truncate text-[13px] font-bold text-white">{p.name}</span>
                </span>
                <button className="ctl-btn !px-4 !py-1.5 text-xs" disabled={busy} onClick={() => invite(p)}>
                  {t("invite")}
                </button>
              </div>
            ))}
          </div>
        </section>

        {phase.k !== "idle" && (
          <div className="rounded-xl border border-sky-300/25 bg-sky-300/10 px-3 py-2 text-center text-xs font-semibold text-sky-100">
            <div>
              {phase.peer.name} — {phase.k === "waiting" ? t("inviteSent") : t("linking")}
            </div>
            {phase.k === "waiting" && (
              <button className="mt-2 text-[11px] font-bold text-rose-200 underline" onClick={cancel}>
                {t("cancel")}
              </button>
            )}
          </div>
        )}
        {note && <div className="rounded-xl border border-rose-300/25 bg-rose-300/10 px-3 py-2 text-center text-xs font-semibold text-rose-100">{t(note)}</div>}

        <p className="text-center text-[11px] font-bold text-sky-300/90">⏱ {t("timeRule")}</p>
        <p className="pb-2 text-center text-[10px] leading-relaxed text-slate-500">{mode === "lan" ? t("lanPrivacy") : t("onlinePrivacy")}</p>
          </>
        )}
      </div>

      {incoming && (
        <div className="overlay">
          <div className="modal">
            <p className="mb-1 text-center text-base font-extrabold text-white">{incoming.name}</p>
            <p className="mb-5 text-center text-sm text-slate-300">{t("inviteFrom")}</p>
            <div className="grid grid-cols-2 gap-3">
              <button
                className="ctl-btn ctl-btn-danger !py-3"
                onClick={() => {
                  roomRef.current?.decline(incoming.id);
                  setIncoming(null);
                }}
              >
                {t("decline")}
              </button>
              <button
                className="play-btn !py-3"
                onClick={() => {
                  sfx.click();
                  roomRef.current?.accept(incoming.id);
                  setPhase({ k: "linking", peer: incoming });
                  setIncoming(null);
                }}
              >
                {t("accept")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
