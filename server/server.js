// ──────────────────────────────────────────────────────────────
//  UNBEATEN – online server (runs on Wispbyte, Node.js)
//
//  • Lobby   : players are grouped in rooms
//                "code:123456"  → everybody who typed the same 6-digit code
//                "lan:<ip>"     → everybody that reaches this server from the same public IP
//                                 (= same router / same internet connection)
//  • Match   : when an invite is accepted both players are "paired". The server
//              relays the game messages between them (relay mode) or only forwards the
//              WebRTC handshake (LAN mode, where the game then runs directly over the router).
//  • Random : "queue" puts a player in the matchmaking pool; the server pairs the two players whose
//              ratings (ELO) are closest (the allowed gap grows while waiting). Match runs through the server.
//  • Resume  : if a player's socket drops in the middle of a relay match (phone sleeps, Wi-Fi → 4G...) the
//              match is NOT ended: the server holds the seat for AWAY_MS, buffers the other player's
//              messages and lets the phone come back with {k:"resume"}. Only after AWAY_MS the opponent
//              gets "peerLeft" (= win). This is what used to end games with a false "you won".
//  • Nothing is stored. No accounts, no logs of moves.
// ──────────────────────────────────────────────────────────────
import http from "node:http";
import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_PER_IP = 20;
const MAX_PER_ROOM = 60;
const MAX_PAYLOAD = 64 * 1024;
const HEARTBEAT_MS = 20_000;
const AWAY_MS = 75_000; // how long a dropped player may take to come back
const MAX_BUFFER = 300;

const started = Date.now();
/** @type {Map<string, Set<Conn>>} */
const rooms = new Map();
/** @type {Map<string, Conn>} */
const byId = new Map();
/** @type {Map<string, number>} */
const perIp = new Map();

/** @type {Set<Conn>} players waiting for a random opponent */
const queue = new Set();

/** @typedef {{ id:string, token:string, ws:import("ws").WebSocket, ip:string, name:string, room:string|null, mode:"code"|"lan"|null,
 *   partner:Conn|null, invitedTo:string|null, alive:boolean, tokens:number, last:number,
 *   elo:number, qAt:number, relay:boolean, away:boolean, awayTimer:any, pending:string[], left:boolean }} Conn */

// ── helpers ─────────────────────────────────────────────────
const newId = () => randomBytes(6).toString("hex");

function clientIp(req) {
  const h = req.headers;
  let ip =
    (h["cf-connecting-ip"] && String(h["cf-connecting-ip"])) ||
    (h["x-real-ip"] && String(h["x-real-ip"])) ||
    (h["x-forwarded-for"] && String(h["x-forwarded-for"]).split(",")[0]) ||
    req.socket.remoteAddress ||
    "unknown";
  ip = ip.trim().replace(/^::ffff:/, "");
  return ip;
}

/** IPv4 → as is. IPv6 → the /64 prefix (phones behind one router share it, their suffix changes). */
function networkKey(ip) {
  if (!ip.includes(":")) return ip;
  const full = expandV6(ip);
  return full ? full.split(":").slice(0, 4).join(":") : ip;
}
function expandV6(ip) {
  const clean = ip.split("%")[0];
  const [head, tail] = clean.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  if (clean.includes("::")) {
    const fill = 8 - h.length - t.length;
    if (fill < 0) return null;
    return [...h, ...Array(fill).fill("0"), ...t].map((x) => x.padStart(4, "0")).join(":");
  }
  return h.length === 8 ? h.map((x) => x.padStart(4, "0")).join(":") : null;
}

const cleanName = (s) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .trim()
    .slice(0, 24) || "Player";

function send(c, m) {
  if (c.away) {
    // the player is reconnecting: keep what the opponent sends so nothing is lost
    if (m.k === "relay" && c.pending.length < MAX_BUFFER) c.pending.push(JSON.stringify(m));
    return;
  }
  if (c.ws.readyState === 1) {
    try {
      c.ws.send(JSON.stringify(m));
    } catch {
      /* ignore */
    }
  }
}

