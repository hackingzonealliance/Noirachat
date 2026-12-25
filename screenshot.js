// CDP se screenshot: node screenshot.js  (server chalu hona chahiye :4173 par)
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const CHROME = process.env.CHROME || (process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const BASE = process.env.BASE || 'http://localhost:4173';
const OUT = path.join(__dirname, 'ui-check');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9333',
    '--remote-debugging-address=127.0.0.1', '--user-data-dir=/tmp/noir-chrome-' + Date.now(),
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch('http://127.0.0.1:9333/json/version'); if (r.ok) break; } catch {}
    await sleep(500);
  }
  async function newTab(url) {
    const t = await fetch('http://127.0.0.1:9333/json/new?' + encodeURIComponent(url), { method: 'PUT' }).then(r => r.json());
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    let id = 0; const pending = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
    const call = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    await call('Page.enable'); await call('Runtime.enable');
    const ev = async expr => (await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }))?.result?.value;
    const shot = async (name, w, h, mobile) => {
      await call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: !!mobile });
      await sleep(650);
      const r = await call('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
      console.log('shot', name);
    };
    const goto = async hash => { await ev(`location.hash='${hash}'`); await sleep(700); };
    return { call, ev, shot, goto, ws };
  }

  const a = await newTab(BASE + '/');
  await sleep(1200);
  await a.shot('age-gate-390.png', 390, 844, true);
  await a.ev(`localStorage.setItem('nc_ageVerified','true');localStorage.setItem('nc_nick','"Cybrion"');localStorage.setItem('nc_theme','"dark"');location.reload()`);
  await sleep(1400);
  await a.shot('home-dark-390.png', 390, 844, true);
  await a.shot('home-dark-1280.png', 1280, 900, false);
  await a.goto('#/rooms'); await a.shot('rooms-dark-390.png', 390, 844, true);
  await a.goto('#/premium'); await a.shot('premium-dark-390.png', 390, 844, true);
  await a.shot('premium-dark-1280.png', 1280, 900, false);
  await a.goto('#/watch'); await a.shot('watch-dark-390.png', 390, 844, true);
  await a.goto('#/profile'); await a.shot('profile-dark-390.png', 390, 844, true);
  await a.goto('#/admin'); await a.shot('admin-dark-390.png', 390, 844, true);

  // Light theme
  await a.ev(`document.documentElement.dataset.theme='light'`);
  await a.goto('#/home'); await a.shot('home-light-390.png', 390, 844, true);
  await a.shot('home-light-1280.png', 1280, 900, false);
  await a.ev(`document.documentElement.dataset.theme='dark'`);

  // Dusra tab = dusra user, asal match + chat screenshot
  // (ek hi browser me localStorage shared hai, isliye dono ki id alag-alag set karke reload)
  const aId = await a.ev(`localStorage.getItem('nc_id')`);
  const b = await newTab(BASE + '/');
  await sleep(1000);
  await b.ev(`localStorage.setItem('nc_ageVerified','true');localStorage.setItem('nc_nick','"Meera"');localStorage.setItem('nc_id','"tab-meera-1"');location.reload()`);
  await sleep(1300);
  await a.ev(`localStorage.setItem('nc_id', ${JSON.stringify(aId)});localStorage.setItem('nc_nick','"Cybrion"');location.reload()`);
  await sleep(1400);
  await a.goto('#/home');
  await a.ev(`document.querySelector('#findBtn').click()`);
  await sleep(600);
  await a.shot('searching-dark-390.png', 390, 844, true);
  await b.call('Page.bringToFront');
  console.log('B hash/online:', await b.ev(`location.hash + ' online=' + document.querySelector('#onlineCount').textContent + ' gate=' + !document.querySelector('#ageGate').classList.contains('hidden')`));
  await b.ev(`document.querySelector('#findBtn').click()`);
  await a.call('Page.bringToFront');
  await sleep(2500);
  console.log('A hash:', await a.ev(`location.hash`), 'B hash:', await b.ev(`location.hash`));
  await a.call('Page.bringToFront');
  await b.ev(`document.querySelector('#chatInput').value='Hii! Anime pasand hai tumhe? 😄';document.querySelector('#sendBtn').click()`);
  await sleep(500);
  await a.ev(`document.querySelector('#chatInput').value='Haa bilkul! Manhwa bhi padhta hu';document.querySelector('#sendBtn').click()`);
  await sleep(400);
  await a.ev(`document.querySelector('#questionBtn').click()`);
  await sleep(600);
  await a.shot('chat-dark-390.png', 390, 844, true);
  await a.shot('chat-dark-1280.png', 1280, 900, false);
  const peer = await a.ev(`document.querySelector('#peerName').textContent`);
  console.log('chat peer dikha:', peer);
  chrome.kill();
  console.log('HO GAYA — screenshots', OUT);
}
main().catch(e => { console.error(e); process.exit(1); });
