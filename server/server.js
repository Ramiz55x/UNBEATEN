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

const started = Date.now();
/** @type {Map<string, Set<Conn>>} */
const rooms = new Map();
/** @type {Map<string, Conn>} */
const byId = new Map();
/** @type {Map<string, number>} */
const perIp = new Map();

/** @typedef {{ id:string, ws:import("ws").WebSocket, ip:string, name:string, room:string|null, mode:"code"|"lan"|null,
 *   partner:Conn|null, invitedTo:string|null, alive:boolean, tokens:number, last:number }} Conn */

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

function drop(c) {
  if (byId.get(c.id) !== c) return;
  byId.delete(c.id);
  const n = (perIp.get(c.ip) || 1) - 1;
  if (n <= 0) perIp.delete(c.ip);
  else perIp.set(c.ip, n);
  if (c.partner) {
    send(c.partner, { k: "peerLeft" });
    c.partner.partner = null;
    c.partner = null;
  }
  leaveRoom(c);
}

// ── message handling ────────────────────────────────────────
function onMessage(c, raw) {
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

  // in a match: relay + control only
  if (c.partner) {
    switch (m.k) {
      case "relay":
        if (typeof m.d === "string" && m.d.length <= MAX_PAYLOAD) send(c.partner, { k: "relay", d: m.d });
        return;
      case "signal":
        send(c.partner, { k: "signal", data: m.data });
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
    case "join": {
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
    res.end(JSON.stringify({ ok: true, app: "unbeaten", players: byId.size, uptime: Math.round((Date.now() - started) / 1000) }));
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
  const c = { id: newId(), ws, ip, name: "Player", room: null, mode: null, partner: null, invitedTo: null, alive: true, tokens: 30, last: Date.now() };
  byId.set(c.id, c);
  send(c, { k: "welcome", id: c.id });

  ws.on("pong", () => (c.alive = true));
  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    onMessage(c, data.toString("utf8"));
  });
  ws.on("close", () => drop(c));
  ws.on("error", () => drop(c));
});

// keep proxies from closing idle sockets + remove dead peers
setInterval(() => {
  for (const c of byId.values()) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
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
