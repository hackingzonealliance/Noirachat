"use strict";

const crypto = require("crypto");
const http = require("http");
const path = require("path");
const express = require("express");
const dotenv = require("dotenv");
const { Server } = require("socket.io");

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  serveClient: true,
  transports: ["websocket", "polling"],
  maxHttpBufferSize: 1e6,
});

const PORT = process.env.PORT === "0" ? 0 : Number(process.env.PORT) || 8080;
const MODES = new Set(["text", "video"]);
const queues = new Map([
  ["text", []],
  ["video", []],
]);
const sessions = new Map();
const socketSessions = new Map();

app.disable("x-powered-by");
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: false, limit: "32kb" }));
app.use(express.json({ limit: "32kb" }));
app.use("/css", express.static(path.join(__dirname, "Assets", "css"), { maxAge: "1h" }));
app.use("/img", express.static(path.join(__dirname, "Assets", "img"), { maxAge: "1d" }));
app.use("/js", express.static(path.join(__dirname, "Assets", "js"), { maxAge: "1h" }));

/* ───────── ICE config ───────── */
app.get("/api/config", (_req, res) => {
  // Free public STUN servers — no signup, no auth, no card
  const iceServers = [
    {
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun3.l.google.com:19302",
        "stun:stun4.l.google.com:19302",
      ],
    },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];

  // TURN fallback — only added if env vars are set
  // Works with any provider: ExpressTURN, Metered, Cloudflare, Coturn, etc.
  const turnUrls = String(process.env.TURN_URLS || process.env.TURN_URL || "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);

  if (turnUrls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    iceServers.push({
      urls: turnUrls,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }

  res.set("Cache-Control", "no-store").json({ iceServers });
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    online: io.engine.clientsCount,
    waiting: queues.get("text").length + queues.get("video").length,
    conversations: sessions.size,
  });
});

app.use("/", require("./Server/routes/router"));

function cleanText(value, maxLength) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

function cleanInterests(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => cleanText(item, 28).toLowerCase()).filter(Boolean))].slice(0, 5);
}

function removeFromQueues(socketId) {
  for (const [mode, queue] of queues) {
    queues.set(mode, queue.filter((entry) => entry.socketId !== socketId));
  }
}

function commonInterests(first, second) {
  const secondSet = new Set(second);
  return first.filter((interest) => secondSet.has(interest));
}

function liveQueue(mode) {
  const queue = queues.get(mode).filter((entry) => io.sockets.sockets.has(entry.socketId));
  queues.set(mode, queue);
  return queue;
}

function findPartnerIndex(queue, seeker) {
  let bestIndex = -1;
  let bestScore = -1;

  queue.forEach((candidate, index) => {
    if (candidate.socketId === seeker.socketId) return;

    const sharedCount = commonInterests(seeker.interests, candidate.interests).length;
    const recentlyPaired =
      seeker.previousPartner === candidate.socketId ||
      candidate.previousPartner === seeker.socketId;
    const score = sharedCount * 10 - (recentlyPaired ? 100 : 0) - index * 0.001;

    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  });

  if (bestIndex === -1) return -1;

  const selected = queue[bestIndex];
  const isRepeat =
    seeker.previousPartner === selected.socketId ||
    selected.previousPartner === seeker.socketId;

  if (isRepeat) {
    const freshIndex = queue.findIndex(
      (candidate) =>
        candidate.socketId !== seeker.previousPartner &&
        candidate.previousPartner !== seeker.socketId
    );
    if (freshIndex !== -1) return freshIndex;
  }

  return bestIndex;
}

function emitPresence() {
  io.emit("presence", {
    online: io.engine.clientsCount,
    waiting: queues.get("text").length + queues.get("video").length,
    conversations: sessions.size,
  });
}

function matchUsers(mode) {
  const queue = liveQueue(mode);

  while (queue.length >= 2) {
    const seeker = queue.shift();
    const partnerIndex = findPartnerIndex(queue, seeker);

    if (partnerIndex < 0) {
      queue.unshift(seeker);
      break;
    }

    const partner = queue.splice(partnerIndex, 1)[0];
    const seekerSocket = io.sockets.sockets.get(seeker.socketId);
    const partnerSocket = io.sockets.sockets.get(partner.socketId);

    if (!seekerSocket || !partnerSocket) continue;

    const sessionId = crypto.randomUUID();
    const shared = commonInterests(seeker.interests, partner.interests);
    const session = {
      id: sessionId,
      mode,
      peers: [seeker.socketId, partner.socketId],
      connected: new Set(),
      createdAt: Date.now(),
    };

    sessions.set(sessionId, session);
    socketSessions.set(seeker.socketId, sessionId);
    socketSessions.set(partner.socketId, sessionId);
    seekerSocket.join(sessionId);
    partnerSocket.join(sessionId);

    seekerSocket.emit("match-found", {
      sessionId,
      role: "initiator",
      sharedInterests: shared,
    });
    partnerSocket.emit("match-found", {
      sessionId,
      role: "responder",
      sharedInterests: shared,
    });
  }

  queues.set(mode, queue);
  emitPresence();
}