function lobbyPeers(room, except) {
  const set = rooms.get(room);
  if (!set) return [];
  return [...set].filter((c) => c !== except && !c.partner).map((c) => ({ id: c.id, name: c.name }));
}
function broadcastPeers(room) {
  const set = rooms.get(room);
  if (!set) return;
  for (const c of set) if (!c.partner) send(c, { k: "peers", peers: lobbyPeers(room, c) });
}

function leaveRoom(c) {
  if (!c.room) return;
  const room = c.room;
  const set = rooms.get(room);
  c.room = null;
  if (!set) return;
  set.delete(c);
  // anybody invited by me / that I invited is released
  for (const o of set) {
    if (c.invitedTo === o.id) send(o, { k: "cancelled", from: { id: c.id, name: c.name } });
    if (o.invitedTo === c.id) {
      o.invitedTo = null;
      send(o, { k: "declined", from: { id: c.id, name: c.name } });
    }
  }
  c.invitedTo = null;
  if (set.size === 0) rooms.delete(room);
  else broadcastPeers(room);
}

/** remove a connection for good (no grace) */
function finalize(c, tellPartner = true) {
  if (c.awayTimer) clearTimeout(c.awayTimer);
  c.awayTimer = null;
  c.away = false;
  if (byId.get(c.id) === c) {
    byId.delete(c.id);
    const n = (perIp.get(c.ip) || 1) - 1;
    if (n <= 0) perIp.delete(c.ip);
    else perIp.set(c.ip, n);
  }
  queue.delete(c);
  const p = c.partner;
  if (p) {
    c.partner = null;
    p.partner = null;
    if (tellPartner) {
      if (p.away) {
        // he is reconnecting: he learns it as soon as he is back
        p.pending.push(JSON.stringify({ k: "peerLeft" }));
        p.left = true;
      } else send(p, { k: "peerLeft" });
    }
  }
  leaveRoom(c);
}

/** the socket of `c` closed */
function drop(c, ws) {
  if (c.ws !== ws || byId.get(c.id) !== c) return; // stale socket (the player already came back on a new one)
  if (c.partner && c.relay && !c.away) {
    // match in progress → hold the seat
    c.away = true;
    send(c.partner, { k: "peerAway" });
    c.awayTimer = setTimeout(() => finalize(c), AWAY_MS);
    return;
  }
  finalize(c);
}

// ── random opponent (matchmaking by ELO) ───────────────────
const clampElo = (n) => (Number.isFinite(+n) ? Math.max(0, Math.min(3500, Math.round(+n))) : 50);

/** how far apart two ratings may be: 100 at first, wider the longer the player waits, anybody after 40 s */
function windowFor(c, now) {
  const w = (now - c.qAt) / 1000;
  return w >= 40 ? Infinity : 100 + w * 30;
}

function pairRanked(a, b) {
  queue.delete(a);
  queue.delete(b);
  const host = Math.random() < 0.5 ? a : b;
  const guest = host === a ? b : a;
  host.partner = guest;
  guest.partner = host;
  host.relay = guest.relay = true;
  send(host, { k: "paired", peer: { id: guest.id, name: guest.name, elo: guest.elo }, host: true, mode: "ranked" });
  send(guest, { k: "paired", peer: { id: host.id, name: host.name, elo: host.elo }, host: false, mode: "ranked" });
}

function matchmake() {
  const now = Date.now();
  const list = [...queue].filter((c) => c.ws.readyState === 1 && !c.partner).sort((x, y) => x.qAt - y.qAt);
  const used = new Set();
  for (const a of list) {
    if (used.has(a)) continue;
    let best = null;
    let bd = Infinity;
    for (const b of list) {
      if (b === a || used.has(b)) continue;
      const d = Math.abs(a.elo - b.elo);
      if (d <= Math.max(windowFor(a, now), windowFor(b, now)) && d < bd) {
        best = b;
        bd = d;
      }
    }
    if (best) {
      used.add(a);
      used.add(best);
      pairRanked(a, best);
    }
  }
}
setInterval(matchmake, 1000).unref?.();

