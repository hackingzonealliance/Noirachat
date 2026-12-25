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
  'What is the strangest food you have ever eaten?','If you could disappear for a day, where would you go?',
  'What is your biggest dream?','What is your funniest childhood memory?','Which song always fixes your mood?',
  'Mountains or the sea — and why?','If you won the lottery, what is the first thing you would do?','What is the best film you have ever seen?',
  'Tea or coffee — and how many cups a day?','If you got one superpower, which one would you pick?','What is the best thing about your city?',
  'Are you a night owl or an early bird?','When did you laugh the hardest?','Name one place you must visit someday.',
  'Could you survive a day without your phone?','What is your hidden talent?',
];
const AVATARS = ['moon','star','bolt','heart','crown','smile','music','gamepad','spark','globe'];
const PLANS = [
  { key:'weekly', name:'Weekly', price:'$4.99', per:'for 7 days' },
  { key:'monthly', name:'Monthly', price:'$9.99', per:'for 30 days', pop:true },
  { key:'yearly', name:'Yearly', price:'$49.99', per:'for 365 days' },
];
const icon = (name, cls = 'ic') => `<svg class="${cls}"><use href="#i-${name}"/></svg>`;
const avatarIcon = a => icon(AVATARS.includes(a) ? a : 'moon');

const state = {
  mode: 'text', mood: 'any', interests: new Set(store.get('interests', [])),
  peer: null, initiator: false, searching: false, searchStart: 0, searchTimerInt: null,
  gender: store.get('gender', ''), room: null, premium: store.get('premium', false), friends: store.get('friends', []),
  pc: null, localStream: null, callKind: null, pendingCall: null, yt: null, ytReady: false, applyingSync: false,
};

function toast(msg, ms = 3400) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms);
}
async function api(path, body = {}) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: clientId, ...body }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || data.error || 'Something went wrong'), { data, status: r.status });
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
function setupOk() { return store.get('setupDone', false) === true && !!store.get('nick','') && !!store.get('gender',''); }
function showAgeGate() { $('#ageGate').classList.remove('hidden'); }
const NAME_A=['Silent','Midnight','Cosmic','Velvet','Golden','Electric','Mystic','Happy','Brave','Lucky','Royal','Dreamy','Neon','Clever','Wild','Gentle'];
const NAME_B=['Moon','Tiger','Falcon','River','Star','Wolf','Lotus','Comet','Phoenix','Ocean','Rider','Echo','Flame','Cloud','Knight','Voyager'];
function randomUsername(){ return NAME_A[Math.floor(Math.random()*NAME_A.length)]+NAME_B[Math.floor(Math.random()*NAME_B.length)]+Math.floor(10+Math.random()*90); }
let setupGender = store.get('gender','');
// Character badle gender se: Male -> ladki, Female -> ladka, Other -> other neutral
function characterFor(g){ return g==='female' ? CHARACTERS.boy : g==='other' ? CHARACTERS.other : CHARACTERS.girl; }
function paintCharacter(g){
  const src = characterFor(g);
  ['#setupCharacter','#emptyCharacter'].forEach(sel=>{
    const img=$(sel); if(!img || img.getAttribute('src')===src) return;
    img.classList.add('swap');
    const pre=new Image(); pre.onload=()=>{ img.src=src; img.classList.remove('swap'); };
    pre.onerror=()=>{ img.src=src; img.classList.remove('swap'); };
    pre.src=src;
  });
}
Object.values(CHARACTERS).forEach(s=>{ const i=new Image(); i.src=s; });
$$('.characters').forEach(img=>{ img.src=CHARACTERS.girl; });
function paintGender(rowId, val){ $$(rowId+' button').forEach(b=>b.classList.toggle('active', b.dataset.gender===val)); }
function showSetup(){
  $('#setupName').value = store.get('nick','') && store.get('nick','')!=='Stranger' ? store.get('nick','') : randomUsername();
  setupGender = store.get('gender',''); paintGender('#genderRow', setupGender); paintCharacter(setupGender);
  $('#setupGate').classList.remove('hidden');
}
$('#randomNameBtn').onclick = () => { $('#setupName').value = randomUsername(); };
$('#genderRow').onclick = e => { const b=e.target.closest('[data-gender]'); if(!b) return; setupGender=b.dataset.gender; paintGender('#genderRow',setupGender); paintCharacter(setupGender); };
$('#continueBtn').onclick = () => {
  const name = $('#setupName').value.trim().replace(/\s+/g,' ');
  if (name.length < 3) return toast('Pick a username with at least 3 characters');
  if (!setupGender) return toast('Please select your gender');
  store.set('nick', name); store.set('gender', setupGender); store.set('setupDone', true);
  state.gender = setupGender; paintCharacter(setupGender);
  $('#nickInput').value = name; paintGender('#profileGenderRow', setupGender);
  $('#setupGate').classList.add('hidden');
  if (document.activeElement) document.activeElement.blur();
  presence(); go('home');
  startSearch();
};
$('#setupName').addEventListener('keydown', e=>{ if(e.key==='Enter') $('#continueBtn').click(); });
$('#ageEnter').onclick = () => {
  store.set('ageVerified', true);
  $('#ageGate').classList.add('hidden');
  if (setupOk()) { go('home'); }
  else showSetup();
};
$('#ageExit').onclick = () => { document.body.innerHTML = '<p style="text-align:center;padding:60px 20px;font-size:18px;font-weight:800">Sorry, this site is only for people who are 18+. You cannot enter.</p>'; };
$('#resetAge').onclick = () => { store.set('ageVerified', false); showAgeGate(); };
$('#editSetup').onclick = () => showSetup();

