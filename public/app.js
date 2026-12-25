// NoirChat client — vanilla JS, no framework. Real-time via SSE.
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('nc_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('nc_' + k, JSON.stringify(v)); },
};
let clientId = store.get('id', null);
if (!clientId) { clientId = 'u' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('id', clientId); }

const INTERESTS = ['Anime','Manhwa','Gaming','Music','Movies','Cricket','Tech','Shayari','Travel','Food','Fitness','Books','Comedy','Dance','Photography','Business'];
const QUESTIONS = [
  'Zindagi me sabse ajeeb khana kya khaya hai? 🍜','Agar ek din ke liye gayab ho sakte to kahan jaate? 🌍',
  'Tumhara sabse bada sapna kya hai? ✨','Bachpan ki sabse mazedaar yaad? 🧒','Ek gaana jo hamesha mood theek kar de? 🎵',
  'Pahad ya samundar — kyu? 🏔️','Agar lottery lag jaye to pehla kaam kya karoge? 💰','Sabse achhi film jo tumne dekhi? 🎬',
  'Chai ya coffee — aur kitni baar din me? ☕','Ek superpower mile to kaun si loge? 🦸','Tumhare sheher ki sabse khaas cheez? 🏙️',
  'Raat ko jaagne wale ho ya subah jaldi uthne wale? 🌙','Sabse zyada hasi kab aayi thi? 😂','Ek jagah jahan zaroor jaana hai? ✈️',
  'Phone bina ek din reh sakte ho? 📱','Tumhara hidden talent kya hai? 🎭',
];
const AVATARS = ['🌙','🦊','🐼','🦁','🐯','🦄','🐸','🦉','🐺','🦋'];
const PLANS = [
  { key:'weekly', name:'Weekly', price:'$4.99', per:'7 din ke liye' },
  { key:'monthly', name:'Monthly', price:'$9.99', per:'30 din ke liye', pop:true },
  { key:'yearly', name:'Yearly', price:'$49.99', per:'365 din ke liye' },
];

const state = {
  mode: 'text', mood: 'any', interests: new Set(store.get('interests', [])),
  peer: null, initiator: false, searching: false, searchStart: 0, searchTimerInt: null,
  room: null, premium: store.get('premium', false), friends: store.get('friends', []),
  pc: null, localStream: null, callKind: null, pendingCall: null, yt: null, ytReady: false, applyingSync: false,
};

function toast(msg, ms = 3400) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms);
}
async function api(path, body = {}) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: clientId, ...body }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || data.error || 'Kuch gadbad hui'), { data, status: r.status });
  return data;
}
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
function beep() {
  if (!$('#setSound')?.checked) return;
  try { const ctx = new (window.AudioContext || window.webkitAudioContext)(); const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(.06, ctx.currentTime); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .25);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .25); } catch {}
}

// ---------- Age gate ----------
function ageOk() { return store.get('ageVerified', false) === true; }
function showAgeGate() { $('#ageGate').classList.remove('hidden'); }
$('#ageEnter').onclick = () => {
  const dob = $('#dobInput').value, err = $('#ageError');
  const fail = m => { err.textContent = m; err.classList.remove('hidden'); };
  if (!dob) return fail('Pehle apni janam tareekh daalo.');
  const age = (Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 3600 * 1000);
  if (age < 18) return fail('Sorry, ye site sirf 18+ ke liye hai. Tum andar nahi aa sakte.');
  if (!$('#ageConfirm').checked) return fail('Upar wala confirm wala box tick karo.');
  store.set('ageVerified', true);
  $('#ageGate').classList.add('hidden');
  toast('Welcome to NoirChat 🌙');
};
$('#ageExit').onclick = () => { document.body.innerHTML = '<p style="text-align:center;padding:60px 20px;font-size:18px">Thik hai, phir milenge. 👋</p>'; };
$('#resetAge').onclick = () => { store.set('ageVerified', false); showAgeGate(); };

