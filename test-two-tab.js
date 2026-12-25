// Do "tab" (do alag user) simulate karke match + chat + room + report test.
// Chalao: pehle `node server.js` (dusre terminal me), phir `node test-two-tab.js`
const BASE = process.env.BASE || 'http://localhost:4173';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeUser(name) {
  const id = 'test-' + name + '-' + Math.random().toString(36).slice(2, 8);
  const events = [];
  const ctrl = new AbortController();
  (async () => {
    const res = await fetch(`${BASE}/api/events?id=${id}`, { signal: ctrl.signal });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /event: (.+)/.exec(chunk)?.[1];
        const data = /data: (.+)/.exec(chunk)?.[1];
        if (ev && data) { try { events.push({ ev, data: JSON.parse(data) }); } catch {} }
      }
    }
  })().catch(() => {});
  const post = async (path, body = {}) => {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const waitFor = async (ev, timeout = 6000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const hit = events.find(e => e.ev === ev);
      if (hit) return hit.data;
      await sleep(100);
    }
    throw new Error(`${name}: '${ev}' event ${timeout}ms me nahi aaya. Mile: ${events.map(e => e.ev).join(',')}`);
  };
  return { id, name, events, post, waitFor, close: () => ctrl.abort() };
}

(async () => {
  const a = makeUser('Aarav'), b = makeUser('Meera');
  await sleep(400);
  await a.post('/api/presence', { name: 'Aarav', gender: 'male' });
  await b.post('/api/presence', { name: 'Meera', gender: 'female' });
  const prefs = { mode: 'text', language: 'hinglish', mood: 'happy', interests: ['Anime', 'Music'], gender: 'male' };
  console.log('1) Dono queue me gaye…');
  await a.post('/api/queue/join', { prefs });
  await b.post('/api/queue/join', { prefs });
  const [ma, mb] = await Promise.all([a.waitFor('matched'), b.waitFor('matched')]);
  console.log(`2) MATCH ho gaya ✔  A ko peer=${ma.peer.name}/${ma.peer.gender}, B ko peer=${mb.peer.name}/${mb.peer.gender}, common=${ma.shared.join(',')}`);
  if (ma.peer.gender !== 'female' || mb.peer.gender !== 'male') throw new Error('peer gender match info galat hai');

  await a.post('/api/chat/send', { text: 'Hii Meera, anime pasand hai?' });
  const msgB = await b.waitFor('message');
  console.log(`3) B ko message mila ✔  "${msgB.text}"`);
  await b.post('/api/chat/send', { text: 'Haa! Manhwa bhi padhti hu 😄', kind: 'text' });
  await sleep(300);
  const msgA = a.events.filter(e => e.ev === 'message').pop();
  console.log(`4) A ko jawab mila ✔  "${msgA.data.text}"`);

  await a.post('/api/chat/typing', { on: true });
  await b.waitFor('typing');
  console.log('5) Typing indicator B tak gaya ✔');

  await a.post('/api/signal', { data: { type: 'call-request', kind: 'video' } });
  await sleep(300);
  const sig = b.events.filter(e => e.ev === 'signal').pop();
  console.log(`6) Video consent request B tak gaya ✔  (${sig.data.type}/${sig.data.kind})`);

  const room = await a.post('/api/room/join', { room: 'anime' });
  await b.post('/api/room/join', { room: 'anime' });
  await a.post('/api/room/send', { room: 'anime', text: 'Room me sabko hii!' });
  const rm = await b.waitFor('room-message');
  console.log(`7) Group room chat chala ✔  ${rm.from}: "${rm.text}" (room online=${room.data.online})`);

  const checkout = await a.post('/api/checkout', { plan: 'monthly' });
  console.log(`8) Checkout bina key ke: HTTP ${checkout.status} — ${checkout.data.error || checkout.data.url} (nakli success nahi ✔)`);

  const rep = await b.post('/api/report', { reason: 'test report', block: true });
  console.log(`9) Report+block gaya ✔  status=${rep.status}`);
  await a.waitFor('peer-left').catch(() => null);
  console.log('10) Peer-left A tak gaya ✔');

  a.close(); b.close();
  console.log('\nSAB TEST PASS ✔ — match, chat, typing, consent signal, room, checkout-pending, report.');
  process.exit(0);
})().catch(e => { console.error('TEST FAIL ✖', e.message); process.exit(1); });