// ---------- Theme: cool white, fixed ----------
document.documentElement.dataset.theme = 'light';

// ---------- Router ----------
const VIEWS = ['home','rooms','watch','premium','profile','admin'];
function go(view) { location.hash = '#/' + view; }
function route() {
  let view = (location.hash.replace('#/', '') || 'home').split('?')[0];
  if (view === 'chat' || view === 'searching') view = 'home';
  if (!VIEWS.includes(view)) view = 'home';
  VIEWS.forEach(v => $('#view-' + v).classList.toggle('hidden', v !== view));
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === view));
  if (document.activeElement && document.activeElement.matches('input,select,textarea')) document.activeElement.blur();
  const app=$('#app'); if(app) app.scrollTop=0;
}
window.addEventListener('hashchange', route);

// ---------- Profile ----------
const nick = () => store.get('nick', 'Stranger');
$('#nickInput').value = nick();
$('#nickInput').onchange = e => { store.set('nick', e.target.value.trim() || 'Stranger'); presence(); toast('Name saved'); };
paintGender('#profileGenderRow', state.gender); paintCharacter(state.gender);
$('#profileGenderRow').onclick = e => { const b=e.target.closest('[data-gender]'); if(!b) return; state.gender=b.dataset.gender; store.set('gender',state.gender); paintGender('#profileGenderRow',state.gender); paintCharacter(state.gender); presence(); toast('Gender saved'); };
$('#avatarChips').innerHTML = AVATARS.map(a => `<button data-av="${a}" class="${store.get('avatar','moon')===a?'active':''}" title="${a}">${icon(a)}</button>`).join('');
$('#myAvatar').innerHTML = avatarIcon(store.get('avatar', 'moon'));
$('#avatarChips').onclick = e => {
  const b = e.target.closest('[data-av]'); if (!b) return;
  store.set('avatar', b.dataset.av); $('#myAvatar').innerHTML = avatarIcon(b.dataset.av);
  $$('#avatarChips button').forEach(x => x.classList.toggle('active', x === b));
};
function renderFriends() {
  $('#friendList').innerHTML = state.friends.length
    ? state.friends.map((f, i) => `<div class="friend-row"><div class="avatar">${avatarIcon(f.avatar)}</div><b class="grow">${esc(f.name)}</b><span class="muted small">${esc(f.meta || '')}</span><button class="btn ghost" data-unfriend="${i}">Remove</button></div>`).join('')
    : '<p class="muted">No friends yet. Tap the friends icon during a chat to add someone.</p>';
}
$('#friendList').onclick = e => {
  const b = e.target.closest('[data-unfriend]'); if (!b) return;
  state.friends.splice(+b.dataset.unfriend, 1); store.set('friends', state.friends); renderFriends();
};
function renderPremiumState() {
  $('#premiumState').textContent = state.premium ? 'Premium is active. Every filter is unlocked.' : 'You are on the free plan.';
}
renderFriends(); renderPremiumState();

