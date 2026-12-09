// ──────────────────────────────────────────────────────────────
//  UNBEATEN – online play
//
//  Server  : your Wispbyte server (server/server.js). Set its address in /online.config.json.
//  Two ways to play:
//   1. Code / internet : everybody that types the same 6-digit code lands in one lobby. After an invite is
//                        accepted the match runs THROUGH the Wispbyte server (relay) – works on any network.
//   2. Same network    : the server lists the devices that reach it from the same public IP (= same router).
//                        The match then runs DIRECTLY between the two phones over the router (WebRTC, the
//                        server only helps them find each other). If the router blocks it (guest Wi-Fi /
//                        client isolation) it silently falls back to the server relay.
//   3. Random player   : "queue" on the server pairs you with the player whose ELO is closest to yours. The match
//                        runs through the server and counts for your rating.
//
//  A match that runs through the server survives short connection drops (phone sleeping, Wi-Fi ↔ mobile data):
//  the server keeps the seat for ~30 s and this file silently reconnects ("resume"). The opponent only wins when
//  the server really reports that the other player is gone, never because of a few seconds of silence.
// ──────────────────────────────────────────────────────────────
import cfg from "../../online.config.json";

/** ws(s):// address of the Wispbyte server (no trailing slash). */
export const SERVER_URL: string = String(cfg.serverUrl ?? "")
  .trim()
  .replace(/^http/i, "ws")
  .replace(/\/+$/, "")
  .replace(/\/ws$/, "");

/** STUN is only a helper; on one router the phones connect with their local (host) addresses. */
export const ICE_SERVERS: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

const DIRECT_TIMEOUT = 7_000; // host: ms to wait for the direct (router) link before using the server relay
const GUEST_TIMEOUT = 20_000; // guest: ms to wait for the host's decision
const DEAD_AFTER_LAN = 45_000; // direct link: ms of silence before it is declared lost
// Through the server a silent opponent is NOT a dead one: a hidden browser tab / sleeping phone only runs its timers
// about once a minute, and the server already reports real disconnects ("peerAway"/"peerLeft") by itself.
const DEAD_AFTER_RELAY = 100_000;
const FROZEN_GAP = 8_000; // the 5 s ping timer was late by more than this → THIS device was frozen, not the opponent
const RESUME_MS = 70_000; // how long we keep trying to come back to a running server match

export interface Peer {
  id: string;
  name: string;
  /** rating of the opponent (random / ranked matches only) */
  elo?: number;
}

export type Scope = { kind: "code"; code: string } | { kind: "lan" } | { kind: "rand"; elo: number };

export type CloseWhy = "lost" | "peerLeft";

export const newCode = (): string => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000));
};
export const validCode = (s: string) => /^\d{6}$/.test(s);

// ── one open connection to the opponent ───────────────────────
interface Tx {
  send(s: string): void;
  close(): void;
  ready(): boolean;
  /** called when the other side has been silent for too long; without it the link is simply declared lost */
  stale?(): void;
}

/** An open, reliable, ordered connection to one opponent. Messages sent before a handler is attached are queued. */
export class Link {
  private queue: unknown[] = [];
  private handler: ((m: any) => void) | null = null;
  private closeHandlers = new Set<(why: CloseWhy) => void>();
  private stateHandlers = new Set<() => void>();
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval>;
  private lastSeen = Date.now();
  private lastTimer = Date.now();
  /** the opponent's connection dropped; the server is holding his seat */
  peerAway = false;
  /** my own connection dropped; I am reconnecting */
  selfAway = false;