// ── message handling ────────────────────────────────────────
function onMessage(holder, raw) {
  const c = holder.c;
  // flood control: 30 msgs burst, 20 msgs/second refill
  const now = Date.now();
  c.tokens = Math.min(30, c.tokens + ((now - c.last) / 1000) * 20);
  c.last = now;
  if (c.tokens < 1) return;
  c.tokens -= 1;

  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  if (!m || typeof m.k !== "string") return;

  // a player whose socket dropped during a match comes back on a fresh socket
  if (m.k === "resume") {
    const old = typeof m.id === "string" ? byId.get(m.id) : null;
    if (!old || old === c || !old.away || old.token !== m.token || (!old.partner && !old.left)) return send(c, { k: "resumeFail" });
    // the fresh connection is only a carrier: move its socket to the old seat
    const ws = c.ws;
    byId.delete(c.id);
    const n = (perIp.get(c.ip) || 1) - 1;
    if (n <= 0) perIp.delete(c.ip);
    else perIp.set(c.ip, n);
    clearTimeout(old.awayTimer);
    old.awayTimer = null;
    old.away = false;
    old.ws = ws;
    old.alive = true;
    old.tokens = 30;
    old.last = Date.now();
    holder.c = old;
    send(old, { k: "resumed" });
    for (const p of old.pending) if (ws.readyState === 1) ws.send(p);
    old.pending = [];
    if (old.partner) send(old.partner, { k: "peerBack" });
    else if (old.left) finalize(old, false);
    return;
  }

  // in a match: relay + control only
  if (c.partner) {
    switch (m.k) {
      case "relay":
        if (typeof m.d === "string" && m.d.length <= MAX_PAYLOAD) send(c.partner, { k: "relay", d: m.d });
        return;
      case "signal":
        send(c.partner, { k: "signal", data: m.data });
        return;
      case "leave":
        // the player left the match on purpose → no waiting time for the opponent
        finalize(c);
        return;
      case "unpair": {
        // the match moved to a direct link (LAN) – release both silently
        const p = c.partner;
        p.partner = null;
        c.partner = null;
        return;
      }
      default:
        return;
    }
  }

  switch (m.k) {
    case "queue": {
      leaveRoom(c);
      c.name = cleanName(m.name);
      c.elo = clampElo(m.elo);
      c.qAt = Date.now();
      c.mode = null;
      queue.add(c);
      send(c, { k: "queued" });
      matchmake();
      return;
    }
    case "unqueue":
      queue.delete(c);
      return;
    case "join": {
      queue.delete(c);
      leaveRoom(c);
      c.name = cleanName(m.name);
      let key;
      if (m.mode === "lan") {
        key = `lan:${networkKey(c.ip)}`;
        c.mode = "lan";
      } else if (m.mode === "code" && /^\d{6}$/.test(String(m.code))) {
        key = `code:${m.code}`;
        c.mode = "code";
      } else return send(c, { k: "error", why: "bad-join" });
      const set = rooms.get(key) ?? new Set();
      if (set.size >= MAX_PER_ROOM) return send(c, { k: "error", why: "room-full" });
      set.add(c);
      rooms.set(key, set);
      c.room = key;
      send(c, { k: "joined", mode: c.mode });
      broadcastPeers(key);
      return;
    }
    case "refresh":
      if (c.room) send(c, { k: "peers", peers: lobbyPeers(c.room, c) });
      return;
    case "invite": {
      const t = peerInRoom(c, m.to);
      if (!t || t.partner) return send(c, { k: "declined", from: { id: String(m.to), name: "?" } });
      if (c.invitedTo && c.invitedTo !== t.id) {
        const old = byId.get(c.invitedTo);
        if (old) send(old, { k: "cancelled", from: { id: c.id, name: c.name } });
      }
      c.invitedTo = t.id;
      send(t, { k: "invite", from: { id: c.id, name: c.name } });
      return;
    }
    case "cancel": {
      const t = peerInRoom(c, m.to);
      c.invitedTo = null;
      if (t) send(t, { k: "cancelled", from: { id: c.id, name: c.name } });
      return;
    }
    case "decline": {
      const t = peerInRoom(c, m.to);
      if (t && t.invitedTo === c.id) {
        t.invitedTo = null;
        send(t, { k: "declined", from: { id: c.id, name: c.name } });
      }
      return;
    }
    case "accept": {
      const t = peerInRoom(c, m.to);
      if (!t || t.partner || t.invitedTo !== c.id) return send(c, { k: "cancelled", from: { id: String(m.to), name: "?" } });
      // pair: the inviter is the host of the match
      t.invitedTo = null;
      t.partner = c;
      c.partner = t;
      const mode = c.mode;
      t.relay = c.relay = mode !== "lan";
      send(t, { k: "paired", peer: { id: c.id, name: c.name }, host: true, mode });
      send(c, { k: "paired", peer: { id: t.id, name: t.name }, host: false, mode });
      if (c.room) broadcastPeers(c.room);
      return;
    }
    default:
      return;
  }
}