function enqueue(socket, payload = {}) {
  if (!socket.connected) return;

  removeFromQueues(socket.id);

  const requestedMode = cleanText(payload.mode || socket.data.mode, 8);
  const mode = MODES.has(requestedMode) ? requestedMode : "text";
  const interests = cleanInterests(payload.interests || socket.data.interests);

  socket.data.mode = mode;
  socket.data.interests = interests;
  socket.data.searching = true;

  queues.get(mode).push({
    socketId: socket.id,
    interests,
    previousPartner: socket.data.previousPartner || null,
    joinedAt: Date.now(),
  });

  socket.emit("queue-state", { status: "searching", mode });
  matchUsers(mode);
}

function getPeerSocket(socket, requestedSessionId) {
  const sessionId = socketSessions.get(socket.id);
  if (!sessionId || sessionId !== requestedSessionId) return null;

  const session = sessions.get(sessionId);
  if (!session || !session.peers.includes(socket.id)) return null;

  const peerId = session.peers.find((id) => id !== socket.id);
  return peerId ? io.sockets.sockets.get(peerId) || null : null;
}

function closeSession(socket, reason = "left", notifySelf = false) {
  const sessionId = socketSessions.get(socket.id);
  if (!sessionId) return;

  const session = sessions.get(sessionId);
  if (!session) {
    socketSessions.delete(socket.id);
    return;
  }

  const peerId = session.peers.find((id) => id !== socket.id);
  const peer = peerId ? io.sockets.sockets.get(peerId) : null;

  socketSessions.delete(socket.id);
  if (peerId) socketSessions.delete(peerId);
  sessions.delete(sessionId);

  socket.data.previousPartner = peerId || null;
  socket.data.searching = false;

  if (peer) {
    peer.data.previousPartner = socket.id;
    peer.data.searching = false;
    peer.leave(sessionId);
    peer.emit("partner-left", { reason });
  }

  socket.leave(sessionId);
  if (notifySelf) socket.emit("session-closed", { reason });
  emitPresence();
}

io.on("connection", (socket) => {
  socket.data.connectedAt = Date.now();
  socket.data.lastMessageAt = 0;
  socket.emit("identity", { id: socket.id });
  emitPresence();

  socket.on("find-match", (payload = {}) => {
    if (socketSessions.has(socket.id)) closeSession(socket, "new search");
    enqueue(socket, payload);
  });

  socket.on("cancel-search", () => {
    removeFromQueues(socket.id);
    socket.data.searching = false;
    socket.emit("queue-state", { status: "idle" });
    emitPresence();
  });

  socket.on("skip", () => {
    closeSession(socket, "Stranger skipped the conversation");
    enqueue(socket, {
      mode: socket.data.mode,
      interests: socket.data.interests,
    });
  });

  socket.on("leave-session", () => {
    closeSession(socket, "Stranger ended the conversation", true);
  });

  socket.on("signal", (data = {}) => {
    const type = cleanText(data.type, 16);
    if (!["offer", "answer", "candidate"].includes(type)) return;

    const peer = getPeerSocket(socket, data.sessionId);
    if (!peer) return;

    peer.emit("signal", {
      sessionId: data.sessionId,
      type,
      payload: data.payload,
    });
  });

  socket.on("rtc-connected", (data = {}) => {
    const sessionId = socketSessions.get(socket.id);
    const session = sessions.get(sessionId);
    if (!session || data.sessionId !== sessionId) return;

    session.connected.add(socket.id);
    if (session.connected.size === 2) {
      io.to(sessionId).emit("session-ready");
    }
  });

  socket.on("chat-message", (data = {}) => {
    const message = cleanText(data.message, 2000);
    if (!message) return;

    const now = Date.now();
    if (now - socket.data.lastMessageAt < 180) return;
    socket.data.lastMessageAt = now;

    const peer = getPeerSocket(socket, data.sessionId);
    if (!peer) return;
    peer.emit("chat-message", { message, sentAt: now });
  });

  socket.on("typing", (data = {}) => {
    const peer = getPeerSocket(socket, data.sessionId);
    if (peer) peer.emit("typing", { active: Boolean(data.active) });
  });

  socket.on("media-state", (data = {}) => {
    const peer = getPeerSocket(socket, data.sessionId);
    if (!peer) return;
    peer.emit("media-state", {
      audio: Boolean(data.audio),
      video: Boolean(data.video),
    });
  });

  socket.on("disconnect", () => {
    removeFromQueues(socket.id);
    closeSession(socket, "Stranger disconnected");
    emitPresence();
  });
});

server.listen(PORT, () => {
  const hasTurn = !!(process.env.TURN_URLS || process.env.TURN_URL);
  console.log(`Omegle 2.0 is ready at http://localhost:${server.address().port}`);
  console.log(`ICE: Google/Cloudflare STUN (free) ${hasTurn ? "+ TURN (configured)" : "| TURN not configured (STUN-only mode — works for ~85% of connections)"}`);
});

module.exports = { app, server, io };
