// NoirChat — lightweight random chat server. Zero dependencies (Node 18+).
// Real-time via Server-Sent Events + POST. WebRTC signaling relayed here.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 4173;
const PUBLIC = path.join(__dirname, 'public');
const ADMIN_KEY = process.env.ADMIN_KEY || '';

const clients = new Map();      // clientId -> { res, name, room }
const queue = [];               // waiting for match { clientId, prefs, since }
const pairs = new Map();        // clientId -> peerId
const groupRooms = new Map();   // roomId -> Set<clientId>
const reports = [];             // { id, at, reporter, reported, reason }
const banned = new Set();       // clientIds banned by admin
const orders = new Map();       // orderId -> { plan, status, at }

const ROOMS = [
  { id: 'lounge', name: 'Midnight Lounge', topic: 'General conversation', icon: 'moon', color: 'c-blue' },
  { id: 'anime', name: 'Anime Corner', topic: 'Anime & manhwa', icon: 'spark', color: 'c-pink' },
  { id: 'gaming', name: 'Gaming Room', topic: 'Games & esports', icon: 'gamepad', color: 'c-purple' },
  { id: 'music', name: 'Music Room', topic: 'Songs & karaoke', icon: 'music', color: 'c-orange' },
  { id: 'shayari', name: 'Poetry Circle', topic: 'Shayari & poetry', icon: 'book', color: 'c-green' },
  { id: 'movies', name: 'Movie Club', topic: 'Films & series', icon: 'film', color: 'c-yellow' },
];
ROOMS.forEach(r => groupRooms.set(r.id, new Set()));

function send(clientId, type, data) {
  const c = clients.get(clientId);
  if (c && c.res) c.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}
function broadcastOnline() {
  const n = clients.size;
  for (const id of clients.keys()) send(id, 'online', { count: n });
}
function roomMembers(set){ return [...set].map(m => (clients.get(m)||{}).name || 'Stranger'); }
function leaveRooms(id, notify=true){
  const name = (clients.get(id)||{}).name || 'Stranger';
  for (const [rid, s] of groupRooms) if (s.delete(id)) {
    for (const m of s) {
      send(m, 'room-presence', { room: rid, online: s.size, members: roomMembers(s) });
      if (notify) send(m, 'room-system', { room: rid, text: name + ' left the group', online: s.size, members: roomMembers(s) });
    }
  }
  const c = clients.get(id); if (c) c.room = null;
}
function roomCounts() {
  return ROOMS.map(r => ({ ...r, online: groupRooms.get(r.id).size }));
}

