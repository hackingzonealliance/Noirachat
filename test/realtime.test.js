"use strict";

const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { io: createClient } = require("socket.io-client");

process.env.PORT = "0";
process.env.NODE_ENV = "test";

const { server } = require("../app");
let baseUrl;
const clients = [];

function once(socket, event, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeout);

    function onEvent(data) {
      clearTimeout(timer);
      resolve(data);
    }

    socket.once(event, onEvent);
  });
}

async function connectClient() {
  const client = createClient(baseUrl, {
    forceNew: true,
    transports: ["websocket"],
    reconnection: false,
  });
  clients.push(client);
  await once(client, "connect");
  return client;
}

before(async () => {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  clients.forEach((client) => client.disconnect());
  await new Promise((resolve) => server.close(resolve));
});

test("matches compatible users and relays chat and WebRTC signals", async () => {
  const first = await connectClient();
  const second = await connectClient();

  const firstMatch = once(first, "match-found");
  const secondMatch = once(second, "match-found");

  first.emit("find-match", { mode: "video", interests: ["music", "travel"] });
  second.emit("find-match", { mode: "video", interests: ["music", "design"] });

  const [matchA, matchB] = await Promise.all([firstMatch, secondMatch]);
  assert.equal(matchA.sessionId, matchB.sessionId);
  assert.deepEqual(matchA.sharedInterests, ["music"]);
  assert.notEqual(matchA.role, matchB.role);

  const relayedSignal = once(second, "signal");
  first.emit("signal", {
    sessionId: matchA.sessionId,
    type: "offer",
    payload: { type: "offer", sdp: "test-sdp" },
  });
  const signal = await relayedSignal;
  assert.equal(signal.type, "offer");
  assert.equal(signal.payload.sdp, "test-sdp");

  const receivedMessage = once(second, "chat-message");
  first.emit("chat-message", {
    sessionId: matchA.sessionId,
    message: "hello stranger",
  });
  assert.equal((await receivedMessage).message, "hello stranger");

  const partnerLeft = once(second, "partner-left");
  const searching = once(first, "queue-state");
  first.emit("skip");
  assert.match((await partnerLeft).reason, /skipped/i);
  assert.equal((await searching).status, "searching");
  first.disconnect();
  second.disconnect();
});

test("keeps text and video matchmaking queues separate", async () => {
  const textUser = await connectClient();
  const videoUser = await connectClient();
  let mismatched = false;

  textUser.once("match-found", () => { mismatched = true; });
  videoUser.once("match-found", () => { mismatched = true; });
  textUser.emit("find-match", { mode: "text" });
  videoUser.emit("find-match", { mode: "video" });

  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(mismatched, false);

  const secondTextUser = await connectClient();
  const textMatch = once(textUser, "match-found");
  secondTextUser.emit("find-match", { mode: "text" });
  assert.equal((await textMatch).role, "initiator");
});