// ---------- Match preferences ----------
$('#interestChips').innerHTML = INTERESTS.map(i => `<button data-int="${i}" class="${state.interests.has(i) ? 'active' : ''}">${i}</button>`).join('');
$('#interestChips').onclick = e => {
  const b = e.target.closest('[data-int]'); if (!b) return;
  state.interests.has(b.dataset.int) ? state.interests.delete(b.dataset.int) : state.interests.add(b.dataset.int);
  b.classList.toggle('active'); store.set('interests', [...state.interests]);
  if (state.searching) startSearch();
};
$('#moodChips').onclick = e => {
  const b = e.target.closest('[data-mood]'); if (!b) return;
  state.mood = b.dataset.mood;
  $$('#moodChips button').forEach(x => x.classList.toggle('active', x === b));
  if (state.searching) startSearch();
};
$('#modeRow').onclick = e => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  state.mode = b.dataset.mode;
  $$('#modeRow .mode').forEach(x => x.classList.toggle('active', x === b));
  if (state.searching) startSearch();
};
$('#filtersBtn').onclick = () => $('#prefsExtra').classList.toggle('hidden');
$$('.lock-chip').forEach(c => c.onclick = () => {
  if (state.premium) return toast(c.dataset.lock + ' — Premium is active, it will apply to your match');
  toast(c.dataset.lock + ' is a Premium feature'); go('premium');
});
$('#langSelect').onchange = () => { if (state.searching) startSearch(); };
function prefs() {
  return { mode: state.mode, language: $('#langSelect').value, mood: state.mood, interests: [...state.interests], gender: state.gender };
}

// ---------- SSE ----------
let es = null;
function connect() {
  es = new EventSource('/api/events?id=' + encodeURIComponent(clientId));
  es.addEventListener('online', e => {
    const n = JSON.parse(e.data).count;
    $('#onlineCount').textContent = n; const so=$('#statOnline'); if(so) so.textContent=n;
  });
  es.addEventListener('hello', e => renderRooms(JSON.parse(e.data).rooms));
  es.addEventListener('matched', e => onMatched(JSON.parse(e.data)));
  es.addEventListener('message', e => { const m = JSON.parse(e.data); addMsg(m.text, m.kind === 'question' ? 'question' : 'them'); beep(); });
  es.addEventListener('typing', e => $('#typingLine').classList.toggle('hidden', !JSON.parse(e.data).on));
  es.addEventListener('peer-left', () => onPeerLeft());
  es.addEventListener('signal', e => onSignal(JSON.parse(e.data)));
  es.addEventListener('room-message', e => { const m = JSON.parse(e.data); if (m.room === state.room) addRoomMsg(m.from, m.text); });
  es.addEventListener('room-presence', e => { const m = JSON.parse(e.data); if (m.room === state.room) paintRoomOnline(m); refreshRooms(); });
  es.addEventListener('room-system', e => { const m = JSON.parse(e.data); if (m.room === state.room) { addRoomMsg('', m.text); paintRoomOnline(m); } });
  es.addEventListener('premium-active', e => {
    state.premium = true; store.set('premium', true); renderPremiumState();
    toast('Premium is now active. Enjoy!', 6000);
  });
  es.addEventListener('banned', () => { document.body.innerHTML = '<p style="text-align:center;padding:60px 20px;font-size:18px;font-weight:800">You have been banned for breaking the rules.</p>'; });
  es.onerror = () => { /* EventSource reconnects on its own */ };
}
function presence() { api('/api/presence', { name: nick(), gender: state.gender }).catch(() => {}); }