  constructor(
    readonly peer: Peer,
    readonly isHost: boolean,
    /** "relay" = through the Wispbyte server, "lan" = straight over the router */
    readonly via: "relay" | "lan",
    private tx: Tx,
    /** a rated match (found with "random player") */
    readonly ranked = false,
  ) {
    // coming back to the app: whatever silence there was happened while WE were asleep
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) this.lastSeen = Date.now();
      });
    this.pingTimer = setInterval(() => {
      const now = Date.now();
      const frozen = now - this.lastTimer > FROZEN_GAP; // this device's timers were paused (screen off / background tab)
      this.lastTimer = now;
      if (frozen) this.lastSeen = now;
      this.send({ t: "ping" });
      const limit = this.via === "relay" ? DEAD_AFTER_RELAY : DEAD_AFTER_LAN;
      if (now - this.lastSeen > limit && !this.selfAway && !this.peerAway && !document.hidden) {
        if (this.tx.stale) {
          this.lastSeen = Date.now();
          this.tx.stale();
        } else this.fail("lost");
      }
    }, 5_000);
  }

  /** transport → link */
  push(raw: string) {
    this.lastSeen = Date.now();
    let m: any;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m && m.t === "ping") return;
    if (this.handler) this.handler(m);
    else this.queue.push(m);
  }
  /** transport → link: the connection is gone for good */
  fail(why: CloseWhy = "lost") {
    this.shutdown(why);
  }
  /** transport → link: a side lost / regained its connection (relay matches only) */
  setAway(who: "self" | "peer", v: boolean) {
    if (this.closed) return;
    if (who === "self") {
      if (this.selfAway === v) return;
      this.selfAway = v;
    } else {
      if (this.peerAway === v) return;
      this.peerAway = v;
    }
    if (!v) this.lastSeen = Date.now();
    this.stateHandlers.forEach((h) => h());
  }

  set onMessage(h: ((m: any) => void) | null) {
    this.handler = h;
    if (h) while (this.queue.length) h(this.queue.shift());
  }
  onClose(h: (why: CloseWhy) => void) {
    this.closeHandlers.add(h);
    return () => this.closeHandlers.delete(h);
  }
  /** fires when peerAway / selfAway change */
  onState(h: () => void) {
    this.stateHandlers.add(h);
    return () => this.stateHandlers.delete(h);
  }
  get alive() {
    return !this.closed && this.tx.ready();
  }
  send(m: unknown) {
    if (!this.tx.ready()) return;
    if (this.selfAway && (m as { t?: string })?.t === "ping") return;
    try {
      this.tx.send(JSON.stringify(m));
    } catch {
      /* ignore */
    }
  }
  private shutdown(why: CloseWhy) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pingTimer);
    this.closeHandlers.forEach((h) => h(why));
    this.closeHandlers.clear();
    this.stateHandlers.clear();
  }
  /** I leave the match on purpose (my own screen handles the result, nobody is notified through onClose) */
  close() {
    if (this.closed) return;
    this.send({ t: "bye" });
    this.closed = true;
    clearInterval(this.pingTimer);
    this.closeHandlers.clear();
    this.stateHandlers.clear();
    try {
      this.tx.close();
    } catch {
      /* ignore */
    }
  }
}

export interface RoomEvents {
  onStatus: (s: "connecting" | "ready" | "error" | "unconfigured") => void;
  onPeers: (peers: Peer[]) => void;
  onInvite: (from: Peer) => void;
  /** an invite we sent / received is over without a game */
  onInviteEnd: (peerId: string, why: "declined" | "cancelled" | "failed") => void;
  /** the invite was accepted and the match is being set up */
  onLinking: (peer: Peer) => void;
  onLink: (link: Link) => void;
}

/** One lobby on the server (a code room, or "everybody on my network"). */
export class Room {
  private ws: WebSocket | null = null;
  private peers: Peer[] = [];
  private pendingOut: string | null = null; // we invited this peer
  private incomingFrom: string | null = null; // this peer invited us
  private dead = false;
  private handed = false; // the socket now belongs to a relay Link
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private myId = "";
  private myToken = "";