// ---------- Theme ----------
function setTheme(t) { document.documentElement.dataset.theme = t; store.set('theme', t); $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙'; }
setTheme(store.get('theme', 'dark'));
$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

// ---------- Router ----------
const VIEWS = ['home','searching','chat','rooms','watch','premium','profile','admin'];
function go(view) { location.hash = '#/' + view; }
function route() {
  let view = (location.hash.replace('#/', '') || 'home').split('?')[0];
  if (!VIEWS.includes(view)) view = 'home';
  if (view === 'chat' && !state.peer) view = 'home';
  if (view === 'searching' && !state.searching) view = 'home';
  VIEWS.forEach(v => $('#view-' + v).classList.toggle('hidden', v !== view));
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === view));
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', route);

// ---------- Profile ----------
const nick = () => store.get('nick', 'Stranger');
$('#nickInput').value = nick();
$('#nickInput').onchange = e => { store.set('nick', e.target.value.trim() || 'Stranger'); presence(); toast('Naam save ho gaya'); };
$('#avatarChips').innerHTML = AVATARS.map(a => `<button data-av="${a}" class="${store.get('avatar','🌙')===a?'active':''}">${a}</button>`).join('');
$('#myAvatar').textContent = store.get('avatar', '🌙');
$('#avatarChips').onclick = e => {
  const b = e.target.closest('[data-av]'); if (!b) return;
  store.set('avatar', b.dataset.av); $('#myAvatar').textContent = b.dataset.av;
  $$('#avatarChips button').forEach(x => x.classList.toggle('active', x === b));
};
function renderFriends() {
  $('#friendList').innerHTML = state.friends.length
    ? state.friends.map((f, i) => `<div class="friend-row"><div class="avatar">${esc(f.avatar || '🌙')}</div><b class="grow">${esc(f.name)}</b><span class="muted small">${esc(f.meta || '')}</span><button class="btn ghost" data-unfriend="${i}">Hatao</button></div>`).join('')
    : '<p class="muted">Abhi koi dost nahi. Chat me 🤝 dabakar add karo.</p>';
}
$('#friendList').onclick = e => {
  const b = e.target.closest('[data-unfriend]'); if (!b) return;
  state.friends.splice(+b.dataset.unfriend, 1); store.set('friends', state.friends); renderFriends();
};
function renderPremiumState() {
  $('#premiumState').textContent = state.premium ? '★ Premium active hai. Saare filters khule hain.' : 'Free plan chal raha hai.';
}
renderFriends(); renderPremiumState();

// ---------- Match preferences ----------
$('#interestChips').innerHTML = INTERESTS.map(i => `<button data-int="${i}" class="${state.interests.has(i) ? 'active' : ''}">${i}</button>`).join('');
$('#interestChips').onclick = e => {
  const b = e.target.closest('[data-int]'); if (!b) return;
  state.interests.has(b.dataset.int) ? state.interests.delete(b.dataset.int) : state.interests.add(b.dataset.int);
  b.classList.toggle('active'); store.set('interests', [...state.interests]);
};
$('#moodChips').onclick = e => {
  const b = e.target.closest('[data-mood]'); if (!b) return;
  state.mood = b.dataset.mood;
  $$('#moodChips button').forEach(x => x.classList.toggle('active', x === b));
};
$('#modeRow').onclick = e => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  state.mode = b.dataset.mode;
  $$('#modeRow .mode').forEach(x => x.classList.toggle('active', x === b));
};
$$('.lock-chip').forEach(c => c.onclick = () => {
  if (state.premium) return toast(c.dataset.lock + ' — Premium active hai, match me lagega ★');
  toast('🔒 ' + c.dataset.lock + ' Premium me milta hai'); go('premium');
});
function prefs() {
  return { mode: state.mode, language: $('#langSelect').value, mood: state.mood, interests: [...state.interests] };
}