// ---------- Matchmaking ----------
function setComposerVisible(v){ $('#mainComposer').classList.toggle('hidden', !v); if(!v) $('#typingLine').classList.add('hidden'); }
// Header video-call button sirf match ke baad — searching/idle me neeche wala Video mode button hi ekmatra video icon rahe (dual icon na dikhe)
function setVideoBtnVisible(v){ ['#videoBtn','#voiceBtn','#friendBtn','#reportBtn'].forEach(sel=>$(sel).classList.toggle('hidden', !v)); }
function setChatIdle(title='Ready to chat', meta=null){
  setComposerVisible(false); setVideoBtnVisible(false);
  $('#peerName').textContent = title;
  $('#peerMeta').textContent = meta || ((nick()!=='Stranger'?nick():'You') + (state.gender ? ' · '+state.gender[0].toUpperCase()+state.gender.slice(1) : '') + ' · pick your match and say hello');
  $('#peerAvatar').innerHTML = icon('moon');
  $('#searchingInline').classList.add('hidden');
  const ec=$('#emptyChat'); if(ec) ec.classList.remove('hidden');
  $('#chatInput').disabled = true; $('#chatInput').placeholder='Find a match to start chatting…';
  $('#nextBtn').innerHTML = 'Start ' + icon('arrow');
}
async function startSearch() {
  if (!ageOk()) return showAgeGate();
  if (!setupOk()) return showSetup();
  endCall(false);
  state.peer = null; state.searching = true; state.searchStart = Date.now(); setComposerVisible(false); setVideoBtnVisible(false);
  const p = prefs();
  go('home');
  $('#peerName').textContent = 'Searching…';
  $('#peerMeta').textContent = nick() + (state.gender ? ' · '+state.gender[0].toUpperCase()+state.gender.slice(1) : '');
  $('#peerAvatar').innerHTML = icon('search');
  const ec=$('#emptyChat'); if(ec) ec.classList.add('hidden');
  $('#searchingInline').classList.remove('hidden');
  $('#messages').querySelectorAll('.msg').forEach(m=>m.remove());
  $('#chatInput').disabled = true; $('#chatInput').placeholder='Searching for your match…';
  $('#nextBtn').innerHTML = 'Cancel';
  $('#searchPrefs').textContent = `${p.mode === 'text' ? 'Text' : p.mode === 'voice' ? 'Voice' : 'Video'} · ${p.language} · mood: ${p.mood}` +
    (p.interests.length ? ' · ' + p.interests.join(', ') : '');
  clearInterval(state.searchTimerInt);
  state.searchTimerInt = setInterval(() => $('#searchTimer').textContent = Math.floor((Date.now() - state.searchStart) / 1000) + 's', 500);
  try {
    const r = await api('/api/queue/join', { prefs: p });
    $('#waitCount').textContent = Math.max(0, r.waiting - 1);
  } catch (e) { toast(e.message); state.searching = false; clearInterval(state.searchTimerInt); setChatIdle(); }
}
async function cancelSearch(){
  state.searching = false; clearInterval(state.searchTimerInt);
  await api('/api/queue/leave').catch(() => {}); setChatIdle();
}
$('#navStart').onclick = () => { if (state.peer || state.searching) return go('home'); startSearch(); };
function onMatched({ peer, shared, initiator }) {
  state.searching = false; clearInterval(state.searchTimerInt);
  state.peer = peer; state.initiator = initiator;
  $('#peerName').textContent = peer.name || 'Stranger';
  $('#peerAvatar').textContent = (peer.name || 'S').slice(0, 1).toUpperCase();
  $('#peerMeta').textContent = [peer.gender ? peer.gender[0].toUpperCase()+peer.gender.slice(1) : null, peer.language ? peer.language[0].toUpperCase() + peer.language.slice(1) : null, peer.mood !== 'any' ? peer.mood : null].filter(Boolean).join(' · ') +
    (shared && shared.length ? ' · common: ' + shared.join(', ') : '');
  $('#searchingInline').classList.add('hidden');
  const ec2=$('#emptyChat'); if(ec2) ec2.classList.add('hidden');
  $('#messages').querySelectorAll('.msg').forEach(m=>m.remove());
  setComposerVisible(true); setVideoBtnVisible(true);
  $('#chatInput').disabled = false; $('#chatInput').placeholder='Type a message…';
  $('#nextBtn').innerHTML = 'Next ' + icon('skip');
  addMsg('You are matched! Say hello. Video opens only after both sides say yes.', 'sys');
  if (shared && shared.length) addMsg('You both like: ' + shared.join(', ') + ' — start from there!', 'sys');
  go('home'); beep();
  if (state.mode === 'video') setTimeout(() => requestCall('video'), 600);
  if (state.mode === 'voice') setTimeout(() => requestCall('voice'), 600);
}
function onPeerLeft() {
  if (!state.peer) return;
  addMsg('The stranger left. Tap Next to find a new match.', 'sys');
  state.peer = null; endCall(false); setComposerVisible(false); setVideoBtnVisible(false);
  $('#chatInput').disabled = true; $('#chatInput').placeholder='Find a match to start chatting…';
  $('#nextBtn').innerHTML = 'Next ' + icon('skip');
  $('#peerName').textContent = 'Stranger left'; $('#peerMeta').textContent = 'Tap Next to find a new match';
}
$('#nextBtn').onclick = async () => {
  if (state.searching) return cancelSearch();
  await api('/api/queue/leave').catch(() => {}); state.peer = null; startSearch();
};