function peerInRoom(c, id) {
  if (!c.room || typeof id !== "string") return null;
  const t = byId.get(id);
  return t && t.room === c.room && t !== c ? t : null;
}

// ── http + websocket ────────────────────────────────────────
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ ok: true, app: "unbeaten", players: byId.size, searching: queue.size, uptime: Math.round((Date.now() - started) / 1000) }));
  } else {
    res.writeHead(404).end();
  }
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_PAYLOAD });

wss.on("connection", (ws, req) => {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.length && origin && !ALLOWED_ORIGINS.includes(origin)) return ws.close(1008, "origin");
  const ip = clientIp(req);
  if ((perIp.get(ip) || 0) >= MAX_PER_IP) return ws.close(1013, "busy");
  perIp.set(ip, (perIp.get(ip) || 0) + 1);

  /** @type {Conn} */
  const c = {
    id: newId(),
    token: randomBytes(12).toString("hex"),
    ws,
    ip,
    name: "Player",
    room: null,
    mode: null,
    partner: null,
    invitedTo: null,
    alive: true,
    tokens: 30,
    last: Date.now(),
    elo: 50,
    qAt: 0,
    relay: false,
    away: false,
    awayTimer: null,
    pending: [],
    left: false,
    missed: 0,
  };
  byId.set(c.id, c);
  // after a "resume" this socket belongs to the old seat: holder.c points to it
  const holder = { c };
  send(c, { k: "welcome", id: c.id, token: c.token });

  ws.on("pong", () => (holder.c.alive = true));
  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    onMessage(holder, data.toString("utf8"));
  });
  const gone = () => {
    if (holder.c === c && byId.get(c.id) === c) drop(c, ws);
    else if (holder.c !== c) drop(holder.c, ws);
  };
  ws.on("close", gone);
  ws.on("error", gone);
});

// keep proxies from closing idle sockets + remove dead peers
setInterval(() => {
  for (const c of byId.values()) {
    if (c.away) continue;
    if (!c.alive) {
      if (++c.missed >= 2) {
        c.ws.terminate();
        continue;
      }
    } else c.missed = 0;
    c.alive = false;
    try {
      c.ws.ping();
    } catch {
      /* ignore */
    }
  }
}, HEARTBEAT_MS).unref?.();

server.listen(PORT, HOST, () => console.log(`UNBEATEN server listening on ${HOST}:${PORT}`));

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));