// ---------- SSE ----------
let es = null;
function connect() {
  es = new EventSource('/api/events?id=' + encodeURIComponent(clientId));
  es.addEventListener('online', e => {
    const n = JSON.parse(e.data).count;
    $('#onlineCount').textContent = n; $('#statOnline').textContent = n;
  });
  es.addEventListener('hello', e => renderRooms(JSON.parse(e.data).rooms));
  es.addEventListener('matched', e => onMatched(JSON.parse(e.data)));
  es.addEventListener('message', e => { const m = JSON.parse(e.data); addMsg(m.text, m.kind === 'question' ? 'question' : 'them'); beep(); });
  es.addEventListener('typing', e => $('#typingLine').classList.toggle('hidden', !JSON.parse(e.data).on));
  es.addEventListener('peer-left', () => onPeerLeft());
  es.addEventListener('signal', e => onSignal(JSON.parse(e.data)));
  es.addEventListener('room-message', e => { const m = JSON.parse(e.data); if (m.room === state.room) addRoomMsg(m.from, m.text); });
  es.addEventListener('room-presence', e => { const m = JSON.parse(e.data); if (m.room === state.room) $('#roomOnline').textContent = m.online + ' log room me'; refreshRooms(); });
  es.addEventListener('premium-active', e => {
    state.premium = true; store.set('premium', true); renderPremiumState();
    toast('★ Premium active ho gaya! Badhai ho bhai 🎉', 6000);
  });
  es.addEventListener('banned', () => { document.body.innerHTML = '<p style="text-align:center;padding:60px 20px;font-size:18px">Tumhe rules todne par ban kar diya gaya hai. 🚫</p>'; });
  es.onerror = () => { /* EventSource khud reconnect karta hai */ };
}
function presence() { api('/api/presence', { name: nick() }).catch(() => {}); }

// ---------- Matchmaking ----------
async function startSearch() {
  if (!ageOk()) return showAgeGate();
  endCall(false);
  state.searching = true; state.searchStart = Date.now();
  const p = prefs();
  $('#searchPrefs').textContent = `${p.mode === 'text' ? '💬 Text' : p.mode === 'voice' ? '🎙️ Voice' : '📹 Video'} · ${p.language} · mood: ${p.mood}` +
    (p.interests.length ? ' · ' + p.interests.join(', ') : '');
  go('searching');
  clearInterval(state.searchTimerInt);
  state.searchTimerInt = setInterval(() => $('#searchTimer').textContent = Math.floor((Date.now() - state.searchStart) / 1000) + 's', 500);
  try {
    const r = await api('/api/queue/join', { prefs: p });
    $('#waitCount').textContent = Math.max(0, r.waiting - 1);
  } catch (e) { toast(e.message); state.searching = false; go('home'); }
}
$('#startBtn').onclick = startSearch;
$('#findBtn').onclick = startSearch;
$('#navStart').onclick = startSearch;
$('#cancelSearch').onclick = async () => {
  state.searching = false; clearInterval(state.searchTimerInt);
  await api('/api/queue/leave').catch(() => {}); go('home');
};
function onMatched({ peer, shared, initiator }) {
  state.searching = false; clearInterval(state.searchTimerInt);
  state.peer = peer; state.initiator = initiator;
  $('#peerName').textContent = peer.name || 'Stranger';
  $('#peerAvatar').textContent = (peer.name || 'S').slice(0, 1).toUpperCase();
  $('#peerMeta').textContent = [peer.language, peer.mood !== 'any' ? peer.mood : null].filter(Boolean).join(' · ') +
    (shared && shared.length ? ' · common: ' + shared.join(', ') : '');
  $('#messages').innerHTML = '';
  addMsg('Match mil gaya! 👋 Baat shuru karo. Video dono ki haa ke baad hi khulega.', 'sys');
  if (shared && shared.length) addMsg('Dono ko pasand hai: ' + shared.join(', ') + ' — yahi se baat shuru karo!', 'sys');
  go('chat'); beep();
  if (state.mode === 'video') setTimeout(() => requestCall('video'), 600);
  if (state.mode === 'voice') setTimeout(() => requestCall('voice'), 600);
}
function onPeerLeft() {
  if (!state.peer) return;
  addMsg('Stranger chala gaya. Next dabakar naya match dhundo.', 'sys');
  state.peer = null; endCall(false);
}
$('#nextBtn').onclick = async () => { await api('/api/queue/leave').catch(() => {}); state.peer = null; startSearch(); };