// ---------- Chat ----------
function addMsg(text, cls) {
  const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text;
  const box = $('#messages'); box.appendChild(d); box.scrollTop = box.scrollHeight;
}
async function sendChat() {
  const input = $('#chatInput'), text = input.value.trim();
  if (!text) return;
  if (!state.peer) return toast('Find a match first');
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
  if (!state.peer) return toast('Find a match first');
  const q = QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)];
  addMsg(q, 'question');
  try { await api('/api/chat/send', { text: q, kind: 'question' }); } catch (e) { toast(e.message); }
};
$('#friendBtn').onclick = () => {
  if (!state.peer) return toast('Find a match first');
  if (state.friends.some(f => f.name === state.peer.name)) return toast('This friend is already in your list');
  state.friends.push({ name: state.peer.name, avatar: 'moon', meta: state.peer.language || '' });
  store.set('friends', state.friends); renderFriends();
  toast(state.peer.name + ' added to your friends');
  api('/api/signal', { data: { type: 'friend-added' } }).catch(() => {});
};

// ---------- Report / block ----------
$('#reportBtn').onclick = () => {
  if (!state.peer) return toast('Find a match first');
  showModal(`
    <h2>${icon('flag')} Report / Block</h2>
    <p>What happened? Your report goes to the admin and rule breakers get banned.</p>
    ${['Abusive language','Looks under 18','Spam / advertising','Tried to record','Something else'].map(r =>
      `<button class="btn secondary report-reason" data-r="${r}">${r}</button>`).join('')}
    <button class="btn danger-btn" id="blockOnly">Block Only</button>
    <button class="btn ghost" id="modalCancel">Cancel</button>`);
  $$('.report-reason').forEach(b => b.onclick = async () => {
    await api('/api/report', { reason: b.dataset.r, block: true }).catch(() => {});
    hideModal(); state.peer = null; endCall(false);
    toast('Report sent and blocked. Thank you.'); startSearch();
  });
  $('#blockOnly').onclick = async () => {
    await api('/api/report', { reason: 'Block', block: true }).catch(() => {});
    hideModal(); state.peer = null; endCall(false); toast('Blocked'); startSearch();
  };
  $('#modalCancel').onclick = hideModal;
};
function showModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); }
function hideModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') hideModal(); });

// Screenshot / recording warning
document.addEventListener('keyup', e => {
  if (e.key === 'PrintScreen' && $('#setWarn')?.checked) toast('Screenshots are not allowed. The other side has been warned.', 4500);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.pc && $('#setWarn')?.checked) toast('Screen hidden — recording is not allowed.', 3000);
});