function scoreMatch(a, b) {
  let s = 0;
  if (a.prefs.language && a.prefs.language === b.prefs.language) s += 3;
  if (a.prefs.mood && a.prefs.mood === b.prefs.mood) s += 2;
  const shared = (a.prefs.interests || []).filter(i => (b.prefs.interests || []).includes(i));
  s += shared.length * 2;
  if (a.prefs.mode === b.prefs.mode) s += 1;
  return s;
}
function tryMatch(entry) {
  let best = null, bestScore = -1;
  for (const q of queue) {
    if (q.clientId === entry.clientId) continue;
    if (banned.has(q.clientId)) continue;
    const waited = Date.now() - q.since;
    const s = scoreMatch(entry, q) + Math.min(waited / 10000, 2);
    if (s > bestScore) { bestScore = s; best = q; }
  }
  // Match instantly if a decent match exists, or after 4s accept anyone.
  const waitedSelf = Date.now() - entry.since;
  if (best && (bestScore >= 3 || waitedSelf > 4000 || Date.now() - best.since > 4000)) {
    removeFromQueue(entry.clientId); removeFromQueue(best.clientId);
    pairs.set(entry.clientId, best.clientId);
    pairs.set(best.clientId, entry.clientId);
    const shared = (entry.prefs.interests || []).filter(i => (best.prefs.interests || []).includes(i));
    send(entry.clientId, 'matched', { peer: peerInfo(best), shared, initiator: true });
    send(best.clientId, 'matched', { peer: peerInfo(entry), shared, initiator: false });
    return true;
  }
  return false;
}
function peerInfo(entry) {
  const c = clients.get(entry.clientId) || {};
  return { id: entry.clientId, name: c.name || 'Stranger', gender: c.gender || entry.prefs.gender || '', language: entry.prefs.language, mood: entry.prefs.mood, interests: entry.prefs.interests || [] };
}
function removeFromQueue(id) {
  const i = queue.findIndex(q => q.clientId === id);
  if (i >= 0) queue.splice(i, 1);
}
function leavePair(id, notify = true) {
  const peer = pairs.get(id);
  if (peer) {
    pairs.delete(id); pairs.delete(peer);
    if (notify) send(peer, 'peer-left', {});
  }
}
// Re-try matching for people who have waited a while.
setInterval(() => { [...queue].forEach(q => { if (queue.includes(q)) tryMatch(q); }); }, 1500);
// Heartbeat so proxies don't kill SSE.
setInterval(() => { for (const c of clients.values()) if (c.res) c.res.write(': ping\n\n'); }, 25000);

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise(resolve => {
    let d = ''; req.on('data', c => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}

// ---- CCPayment -------------------------------------------------------------
// Docs: base https://ccpayment.com/ccpayment/v2/ , headers Appid/Timestamp/Sign
// Sign = HMAC-SHA256(appSecret, appId + timestamp + body). Hosted checkout via
// createInvoiceUrl so the customer picks coin+network on CCPayment's page.
const PLANS = {
  weekly: { name: 'Premium Weekly', usd: '4.99', days: 7 },
  monthly: { name: 'Premium Monthly', usd: '9.99', days: 30 },
  yearly: { name: 'Premium Yearly', usd: '49.99', days: 365 },
};
async function ccpaymentCheckout(planKey, clientId) {
  const appId = process.env.CCPAYMENT_APP_ID;
  const appSecret = process.env.CCPAYMENT_APP_SECRET;
  if (!appId || !appSecret) return null;
  const plan = PLANS[planKey];
  const orderId = 'NC-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
  const body = JSON.stringify({
    orderId,
    price: plan.usd,
    priceCoinId: 1280, // USDT
    product: plan.name,
    returnUrl: process.env.SITE_URL ? process.env.SITE_URL + '/#/premium' : undefined,
  });
  const ts = String(Date.now());
  const sign = crypto.createHmac('sha256', appSecret).update(appId + ts + body).digest('hex');
  const r = await fetch('https://ccpayment.com/ccpayment/v2/createInvoiceUrl', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Appid: appId, Timestamp: ts, Sign: sign },
    body,
  });
  const data = await r.json().catch(() => ({}));
  const url = data && data.data && (data.data.invoiceUrl || data.data.checkoutUrl || data.data.url);
  if (!url) throw new Error('CCPayment ne checkout URL nahi diya: ' + JSON.stringify(data).slice(0, 200));
  orders.set(orderId, { plan: planKey, clientId, status: 'pending', at: Date.now() });
  return { orderId, url };
}

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;

  if (p === '/api/events') {
    const id = u.searchParams.get('id');
    if (!id) return json(res, 400, { error: 'id chahiye' });
    if (banned.has(id)) return json(res, 403, { error: 'banned' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    const prev = clients.get(id) || {};
    clients.set(id, { ...prev, res });
    send(id, 'hello', { rooms: roomCounts() });
    broadcastOnline();
    req.on('close', () => {
      const c = clients.get(id);
      if (c && c.res === res) { c.res = null; }
      setTimeout(() => { // grace period for reconnects
        const cc = clients.get(id);
        if (cc && !cc.res) {
          clients.delete(id); removeFromQueue(id); leavePair(id);
          leaveRooms(id);
          broadcastOnline();
        }
      }, 8000);
    });
    return;
  }

  if (p.startsWith('/api/')) {
    const body = req.method === 'POST' ? await readBody(req) : {};
    const id = body.id || u.searchParams.get('id');
    if (id && banned.has(id) && !p.startsWith('/api/admin')) return json(res, 403, { error: 'banned' });

    if (p === '/api/presence') {
      const c = clients.get(id) || {}; c.name = String(body.name || 'Stranger').slice(0, 24); c.gender = ['male','female','other'].includes(body.gender) ? body.gender : (c.gender || '');
      clients.set(id, c); return json(res, 200, { ok: true, online: clients.size });
    }
    if (p === '/api/queue/join') {
      if (!clients.has(id)) return json(res, 400, { error: 'pehle connect karo' });
      leavePair(id); removeFromQueue(id);
      const entry = { clientId: id, prefs: body.prefs || {}, since: Date.now() };
      queue.push(entry);
      const matched = tryMatch(entry);
      return json(res, 200, { ok: true, matched, waiting: queue.length });
    }
    if (p === '/api/queue/leave') { removeFromQueue(id); leavePair(id); return json(res, 200, { ok: true }); }
    if (p === '/api/chat/send') {
      const peer = pairs.get(id);
      if (!peer) return json(res, 400, { error: 'koi peer nahi' });
      const text = String(body.text || '').slice(0, 2000);
      if (text) send(peer, 'message', { text, kind: body.kind || 'text', at: Date.now() });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/chat/typing') {
      const peer = pairs.get(id); if (peer) send(peer, 'typing', { on: !!body.on });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/signal') { // WebRTC + consent + watch-sync relay
      const peer = pairs.get(id);
      if (!peer) return json(res, 400, { error: 'koi peer nahi' });
      send(peer, 'signal', body.data || {});
      return json(res, 200, { ok: true });
    }
    if (p === '/api/room/join') {
      const set = groupRooms.get(body.room);
      if (!set) return json(res, 404, { error: 'room nahi mila' });
      const already = set.has(id);
      leaveRooms(id, false);
      set.add(id);
      const c = clients.get(id) || {}; c.room = body.room; clients.set(id, c);
      for (const m of set) {
        send(m, 'room-presence', { room: body.room, online: set.size, members: roomMembers(set) });
        if (m !== id && !already) send(m, 'room-system', { room: body.room, text: (c.name || 'Stranger') + ' joined the group', online: set.size, members: roomMembers(set) });
      }
      return json(res, 200, { ok: true, online: set.size, members: roomMembers(set) });
    }
    if (p === '/api/room/leave') {
      leaveRooms(id);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/room/send') {
      const set = groupRooms.get(body.room);
      if (!set || !set.has(id)) return json(res, 400, { error: 'room join karo pehle' });
      const c = clients.get(id) || {};
      const text = String(body.text || '').slice(0, 1000);
      if (text) for (const m of set) if (m !== id) send(m, 'room-message', { room: body.room, from: c.name || 'Stranger', text, at: Date.now() });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/rooms') return json(res, 200, { rooms: roomCounts() });
    if (p === '/api/report') {
      const peer = pairs.get(id) || body.reported || 'unknown';
      reports.unshift({ id: crypto.randomBytes(4).toString('hex'), at: Date.now(), reporter: id, reported: peer, reason: String(body.reason || 'Report').slice(0, 120) });
      if (body.block) leavePair(id);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/checkout') {
      if (!PLANS[body.plan]) return json(res, 400, { error: 'plan galat hai' });
      try {
        const out = await ccpaymentCheckout(body.plan, id);
        if (!out) return json(res, 503, { error: 'payment_setup_pending', message: 'CCPayment keys abhi set nahi hain. Server par CCPAYMENT_APP_ID aur CCPAYMENT_APP_SECRET daalo.' });
        return json(res, 200, out);
      } catch (e) { return json(res, 502, { error: String(e.message || e) }); }
    }
    if (p === '/api/ccpayment/webhook') {
      // Verify signature when secret is configured; never trust blindly.
      const secret = process.env.CCPAYMENT_WEBHOOK_SECRET || process.env.CCPAYMENT_APP_SECRET;
      const ts = req.headers['timestamp'] || '';
      const sign = req.headers['sign'] || '';
      if (secret && sign) {
        const expect = crypto.createHmac('sha256', secret).update(String(ts) + JSON.stringify(body)).digest('hex');
        if (expect !== sign) return json(res, 401, { error: 'bad signature' });
      }
      const orderId = body.orderId || (body.data && body.data.orderId);
      const status = String(body.status || (body.data && body.data.status) || '').toLowerCase();
      if (orderId && orders.has(orderId) && ['success', 'paid', 'completed'].includes(status)) {
        const o = orders.get(orderId); o.status = 'paid';
        send(o.clientId, 'premium-active', { plan: o.plan });
      }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/admin/reports' || p === '/api/admin/ban') {
      if (!ADMIN_KEY) return json(res, 503, { error: 'ADMIN_KEY set nahi hai server par' });
      if ((req.headers['x-admin-key'] || body.key) !== ADMIN_KEY) return json(res, 401, { error: 'galat admin key' });
      if (p === '/api/admin/reports') return json(res, 200, { reports: reports.slice(0, 100), banned: [...banned], online: clients.size, waiting: queue.length });
      if (body.clientId) { banned.add(body.clientId); leavePair(body.clientId); removeFromQueue(body.clientId); send(body.clientId, 'banned', {}); }
      return json(res, 200, { ok: true, banned: [...banned] });
    }
    return json(res, 404, { error: 'not found' });
  }

  // Static files (embedded single-file mode bhi chalta hai — Render secret file)
  let file = p === '/' ? '/index.html' : p;
  if (global.__EMBEDDED) {
    const key = file.replace(/^\//, '');
    const content = global.__EMBEDDED[key] || global.__EMBEDDED['index.html'];
    res.writeHead(200, { 'Content-Type': MIME[path.extname(key)] || 'text/html', 'Cache-Control': 'no-cache' });
    return res.end(content);
  }
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(fs.readFileSync(path.join(PUBLIC, 'index.html')));
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(full));
});

server.listen(PORT, () => console.log(`NoirChat chal raha hai: http://localhost:${PORT}`));