// ---------- Chat ----------
function addMsg(text, cls) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text;
  const box = $('#messages'); box.appendChild(d); box.scrollTop = box.scrollHeight;
}
async function sendChat() {
  const input = $('#chatInput'), text = input.value.trim();
  if (!text) return;
  if (!state.peer) return toast('Pehle match dhundo');
  input.value = ''; addMsg(text, 'me');
  api('/api/chat/typing', { on: false }).catch(() => {});
  try { await api('/api/chat/send', { text }); } catch (e) { toast(e.message); }
}
$('#sendBtn').onclick = sendChat;
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
let typingT = null;
$('#chatInput').addEventListener('input', () => {
  if (!state.peer) return;
  api('/api/chat/typing', { on: true }).catch(() => {});
  clearTimeout(typingT); typingT = setTimeout(() => api('/api/chat/typing', { on: false }).catch(() => {}), 1600);
});
$('#questionBtn').onclick = async () => {
  if (!state.peer) return toast('Pehle match dhundo');
  const q = '🎲 ' + QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
  addMsg(q, 'question');
  try { await api('/api/chat/send', { text: q, kind: 'question' }); } catch (e) { toast(e.message); }
};
$('#friendBtn').onclick = () => {
  if (!state.peer) return toast('Pehle match dhundo');
  if (state.friends.some(f => f.name === state.peer.name)) return toast('Ye dost pehle se list me hai 🤝');
  state.friends.push({ name: state.peer.name, avatar: '🌙', meta: state.peer.language || '' });
  store.set('friends', state.friends); renderFriends();
  toast(state.peer.name + ' dost list me add ho gaya 🤝');
  api('/api/signal', { data: { type: 'friend-added' } }).catch(() => {});
};

// ---------- Report / block ----------
$('#reportBtn').onclick = () => {
  if (!state.peer) return toast('Pehle match dhundo');
  showModal(`
    <h2>🚩 Report / Block</h2>
    <p>Kya hua? Report admin ke paas jayegi, ganda banda ban hoga.</p>
    ${['Gandi baat / badtameezi','18 se kam lagta hai','Spam / prachar','Recording ki koshish','Kuch aur'].map(r =>
      `<button class="btn ghost report-reason" data-r="${r}">${r}</button>`).join('')}
    <button class="btn danger-btn" id="blockOnly">Sirf Block karo</button>
    <button class="btn ghost" id="modalCancel">Cancel</button>`);
  $$('.report-reason').forEach(b => b.onclick = async () => {
    await api('/api/report', { reason: b.dataset.r, block: true }).catch(() => {});
    hideModal(); state.peer = null; endCall(false);
    toast('Report bhej di aur block kar diya. Dhanyavaad 🙏'); startSearch();
  });
  $('#blockOnly').onclick = async () => {
    await api('/api/report', { reason: 'Block', block: true }).catch(() => {});
    hideModal(); state.peer = null; endCall(false); toast('Block kar diya 🚫'); startSearch();
  };
  $('#modalCancel').onclick = hideModal;
};
function showModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); }
function hideModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') hideModal(); });

// Screenshot / recording chetaavni
document.addEventListener('keyup', e => {
  if (e.key === 'PrintScreen' && $('#setWarn')?.checked) toast('⚠️ Screenshot lena mana hai. Dusri taraf chetaavni gayi hai.', 4500);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.pc && $('#setWarn')?.checked) toast('⚠️ Screen chhupayi gayi — recording mana hai.', 3000);
});