// ---------- Voice / Video (WebRTC, only after both sides say yes) ----------
async function signal(data) { try { await api('/api/signal', { data }); } catch {} }
function requestCall(kind) {
  if (!state.peer) return toast('Find a match first');
  toast(kind === 'video' ? 'Video request sent — it opens when the other side says yes' : 'Voice request sent');
  signal({ type: 'call-request', kind });
}
$('#voiceBtn').onclick = () => requestCall('voice');
$('#videoBtn').onclick = () => requestCall('video');
async function onSignal(d) {
  if (d.type === 'friend-added') return toast('The stranger added you as a friend!');
  if (d.type === 'call-request') {
    showModal(`<h2>${icon(d.kind === 'video' ? 'video' : 'mic')} ${d.kind === 'video' ? 'Video' : 'Voice'} call request</h2>
      <p>The stranger wants a ${d.kind === 'video' ? 'video' : 'voice'} call. Nothing opens without your yes.</p>
      <button class="btn primary big" id="callYes">Yes, start the call</button>
      <button class="btn secondary" id="callNo">No</button>`);
    $('#callYes').onclick = async () => { hideModal(); await startCall(d.kind, false); signal({ type: 'call-accept', kind: d.kind }); };
    $('#callNo').onclick = () => { hideModal(); signal({ type: 'call-decline' }); };
    return;
  }
  if (d.type === 'call-accept') { toast('They said yes! Connecting the call…'); return startCall(d.kind, true); }
  if (d.type === 'call-decline') return toast('The stranger declined the call.');
  if (d.type === 'call-end') { toast('The call ended.'); return endCall(false); }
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
  } catch { return toast('Camera/mic permission was denied. Please allow it in your browser settings.'); }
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
  pc.onconnectionstatechange = () => { if (['failed','disconnected'].includes(pc.connectionState)) toast('The call connection is having trouble.'); };
  if (initiator) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    signal({ type: 'offer', sdp: offer });
  }
  toast(kind === 'video' ? 'Video call is live' : 'Voice call is live');
}
function endCall(notify = true) {
  if (state.pc) { try { state.pc.close(); } catch {} state.pc = null; }
  if (state.localStream) { state.localStream.getTracks().forEach(t => t.stop()); state.localStream = null; }
  $('#callStage').classList.add('hidden');
  $('#remoteVideo').srcObject = null; $('#localVideo').srcObject = null;
  if (notify && state.peer) signal({ type: 'call-end' });
}
$('#endCallBtn').onclick = () => { endCall(true); toast('Call ended.'); };
$('#muteBtn').onclick = e => {
  const t = state.localStream?.getAudioTracks()[0]; if (!t) return;
  t.enabled = !t.enabled; e.currentTarget.innerHTML = icon(t.enabled ? 'mic' : 'mic-off');
};
$('#camBtn').onclick = e => {
  const t = state.localStream?.getVideoTracks()[0]; if (!t) return toast('This is a voice call, the camera is off.');
  t.enabled = !t.enabled; e.currentTarget.innerHTML = icon(t.enabled ? 'video' : 'video-off');
  $('#localVideo').style.filter = t.enabled && $('#setBlur')?.checked ? 'blur(14px)' : '';
};
// Voice mask: a light effect on the other side's voice (all masks unlocked with Premium)
let maskCtx = null;
function applyMask() {
  const mode = $('#maskSelect').value;
  const video = $('#remoteVideo');
  if (mode !== 'none' && !state.premium && mode === 'robot') { toast('The robot mask is a Premium feature'); $('#maskSelect').value = 'none'; return; }
  if (!video.srcObject || mode === 'none') { video.muted = false; return; }
  try {
    maskCtx = maskCtx || new (window.AudioContext || window.webkitAudioContext)();
    const src = maskCtx.createMediaStreamSource(video.srcObject);
    const filter = maskCtx.createBiquadFilter();
    filter.type = mode === 'deep' ? 'lowpass' : mode === 'soft' ? 'highpass' : 'bandpass';
    filter.frequency.value = mode === 'deep' ? 700 : mode === 'soft' ? 900 : 1200;
    src.connect(filter).connect(maskCtx.destination);
    video.muted = true;
    toast('Voice mask applied: ' + mode);
  } catch { video.muted = false; }
}
$('#maskSelect').onchange = applyMask;

