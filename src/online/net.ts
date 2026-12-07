// ──────────────────────────────────────────────────────────────
//  UNBEATEN – online play (peer-to-peer)
//
//  • Rendezvous ("who is in room 123456?")  → tiny public pub/sub topic on ntfy.sh (signaling only,
//    carries invites + connection handshakes, never moves). Swap `Signaling` for your own server any time.
//  • The match itself                       → WebRTC data channel straight between the two devices.
//    ICE/STUN punches through the routers (NAT). Nobody's router has to "accept" anything manually.
//  • "Server" of the match = the HOST = the side that created the offer. If the host's router blocks
//    the connection, we automatically retry with the roles swapped (the invited player becomes host).
// ──────────────────────────────────────────────────────────────

export const SIGNAL_BASE = "https://ntfy.sh";
/** Add a TURN server here (relay) if you want 100 % connectivity behind very strict routers. */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:global.stun.twilio.com:3478"] },
  // { urls: "turn:YOUR_TURN_HOST:3478", username: "user", credential: "pass" },
];

const ATTEMPT_TIMEOUT = 14_000; // ms to wait for a direct link before swapping roles
const GATHER_TIMEOUT = 3_000; // ms to wait for ICE candidates before sending the SDP

export interface Peer {
  id: string;
  name: string;
}

type Sig =
  | { k: "hello"; from: string; name: string; reply: boolean }
  | { k: "bye"; from: string }
  | { k: "invite"; from: string; to: string; name: string }
  | { k: "accept"; from: string; to: string }
  | { k: "decline"; from: string; to: string }
  | { k: "cancel"; from: string; to: string }
  | { k: "offer"; from: string; to: string; attempt: number; sdp: string }
  | { k: "answer"; from: string; to: string; attempt: number; sdp: string }
  | { k: "swap"; from: string; to: string; attempt: number };

export const newCode = (): string => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000));
};
export const validCode = (s: string) => /^\d{6}$/.test(s);
const newId = () => {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
};

/** An open, reliable, ordered connection to one opponent. Messages sent before a handler is attached are queued. */
export class Link {
  private queue: unknown[] = [];
  private handler: ((m: any) => void) | null = null;
  private closeHandlers = new Set<() => void>();
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval>;
  private lastSeen = Date.now();

  constructor(
    readonly pc: RTCPeerConnection,
    readonly dc: RTCDataChannel,
    readonly isHost: boolean,
    readonly peer: Peer,
  ) {
    dc.onmessage = (ev) => {
      this.lastSeen = Date.now();
      let m: any;
      try {
        m = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (m && m.t === "ping") return;
      if (this.handler) this.handler(m);
      else this.queue.push(m);
    };
    dc.onclose = () => this.shutdown();
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this.shutdown();
    };
    // heartbeat + dead-peer detection (tab closed / network dropped without a clean close)
    this.pingTimer = setInterval(() => {
      this.send({ t: "ping" });
      if (Date.now() - this.lastSeen > 25_000) this.shutdown();
    }, 5_000);
  }

  set onMessage(h: ((m: any) => void) | null) {
    this.handler = h;
    if (h) while (this.queue.length) h(this.queue.shift());
  }
  onClose(h: () => void) {
    this.closeHandlers.add(h);
    return () => this.closeHandlers.delete(h);
  }
  get alive() {
    return !this.closed && this.dc.readyState === "open";
  }
  send(m: unknown) {
    if (this.dc.readyState !== "open") return;
    try {
      this.dc.send(JSON.stringify(m));
    } catch {
      /* ignore */
    }
  }
  private shutdown() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pingTimer);
    this.closeHandlers.forEach((h) => h());
    this.closeHandlers.clear();
  }
  close() {
    this.send({ t: "bye" });
    this.shutdown();
    try {
      this.dc.close();
      this.pc.close();
    } catch {
      /* ignore */
    }
  }
}

export interface RoomEvents {
  onStatus: (s: "connecting" | "ready" | "error") => void;
  onPeers: (peers: Peer[]) => void;
  onInvite: (from: Peer) => void;
  /** an invite we sent / received is over without a game */
  onInviteEnd: (peerId: string, why: "declined" | "cancelled" | "failed") => void;
  /** we accepted / the other accepted and the direct link is being negotiated */
  onLinking: (peer: Peer) => void;
  onLink: (link: Link) => void;
}