// ---------- Voice / Video (WebRTC, dono ki haa ke baad) ----------
async function signal(data) { try { await api('/api/signal', { data }); } catch {} }
function requestCall(kind) {
  if (!state.peer) return toast('Pehle match dhundo');
  toast(kind === 'video' ? '📹 Video ki request bheji — dusri taraf haa bolega tab khulega' : '🎙️ Voice ki request bheji');
  signal({ type: 'call-request', kind });
}
$('#voiceBtn').onclick = () => requestCall('voice');
$('#videoBtn').onclick = () => requestCall('video');
async function onSignal(d) {
  if (d.type === 'friend-added') return toast('🤝 Stranger ne tumhe dost add kiya!');
  if (d.type === 'call-request') {
    showModal(`<h2>${d.kind === 'video' ? '📹 Video' : '🎙️ Voice'} call ki request</h2>
      <p>Stranger ${d.kind === 'video' ? 'video' : 'voice'} call karna chahta hai. Tumhari haa ke bina kuch nahi khulega.</p>
      <button class="btn primary big" id="callYes">Haa, shuru karo</button>
      <button class="btn ghost" id="callNo">Nahi</button>`);
    $('#callYes').onclick = async () => { hideModal(); await startCall(d.kind, false); signal({ type: 'call-accept', kind: d.kind }); };
    $('#callNo').onclick = () => { hideModal(); signal({ type: 'call-decline' }); };
    return;
  }
  if (d.type === 'call-accept') { toast('Haa mil gayi! Call jod rahe hain…'); return startCall(d.kind, true); }
  if (d.type === 'call-decline') return toast('Stranger ne call mana kar diya.');
  if (d.type === 'call-end') { toast('Call band ho gayi.'); return endCall(false); }
  if (d.type === 'watch') return applyWatchSync(d);
  if (!state.pc) return;
  if (d.type === 'offer') {
    await state.pc.setRemoteDescription(d.sdp);
    const ans = await state.pc.createAnswer();
    await state.pc.setLocalDescription(ans);
    signal({ type: 'answer', sdp: ans });
  } else if (d.type === 'answer') {
    await state.pc.setRemoteDescription(d.sdp);
  } else if (d.type === 'ice' && d.candidate) {
    try { await state.pc.addIceCandidate(d.candidate); } catch {}
  }
}
async function startCall(kind, initiator) {
  try {
    state.callKind = kind;
    state.localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: kind === 'video' ? (state.premium ? { width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 640 }, height: { ideal: 480 } }) : false,
    });
  } catch { return toast('Camera/mic ki permission nahi mili. Browser settings me allow karo.'); }
  $('#callStage').classList.remove('hidden');
  $('#localVideo').srcObject = state.localStream;
  $('#localVideo').style.display = kind === 'video' ? '' : 'none';
  if ($('#setBlur')?.checked && kind === 'video') $('#localVideo').style.filter = 'blur(14px)';
  else $('#localVideo').style.filter = '';
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  state.pc = pc;
  state.localStream.getTracks().forEach(t => pc.addTrack(t, state.localStream));
  pc.ontrack = e => { $('#remoteVideo').srcObject = e.streams[0]; applyMask(); };
  pc.onicecandidate = e => { if (e.candidate) signal({ type: 'ice', candidate: e.candidate }); };
  pc.onconnectionstatechange = () => { if (['failed','disconnected'].includes(pc.connectionState)) toast('Call connection me dikkat hai.'); };
  if (initiator) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    signal({ type: 'offer', sdp: offer });
  }
  toast(kind === 'video' ? '📹 Video call chal rahi hai' : '🎙️ Voice call chal rahi hai');
}
function endCall(notify = true) {
  if (state.pc) { try { state.pc.close(); } catch {} state.pc = null; }
  if (state.localStream) { state.localStream.getTracks().forEach(t => t.stop()); state.localStream = null; }
  $('#callStage').classList.add('hidden');
  $('#remoteVideo').srcObject = null; $('#localVideo').srcObject = null;
  if (notify && state.peer) signal({ type: 'call-end' });
}
$('#endCallBtn').onclick = () => { endCall(true); toast('Call band kar di.'); };
$('#muteBtn').onclick = e => {
  const t = state.localStream?.getAudioTracks()[0]; if (!t) return;
  t.enabled = !t.enabled; e.currentTarget.textContent = t.enabled ? '🎙️' : '🔇';
};
$('#camBtn').onclick = e => {
  const t = state.localStream?.getVideoTracks()[0]; if (!t) return toast('Ye voice call hai, camera band hai.');
  t.enabled = !t.enabled; e.currentTarget.textContent = t.enabled ? '📹' : '🚫';
  $('#localVideo').style.filter = t.enabled && $('#setBlur')?.checked ? 'blur(14px)' : '';
};
// Voice mask: dusri taraf ki awaaz par halka effect (premium me saare khule)
let maskCtx = null;
function applyMask() {
  const mode = $('#maskSelect').value;
  const video = $('#remoteVideo');
  if (mode !== 'none' && !state.premium && mode === 'robot') { toast('🔒 Robot mask Premium me hai'); $('#maskSelect').value = 'none'; return; }
  if (!video.srcObject || mode === 'none') { video.muted = false; return; }
  try {
    maskCtx = maskCtx || new (window.AudioContext || window.webkitAudioContext)();
    const src = maskCtx.createMediaStreamSource(video.srcObject);
    const filter = maskCtx.createBiquadFilter();
    filter.type = mode === 'deep' ? 'lowpass' : mode === 'soft' ? 'highpass' : 'bandpass';
    filter.frequency.value = mode === 'deep' ? 700 : mode === 'soft' ? 900 : 1200;
    src.connect(filter).connect(maskCtx.destination);
    video.muted = true;
    toast('🎭 Voice mask lag gaya: ' + mode);
  } catch { video.muted = false; }
}
$('#maskSelect').onchange = applyMask;