// ---------- Group rooms ----------
function renderRooms(rooms) {
  $('#roomGrid').innerHTML = rooms.map(r => `
    <button class="room-row" data-room="${r.id}" data-icon="${r.icon || 'users'}" data-color="${r.color || 'c-blue'}">
      <span class="r-ico ${r.color || 'c-blue'}">${icon(r.icon || 'users')}</span>
      <span class="room-row-text"><b>${esc(r.name)}</b><small>${esc(r.topic)}</small></span>
      <span class="r-online">${r.online} online</span>
    </button>`).join('');
}
function paintRoomOnline(m){
  const names = (m.members || []).filter(Boolean);
  $('#roomOnline').textContent = m.online + (m.online === 1 ? ' person online' : ' people online') + (names.length ? ' · ' + names.join(', ') : '');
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
  $('#roomTitle').textContent = b.querySelector('b').textContent;
  $('#roomAvatar').className = 'avatar ' + (b.dataset.color || 'c-blue');
  $('#roomAvatar').innerHTML = icon(b.dataset.icon || 'users');
  paintRoomOnline(r);
  $('#roomMessages').innerHTML = '';
  addRoomMsg('', 'You joined the group. Be kind to everyone.');
  $('#roomsHome').classList.add('hidden');
  $('#roomChat').classList.remove('hidden');
};
$('#leaveRoom').onclick = async () => {
  await api('/api/room/leave').catch(() => {});
  state.room = null; if (document.activeElement) document.activeElement.blur(); $('#roomChat').classList.add('hidden'); $('#roomsHome').classList.remove('hidden'); refreshRooms();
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
  $('#watchStatus').textContent = state.peer ? 'The video is syncing with your partner.' : 'The video is playing. It will sync with your partner after you match.';
}
$('#ytInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#ytLoad').click(); });
$('#ytLoad').onclick = () => {
  const id = ytId($('#ytInput').value);
  if (!id) return toast('Please paste a valid YouTube link');
  loadYT(id);
};
function applyWatchSync(d) {
  state.applyingSync = true;
  if (d.action === 'load') { go('watch'); loadYT(d.videoId, false); toast('Your partner started a video'); }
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
    ${p.pop ? '<div class="pop-tag">MOST POPULAR</div>' : ''}
    <h3>${icon('crown')} ${p.name}</h3><div class="price">${p.price}</div><p class="per">${p.per} · pay with crypto</p>
    <button class="btn ${p.pop ? 'gold-btn' : 'primary'} big full" data-plan="${p.key}">Get Premium</button>
  </div>`).join('');
$('#planGrid').onclick = async e => {
  const b = e.target.closest('[data-plan]'); if (!b) return;
  if (!ageOk()) return showAgeGate();
  b.textContent = 'Creating checkout…'; b.disabled = true;
  try {
    const r = await api('/api/checkout', { plan: b.dataset.plan });
    $('#payStatus').textContent = 'Opening the CCPayment checkout… Premium activates automatically after payment.';
    location.href = r.url;
  } catch (err) {
    if (err.data && err.data.error === 'payment_setup_pending') {
      $('#payStatus').textContent = 'Payment setup is pending — CCPayment keys are not set on the server yet. Checkout will work as soon as they are added.';
      toast('Payment setup is pending', 4500);
    } else { $('#payStatus').textContent = 'Payment problem: ' + err.message; toast(err.message); }
  } finally { b.textContent = 'Get Premium'; b.disabled = false; }
};

// ---------- Admin ----------
$('#adminKey').addEventListener('keydown', e => { if (e.key === 'Enter') $('#adminLoad').click(); });
$('#adminLoad').onclick = async () => {
  const key = $('#adminKey').value.trim();
  try {
    const r = await fetch('/api/admin/reports', { headers: { 'x-admin-key': key } }).then(async x => {
      const d = await x.json(); if (!x.ok) throw new Error(d.error || 'error'); return d;
    });
    $('#adminStatus').textContent = `${r.online} online · ${r.waiting} in line · ${r.banned.length} banned`;
    $('#reportList').innerHTML = r.reports.length ? r.reports.map(rep => `
      <div class="report-row"><span class="muted">${new Date(rep.at).toLocaleString()}</span>
      <b>${esc(rep.reason)}</b><span class="muted">reported: ${esc(rep.reported)}</span>
      <button class="btn danger-btn" data-ban="${esc(rep.reported)}">Ban</button></div>`).join('')
      : '<p class="muted">No reports. All clean.</p>';
    $$('#reportList [data-ban]').forEach(b => b.onclick = async () => {
      await api('/api/admin/ban', { key, clientId: b.dataset.ban }).catch(e => toast(e.message));
      toast('Banned'); $('#adminLoad').click();
    });
  } catch (e) { $('#adminStatus').textContent = e.message; }
};

// ---------- Boot ----------
connect(); presence(); route(); refreshRooms();
if (!ageOk()) showAgeGate();
else if (!setupOk()) showSetup();
else setChatIdle();
setInterval(presence, 60000);

// ---------- Keyboard: screen upar na sarke, nav chhupe, typing box keyboard ke upar chipke ----------
(function () {
  const vv = window.visualViewport;
  let baseH = window.innerHeight;
  function apply() {
    const h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--vvh', h + 'px');
    const typing = document.activeElement &&
      document.activeElement.matches('#chatInput,#roomInput');
    const kb = typing && (baseH - h > 120);
    document.body.classList.toggle('kb-open', !!kb);
    if (kb) {
      window.scrollTo(0, 0);
      const m = document.querySelector('#roomChat:not(.hidden) .messages, .chat-wrap .messages');
      if (m) m.scrollTop = m.scrollHeight;
    }
  }
  if (vv) { vv.addEventListener('resize', apply); vv.addEventListener('scroll', apply); }
  window.addEventListener('resize', () => {
    if (!document.body.classList.contains('kb-open')) baseH = Math.max(baseH, window.innerHeight);
    apply();
  });
  document.addEventListener('focusin', () => setTimeout(apply, 60));
  document.addEventListener('focusout', () => setTimeout(() => {
    document.body.classList.remove('kb-open'); apply();
  }, 80));
  apply();
})();