  // LAN pairing
  private pair: { peer: Peer; host: boolean } | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private decided = false;
  private pendingCands: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  private pairTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly scope: Scope,
    readonly name: string,
    private ev: RoomEvents,
  ) {}

  // ── lifecycle ────────────────────────────────────────────
  start() {
    if (!SERVER_URL) {
      this.ev.onStatus("unconfigured");
      return;
    }
    this.connect();
  }

  private connect() {
    if (this.dead || this.handed) return;
    this.ev.onStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${SERVER_URL}/ws`);
    } catch {
      this.ev.onStatus("error");
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      if (this.scope.kind === "rand") this.raw({ k: "queue", name: this.name, elo: this.scope.elo });
      else this.raw({ k: "join", name: this.name, mode: this.scope.kind, code: this.scope.kind === "code" ? this.scope.code : undefined });
    };
    ws.onmessage = (e) => {
      let m: any;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m && typeof m.k === "string") this.handle(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // released (match started) or replaced
      this.ws = null;
      if (this.dead) return;
      this.peers = [];
      this.ev.onPeers([]);
      if (this.pair || this.pendingOut || this.incomingFrom) {
        const id = this.pair?.peer.id ?? this.pendingOut ?? this.incomingFrom ?? "";
        this.resetPairing();
        this.pendingOut = null;
        this.incomingFrom = null;
        this.ev.onInviteEnd(id, "failed");
      }
      this.ev.onStatus("error");
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.dead || this.handed || this.retryTimer) return;
    const wait = Math.min(10_000, 1_200 * 2 ** this.retry++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, wait);
  }

  /** ask the server for the current list again */
  refresh() {
    this.raw({ k: "refresh" });
  }

  /** leave (keeps an already running match alive) */
  close() {
    if (this.dead) return;
    this.dead = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.resetPairing();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
  }

  private raw(m: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  // ── invitations ──────────────────────────────────────────
  invite(peerId: string) {
    this.pendingOut = peerId;
    this.raw({ k: "invite", to: peerId });
  }
  cancelInvite() {
    if (!this.pendingOut) return;
    this.raw({ k: "cancel", to: this.pendingOut });
    this.pendingOut = null;
  }
  accept(peerId: string) {
    if (this.incomingFrom !== peerId) return;
    this.incomingFrom = null;
    this.raw({ k: "accept", to: peerId });
  }
  decline(peerId: string) {
    if (this.incomingFrom === peerId) this.incomingFrom = null;
    this.raw({ k: "decline", to: peerId });
  }

  // ── server messages ──────────────────────────────────────
  private handle(m: any) {
    switch (m.k) {
      case "welcome":
        this.myId = String(m.id ?? "");
        this.myToken = String(m.token ?? "");
        break;
      case "joined":
      case "queued":
        this.ev.onStatus("ready");
        break;
      case "error":
        this.ev.onStatus("error");
        break;
      case "peers": {
        if (!Array.isArray(m.peers)) return;
        this.peers = m.peers
          .filter((p: any) => p && typeof p.id === "string")
          .map((p: any) => ({ id: p.id, name: String(p.name ?? "?") }))
          .sort((a: Peer, b: Peer) => a.name.localeCompare(b.name));
        this.ev.onPeers(this.peers);
        break;
      }
      case "invite": {
        const from = m.from as Peer;
        if (!from?.id) return;
        if (this.incomingFrom && this.incomingFrom !== from.id) {
          this.raw({ k: "decline", to: from.id }); // one invitation at a time
          return;
        }
        this.incomingFrom = from.id;
        this.ev.onInvite({ id: from.id, name: String(from.name ?? "?") });
        break;
      }
      case "cancelled": {
        const id = m.from?.id as string | undefined;
        if (id && this.incomingFrom === id) this.incomingFrom = null;
        else if (id && this.pendingOut !== id) return;
        else this.pendingOut = null;
        this.ev.onInviteEnd(id ?? "", "cancelled");
        break;
      }
      case "declined": {
        const id = m.from?.id as string | undefined;
        if (!id || this.pendingOut !== id) return;
        this.pendingOut = null;
        this.ev.onInviteEnd(id, "declined");
        break;
      }
      case "paired": {
        const peer: Peer = { id: String(m.peer?.id), name: String(m.peer?.name ?? "?") };
        if (typeof m.peer?.elo === "number" && Number.isFinite(m.peer.elo)) peer.elo = Math.round(m.peer.elo);
        this.pendingOut = null;
        this.incomingFrom = null;
        this.ev.onLinking(peer);
        if (m.mode === "lan") this.startDirect(peer, !!m.host);
        else this.finishRelay(peer, !!m.host, m.mode === "ranked");
        break;
      }
      case "peerLeft": {
        if (!this.pair) return;
        const id = this.pair.peer.id;
        this.resetPairing();
        this.ev.onInviteEnd(id, "cancelled");
        this.rejoin();
        break;
      }
      case "signal":
        void this.onSignal(m.data);
        break;
    }
  }

  /** drop the (stale) socket and join the lobby again */
  private rejoin() {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.peers = [];
    this.ev.onPeers([]);
    this.retry = 0;
    this.connect();
  }

  // ── relay (through the server) ───────────────────────────
  private finishRelay(peer: Peer, host: boolean, ranked = false) {
    const first = this.ws;
    if (!first) return;
    const id = this.myId;
    const token = this.myToken;
    this.resetPairing();
    this.ws = null;
    this.handed = true;

    let cur: WebSocket | null = first;
    let live = true; // `cur` is attached to my seat on the server
    let closed = false;
    let attempt = 0;
    let deadline = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const out: string[] = []; // what I sent while offline

    const raw = (o: unknown): boolean => {
      if (cur && live && cur.readyState === WebSocket.OPEN) {
        try {
          cur.send(JSON.stringify(o));
          return true;
        } catch {
          return false;
        }
      }
      return false;
    };

    const poke = () => {
      if (closed || live) return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!cur) connect();
    };
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      document.removeEventListener("visibilitychange", poke);
      window.removeEventListener("online", poke);
    };
    const giveUp = () => {
      if (closed) return;
      closed = true;
      stop();
      const s = cur;
      cur = null;
      try {
        s?.close();
      } catch {
        /* ignore */
      }
      link.fail("lost");
    };
    const schedule = () => {
      if (closed || timer) return;
      const wait = Math.min(3_000, 600 * 2 ** attempt++);
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, wait);
    };
    /** my socket is gone (or silent): hold the match and come back */
    const lost = (s: WebSocket | null) => {
      if (closed || !s || cur !== s) return;
      cur = null;
      live = false;
      try {
        s.close();
      } catch {
        /* ignore */
      }
      link.setAway("self", true);
      if (!deadline) deadline = Date.now() + RESUME_MS;
      schedule();
    };
    const attach = (s: WebSocket) => {
      s.onmessage = (e) => {
        if (cur !== s) return;
        let m: any;
        try {
          m = JSON.parse(String(e.data));
        } catch {
          return;
        }
        switch (m?.k) {
          case "relay":
            if (typeof m.d === "string") link.push(m.d);
            break;
          case "peerLeft":
            closed = true;
            stop();
            link.fail("peerLeft");
            try {
              s.close();
            } catch {
              /* ignore */
            }
            break;
          case "peerAway":
            link.setAway("peer", true);
            break;
          case "peerBack":
            link.setAway("peer", false);
            break;
          case "resumed":
            live = true;
            attempt = 0;
            deadline = 0;
            while (out.length) raw({ k: "relay", d: out.shift() });
            link.setAway("self", false);
            break;
          case "resumeFail":
            giveUp();
            break;
        }
      };
      s.onclose = () => {
        if (cur !== s || closed) return;
        if (live) lost(s);
        else {
          cur = null;
          schedule();
        }
      };
      s.onerror = null;
    };
    const connect = () => {
      if (closed || cur) return;
      if (Date.now() > deadline) return giveUp();
      let s: WebSocket;
      try {
        s = new WebSocket(`${SERVER_URL}/ws`);
      } catch {
        schedule();
        return;
      }
      cur = s;
      live = false;
      attach(s);
      s.onopen = () => {
        try {
          s.send(JSON.stringify({ k: "resume", id, token }));
        } catch {
          /* ignore */
        }
      };
    };

    const link: Link = new Link(
      peer,
      host,
      "relay",
      {
        send: (s) => {
          if (!raw({ k: "relay", d: s }) && out.length < 300) out.push(s);
        },
        close: () => {
          closed = true;
          raw({ k: "leave" });
          stop();
          const s = cur;
          cur = null;
          try {
            s?.close();
          } catch {
            /* ignore */
          }
        },
        ready: () => !closed,
        stale: () => lost(cur),
      },
      ranked,
    );
    document.addEventListener("visibilitychange", poke);
    window.addEventListener("online", poke);
    attach(first);
    this.ev.onLink(link);
  }

  // ── same network: direct over the router ─────────────────
  private signal(data: unknown) {
    this.raw({ k: "signal", data });
  }

  private resetPairing() {
    if (this.pairTimer) clearTimeout(this.pairTimer);
    this.pairTimer = null;
    if (this.pc) {
      this.pc.onicecandidate = this.pc.onconnectionstatechange = this.pc.ondatachannel = null;
      try {
        this.pc.close();
      } catch {
        /* ignore */
      }
    }
    this.pc = null;
    this.dc = null;
    this.pair = null;
    this.decided = false;
    this.pendingCands = [];
    this.remoteSet = false;
  }

  private startDirect(peer: Peer, host: boolean) {
    this.resetPairing();
    this.pair = { peer, host };
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    } catch {
      // no WebRTC on this device → the match goes through the server
      if (host) this.useRelay();
      else this.signal({ t: "nortc" });
      return;
    }
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) this.signal({ t: "cand", c: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && this.pc === pc && host) this.useRelay();
    };

    if (host) {
      const dc = pc.createDataChannel("game", { ordered: true });
      this.dc = dc;
      dc.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data));
          if (m.t === "ready") this.goDirect(); // the guest can talk to us over the router → both directions work
        } catch {
          /* ignore */
        }
      };
      this.pairTimer = setTimeout(() => this.useRelay(), DIRECT_TIMEOUT);
      void (async () => {
        try {
          await pc.setLocalDescription(await pc.createOffer());
          this.signal({ t: "offer", sdp: pc.localDescription!.sdp });
        } catch {
          this.useRelay();
        }
      })();
    } else {
      pc.ondatachannel = (e) => {
        const dc = e.channel;
        this.dc = dc;
        dc.onmessage = (ev) => {
          try {
            const m = JSON.parse(String(ev.data));
            if (m.t === "go") this.goDirect();
          } catch {
            /* ignore */
          }
        };
        const hello = () => dc.send(JSON.stringify({ t: "ready" }));
        if (dc.readyState === "open") hello();
        else dc.onopen = hello;
      };
      this.pairTimer = setTimeout(() => {
        if (this.pair?.peer.id === peer.id && !this.decided) {
          const id = peer.id;
          this.resetPairing();
          this.ev.onInviteEnd(id, "failed");
          this.rejoin();
        }
      }, GUEST_TIMEOUT);
    }
  }

  private async onSignal(d: any) {
    if (!this.pair || !d) return;
    // decisions that do not need a peer connection
    if (d.t === "relay" && !this.pair.host) {
      // the host could not reach us over the router → continue through the server
      const { peer, host } = this.pair;
      this.decided = true;
      this.finishRelay(peer, host);
      return;
    }
    if (d.t === "nortc" && this.pair.host) {
      this.useRelay();
      return;
    }
    if (!this.pc) return;
    const pc = this.pc;
    try {
      if (d.t === "offer" && !this.pair.host) {
        await pc.setRemoteDescription({ type: "offer", sdp: String(d.sdp) });
        this.remoteSet = true;
        await this.flushCands(pc);
        await pc.setLocalDescription(await pc.createAnswer());
        this.signal({ t: "answer", sdp: pc.localDescription!.sdp });
      } else if (d.t === "answer" && this.pair.host) {
        await pc.setRemoteDescription({ type: "answer", sdp: String(d.sdp) });
        this.remoteSet = true;
        await this.flushCands(pc);
      } else if (d.t === "cand") {
        if (this.remoteSet) await pc.addIceCandidate(d.c).catch(() => undefined);
        else this.pendingCands.push(d.c);
      }
    } catch {
      if (this.pair?.host) this.useRelay();
    }
  }

  private async flushCands(pc: RTCPeerConnection) {
    const list = this.pendingCands;
    this.pendingCands = [];
    for (const c of list) await pc.addIceCandidate(c).catch(() => undefined);
  }

  /** host: the router could not carry the match → use the server */
  private useRelay() {
    if (!this.pair || this.decided || !this.pair.host) return;
    this.decided = true;
    const { peer, host } = this.pair;
    this.signal({ t: "relay" });
    this.finishRelay(peer, host);
  }

  /** both directions of the direct link work: the match runs over the router, the server is released */
  private goDirect() {
    if (!this.pair || !this.pc || !this.dc || (this.pair.host && this.decided)) return;
    const { peer, host } = this.pair;
    const pc = this.pc;
    const dc = this.dc;
    this.decided = true;
    if (host) {
      try {
        dc.send(JSON.stringify({ t: "go" }));
      } catch {
        /* ignore */
      }
      this.raw({ k: "unpair" });
    }
    // detach from the lobby
    const ws = this.ws;
    this.ws = null;
    this.handed = true;
    if (this.pairTimer) clearTimeout(this.pairTimer);
    this.pairTimer = null;
    this.pc = null;
    this.dc = null;
    this.pair = null;
    pc.onicecandidate = pc.ondatachannel = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    const link = new Link(peer, host, "lan", {
      send: (s) => dc.send(s),
      close: () => {
        try {
          dc.close();
          pc.close();
        } catch {
          /* ignore */
        }
      },
      ready: () => dc.readyState === "open",
    });
    dc.onmessage = (e) => link.push(String(e.data));
    dc.onclose = () => link.fail();
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") link.fail();
    };
    this.ev.onLink(link);
  }
}

export const defaultName = (lang: "ar" | "en") => {
  const n = String(1000 + Math.floor(Math.random() * 9000));
  return lang === "ar" ? `لاعب ${n}` : `Player ${n}`;
};