// ---------- Group rooms ----------
function renderRooms(rooms) {
  $('#roomGrid').innerHTML = rooms.map(r => `
    <button class="card room-card" data-room="${r.id}">
      <div class="r-emoji">${r.emoji}</div><h3>${esc(r.name)}</h3><p>${esc(r.topic)}</p>
      <span class="r-online">● ${r.online} online</span>
    </button>`).join('');
}
async function refreshRooms() {
  try { const r = await fetch('/api/rooms').then(x => x.json()); renderRooms(r.rooms); } catch {}
}
$('#roomGrid').onclick = async e => {
  const b = e.target.closest('[data-room]'); if (!b) return;
  if (!ageOk()) return showAgeGate();
  const r = await api('/api/room/join', { room: b.dataset.room }).catch(err => toast(err.message));
  if (!r) return;
  state.room = b.dataset.room;
  $('#roomTitle').textContent = b.querySelector('h3').textContent;
  $('#roomOnline').textContent = r.online + ' log room me';
  $('#roomMessages').innerHTML = '';
  addRoomMsg('', 'Room me aa gaye 👋 Sabse tameez se baat karo, report ek tap me hai.');
  $('#roomChat').classList.remove('hidden');
  $('#roomChat').scrollIntoView({ behavior: 'smooth' });
};
$('#leaveRoom').onclick = async () => {
  await api('/api/room/leave').catch(() => {});
  state.room = null; $('#roomChat').classList.add('hidden'); refreshRooms();
};
function addRoomMsg(from, text) {
  const d = document.createElement('div');
  d.className = 'msg ' + (from === 'me' ? 'me' : from ? 'them' : 'sys');
  d.innerHTML = (from && from !== 'me' ? `<span class="from">${esc(from)}</span>` : '') + esc(text);
  const box = $('#roomMessages'); box.appendChild(d); box.scrollTop = box.scrollHeight;
}
async function sendRoom() {
  const input = $('#roomInput'), text = input.value.trim();
  if (!text || !state.room) return;
  input.value = ''; addRoomMsg('me', text);
  try { await api('/api/room/send', { room: state.room, text }); } catch (e) { toast(e.message); }
}
$('#roomSend').onclick = sendRoom;
$('#roomInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendRoom(); });

// ---------- Watch together ----------
function ytId(url) {
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
  return m ? m[1] : (/^[\w-]{11}$/.test(url.trim()) ? url.trim() : null);
}
function loadYT(id, sync = true) {
  $('#ytEmpty').classList.add('hidden');
  const make = () => {
    if (state.yt && state.yt.loadVideoById) { state.yt.loadVideoById(id); return; }
    state.yt = new YT.Player('ytPlayer', {
      videoId: id, playerVars: { autoplay: 1, rel: 0 },
      events: { onStateChange: e => {
        if (state.applyingSync || !state.peer) return;
        const t = state.yt.getCurrentTime ? state.yt.getCurrentTime() : 0;
        if (e.data === YT.PlayerState.PLAYING) signal({ type: 'watch', action: 'play', videoId: id, time: t });
        if (e.data === YT.PlayerState.PAUSED) signal({ type: 'watch', action: 'pause', videoId: id, time: t });
      } },
    });
  };
  if (window.YT && YT.Player) make();
  else {
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
    window.onYouTubeIframeAPIReady = make; document.head.appendChild(s);
  }
  if (sync && state.peer) signal({ type: 'watch', action: 'load', videoId: id, time: 0 });
  $('#watchStatus').textContent = state.peer ? 'Video dost ke saath sync ho raha hai 🎬' : 'Video chal raha hai. Match ke baad dost ke saath sync hoga.';
}
$('#ytLoad').onclick = () => {
  const id = ytId($('#ytInput').value);
  if (!id) return toast('Sahi YouTube link daalo');
  loadYT(id);
};
function applyWatchSync(d) {
  state.applyingSync = true;
  if (d.action === 'load') { go('watch'); loadYT(d.videoId, false); toast('🎬 Dost ne video chalaya hai'); }
  else if (state.yt && state.yt.seekTo) {
    if (Math.abs((state.yt.getCurrentTime() || 0) - d.time) > 2) state.yt.seekTo(d.time, true);
    if (d.action === 'play') state.yt.playVideo();
    if (d.action === 'pause') state.yt.pauseVideo();
  }
  setTimeout(() => state.applyingSync = false, 800);
}

// ---------- Premium / CCPayment ----------
$('#planGrid').innerHTML = PLANS.map(p => `
  <div class="card plan ${p.pop ? 'pop' : ''}">
    ${p.pop ? '<div class="pop-tag">SABSE POPULAR</div>' : ''}
    <h3>★ ${p.name}</h3><div class="price">${p.price}</div><p class="per">${p.per} · crypto se</p>
    <button class="btn ${p.pop ? 'gold-btn' : 'primary'} big full" data-plan="${p.key}">Premium Lo</button>
  </div>`).join('');
$('#planGrid').onclick = async e => {
  const b = e.target.closest('[data-plan]'); if (!b) return;
  if (!ageOk()) return showAgeGate();
  b.textContent = 'Checkout ban raha hai…'; b.disabled = true;
  try {
    const r = await api('/api/checkout', { plan: b.dataset.plan });
    $('#payStatus').textContent = 'CCPayment checkout khul raha hai… Payment ke baad Premium apne aap active hoga.';
    location.href = r.url;
  } catch (err) {
    if (err.data && err.data.error === 'payment_setup_pending') {
      $('#payStatus').textContent = '⏳ Payment setup pending hai — CCPayment keys abhi server par set nahi hain. Keys lagte hi checkout chalega.';
      toast('⏳ Payment setup pending hai', 4500);
    } else { $('#payStatus').textContent = 'Payment me dikkat: ' + err.message; toast(err.message); }
  } finally { b.textContent = 'Premium Lo'; b.disabled = false; }
};

// ---------- Admin ----------
$('#adminLoad').onclick = async () => {
  const key = $('#adminKey').value.trim();
  try {
    const r = await fetch('/api/admin/reports', { headers: { 'x-admin-key': key } }).then(async x => {
      const d = await x.json(); if (!x.ok) throw new Error(d.error || 'error'); return d;
    });
    $('#adminStatus').textContent = `${r.online} online · ${r.waiting} line me · ${r.banned.length} banned`;
    $('#reportList').innerHTML = r.reports.length ? r.reports.map(rep => `
      <div class="report-row"><span class="muted">${new Date(rep.at).toLocaleString()}</span>
      <b>${esc(rep.reason)}</b><span class="muted">reported: ${esc(rep.reported)}</span>
      <button class="btn danger-btn" data-ban="${esc(rep.reported)}">Ban karo</button></div>`).join('')
      : '<p class="muted">Koi report nahi hai. Sab saaf hai ✨</p>';
    $$('#reportList [data-ban]').forEach(b => b.onclick = async () => {
      await api('/api/admin/ban', { key, clientId: b.dataset.ban }).catch(e => toast(e.message));
      toast('Ban kar diya 🚫'); $('#adminLoad').click();
    });
  } catch (e) { $('#adminStatus').textContent = '⚠️ ' + e.message; }
};

// ---------- Boot ----------
if (!ageOk()) showAgeGate();
connect(); presence(); route(); refreshRooms();
setInterval(presence, 60000);