/** One lobby: everybody who typed the same 6-digit code lands here. */
export class Room {
  readonly id = newId();
  private es: EventSource | null = null;
  private peers = new Map<string, Peer>();
  private pendingOut: string | null = null; // we invited this peer
  private expect: string | null = null; // we will get / are getting a link with this peer
  private attempt = 0;
  private pc: RTCPeerConnection | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dead = false;

  constructor(
    readonly code: string,
    readonly name: string,
    private ev: RoomEvents,
  ) {}

  private get topic() {
    return `${SIGNAL_BASE}/unbeaten-v1-${this.code}`;
  }

  // ── lifecycle ────────────────────────────────────────────
  start() {
    this.ev.onStatus("connecting");
    const es = new EventSource(`${this.topic}/sse`);
    this.es = es;
    es.addEventListener("open", () => {
      this.ev.onStatus("ready");
      void this.post({ k: "hello", from: this.id, name: this.name, reply: true });
    });
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.event !== "message" || typeof d.message !== "string") return;
        const m = JSON.parse(d.message) as Sig;
        if (m && m.from && m.from !== this.id) this.handle(m);
      } catch {
        /* not ours */
      }
    };
    es.onerror = () => {
      if (!this.dead && es.readyState === EventSource.CLOSED) this.ev.onStatus("error");
      else if (!this.dead) this.ev.onStatus("connecting");
    };
  }

  /** ask everyone in the room to announce themselves again */
  refresh() {
    void this.post({ k: "hello", from: this.id, name: this.name, reply: true });
  }

  /** leave the room (keeps an open Link alive) */
  close() {
    if (this.dead) return;
    this.dead = true;
    this.clearTimer();
    this.es?.close();
    // tell the others, even while the page is unloading
    try {
      void fetch(this.topic, { method: "POST", body: JSON.stringify({ k: "bye", from: this.id }), keepalive: true });
    } catch {
      /* ignore */
    }
    if (this.pc && this.expect) {
      try {
        this.pc.close();
      } catch {
        /* ignore */
      }
    }
  }

  private async post(m: Sig) {
    try {
      await fetch(this.topic, { method: "POST", body: JSON.stringify(m) });
    } catch {
      /* offline – the status badge reflects it */
    }
  }

  private emitPeers() {
    this.ev.onPeers([...this.peers.values()].sort((a, b) => a.name.localeCompare(b.name)));
  }

  // ── invitations ──────────────────────────────────────────
  invite(peerId: string) {
    this.pendingOut = peerId;
    void this.post({ k: "invite", from: this.id, to: peerId, name: this.name });
  }
  cancelInvite() {
    if (!this.pendingOut) return;
    void this.post({ k: "cancel", from: this.id, to: this.pendingOut });
    this.pendingOut = null;
    this.abortLink();
  }
  accept(peerId: string) {
    this.expect = peerId;
    this.attempt = 0;
    void this.post({ k: "accept", from: this.id, to: peerId });
    const p = this.peers.get(peerId);
    if (p) this.ev.onLinking(p);
    this.armTimer(peerId, false);
  }
  decline(peerId: string) {
    void this.post({ k: "decline", from: this.id, to: peerId });
  }

  // ── signaling handler ────────────────────────────────────
  private handle(m: Sig) {
    if ("to" in m && m.to !== this.id) return;
    switch (m.k) {
      case "hello": {
        this.peers.set(m.from, { id: m.from, name: m.name });
        this.emitPeers();
        if (m.reply) void this.post({ k: "hello", from: this.id, name: this.name, reply: false });
        break;
      }
      case "bye": {
        this.peers.delete(m.from);
        this.emitPeers();
        if (this.pendingOut === m.from || this.expect === m.from) {
          this.pendingOut = null;
          this.abortLink();
          this.ev.onInviteEnd(m.from, "cancelled");
        }
        break;
      }
      case "invite": {
        this.peers.set(m.from, { id: m.from, name: m.name });
        this.emitPeers();
        this.ev.onInvite({ id: m.from, name: m.name });
        break;
      }
      case "cancel": {
        if (this.expect === m.from) this.abortLink();
        this.ev.onInviteEnd(m.from, "cancelled");
        break;
      }
      case "decline": {
        if (this.pendingOut === m.from) {
          this.pendingOut = null;
          this.ev.onInviteEnd(m.from, "declined");
        }
        break;
      }
      case "accept": {
        if (this.pendingOut !== m.from) return;
        this.expect = m.from;
        this.attempt = 0;
        const p = this.peers.get(m.from);
        if (p) this.ev.onLinking(p);
        void this.makeOffer(m.from);
        break;
      }
      case "offer": {
        if (this.expect !== m.from || m.attempt < this.attempt) return;
        this.attempt = m.attempt;
        void this.makeAnswer(m.from, m.sdp);
        break;
      }
      case "answer": {
        if (this.expect !== m.from || m.attempt !== this.attempt || !this.pc) return;
        this.pc.setRemoteDescription({ type: "answer", sdp: m.sdp }).catch(() => undefined);
        break;
      }
      case "swap": {
        // the other side could not reach us – now WE create the offer (and become the host)
        if (this.expect !== m.from) return;
        this.attempt = m.attempt;
        this.resetPc();
        void this.makeOffer(m.from);
        break;
      }
    }
  }

  // ── WebRTC ───────────────────────────────────────────────
  private resetPc() {
    this.clearTimer();
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        /* ignore */
      }
      this.pc = null;
    }
  }
  private abortLink() {
    this.resetPc();
    this.expect = null;
    this.attempt = 0;
  }
  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private gathered(pc: RTCPeerConnection) {
    return new Promise<void>((res) => {
      if (pc.iceGatheringState === "complete") return res();
      const done = () => {
        clearTimeout(t);
        pc.removeEventListener("icegatheringstatechange", chk);
        res();
      };
      const chk = () => pc.iceGatheringState === "complete" && done();
      const t = setTimeout(done, GATHER_TIMEOUT);
      pc.addEventListener("icegatheringstatechange", chk);
    });
  }

  private arm(peerId: string, pc: RTCPeerConnection, isHost: boolean) {
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && this.pc === pc) this.onAttemptFailed(peerId, isHost);
    };
  }

  /** timer for the answering side: if nothing arrives, give up with a clear error */
  private armTimer(peerId: string, isHost: boolean) {
    this.clearTimer();
    this.timer = setTimeout(() => this.onAttemptFailed(peerId, isHost), ATTEMPT_TIMEOUT * (isHost ? 1 : 2.2));
  }

  private onAttemptFailed(peerId: string, isHost: boolean) {
    if (this.dead || this.expect !== peerId) return;
    if (isHost && this.attempt === 0) {
      // my router/NAT could not host the match → ask the other player to try hosting instead
      this.attempt = 1;
      this.resetPc();
      void this.post({ k: "swap", from: this.id, to: peerId, attempt: 1 });
      this.armTimer(peerId, false);
      return;
    }
    this.pendingOut = null;
    this.abortLink();
    this.ev.onInviteEnd(peerId, "failed");
  }

  private finish(peerId: string, pc: RTCPeerConnection, dc: RTCDataChannel, isHost: boolean) {
    this.clearTimer();
    const peer = this.peers.get(peerId) ?? { id: peerId, name: "?" };
    const link = new Link(pc, dc, isHost, peer);
    this.pc = null;
    this.expect = null;
    this.pendingOut = null;
    this.ev.onLink(link);
  }

  private async makeOffer(peerId: string) {
    this.resetPc();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.arm(peerId, pc, true);
    const dc = pc.createDataChannel("game", { ordered: true });
    dc.onopen = () => this.pc === pc && this.finish(peerId, pc, dc, true);
    this.armTimer(peerId, true);
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await this.gathered(pc);
      if (this.pc !== pc) return;
      await this.post({ k: "offer", from: this.id, to: peerId, attempt: this.attempt, sdp: pc.localDescription!.sdp });
    } catch {
      this.onAttemptFailed(peerId, true);
    }
  }

  private async makeAnswer(peerId: string, sdp: string) {
    this.resetPc();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.arm(peerId, pc, false);
    pc.ondatachannel = (e) => {
      const dc = e.channel;
      if (dc.readyState === "open") this.pc === pc && this.finish(peerId, pc, dc, false);
      else dc.onopen = () => this.pc === pc && this.finish(peerId, pc, dc, false);
    };
    this.armTimer(peerId, false);
    try {
      await pc.setRemoteDescription({ type: "offer", sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await this.gathered(pc);
      if (this.pc !== pc) return;
      await this.post({ k: "answer", from: this.id, to: peerId, attempt: this.attempt, sdp: pc.localDescription!.sdp });
    } catch {
      this.onAttemptFailed(peerId, false);
    }
  }
}

export const defaultName = (lang: "ar" | "en") => {
  const n = String(1000 + Math.floor(Math.random() * 9000));
  return lang === "ar" ? `لاعب ${n}` : `Player ${n}`;
};
