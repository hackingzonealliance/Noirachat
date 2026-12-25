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
  async function newTab(url, port = 9333) {
    const t = await fetch(`http://127.0.0.1:${port}/json/new?` + encodeURIComponent(url), { method: 'PUT' }).then(r => r.json());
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
  await a.shot('char3d-age-gate-390.png', 390, 844, true);
  await a.ev(`document.querySelector('#ageEnter').click()`);
  await sleep(600);
  console.log('setup visible:', await a.ev(`!document.querySelector('#setupGate').classList.contains('hidden') + ' name=' + document.querySelector('#setupName').value`));
  await a.shot('char3d-setup-390.png', 390, 844, true);
  await a.shot('char3d-setup-1280.png', 1280, 900, false);
  await a.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await a.ev(`document.querySelector('#randomNameBtn').click()`);
  await sleep(300);
  console.log('random name:', await a.ev(`document.querySelector('#setupName').value`));
  await a.ev(`document.querySelector('#setupName').value='Cybrion';document.querySelector('#genderRow [data-gender="male"]').click();document.querySelector('#continueBtn').click()`);
  await sleep(900);
  console.log('A after continue hash:', await a.ev(`location.hash`), 'head:', await a.ev(`document.querySelector('#peerName').textContent`));
  await a.shot('char3d-searching-390.png', 390, 844, true);

  const aId = await a.ev(`localStorage.getItem('nc_id')`);
  // Dusra user = dusra Chrome (alag profile), warna shared localStorage/SSE takrata hai
  const chrome2 = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9334',
    '--remote-debugging-address=127.0.0.1', '--user-data-dir=/tmp/noir-chrome2-' + Date.now(),
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) { try { const r = await fetch('http://127.0.0.1:9334/json/version'); if (r.ok) break; } catch {} await sleep(500); }
  const b = await newTab(BASE + '/', 9334);
  await sleep(1500);
  console.log('B id/gate:', await b.ev(`localStorage.getItem('nc_id') + ' gate=' + !document.querySelector('#ageGate').classList.contains('hidden') + ' online=' + document.querySelector('#onlineCount').textContent`));
  await b.ev(`document.querySelector('#ageEnter').click()`);
  await sleep(500);
  await b.ev(`document.querySelector('#setupName').value='Meera';document.querySelector('#genderRow [data-gender="female"]').click();document.querySelector('#continueBtn').click()`);
  await sleep(1200);
  console.log('B after continue:', await b.ev(`document.querySelector('#peerName').textContent + ' setupHidden=' + document.querySelector('#setupGate').classList.contains('hidden') + ' toast=' + document.querySelector('#toast').textContent + ' nick=' + localStorage.getItem('nc_nick') + ' gender=' + localStorage.getItem('nc_gender')`));
  await a.call('Page.bringToFront');
  await sleep(2800);
  console.log('A hash:', await a.ev(`location.hash`), 'B hash:', await b.ev(`location.hash`),
    'A peer:', await a.ev(`document.querySelector('#peerName').textContent + ' | ' + document.querySelector('#peerMeta').textContent`));
  await b.ev(`document.querySelector('#chatInput').value='Hi! Do you like anime?';document.querySelector('#sendBtn').click()`);
  await sleep(500);
  await a.ev(`document.querySelector('#chatInput').value='Yes! I read manhwa too.';document.querySelector('#sendBtn').click()`);
  await sleep(400);
  await a.ev(`document.querySelector('#questionBtn').click()`);
  await sleep(600);
  await a.shot('char3d-chat-390.png', 390, 844, true);
  await a.shot('char3d-chat-1280.png', 1280, 900, false);
  await a.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await a.goto('#/rooms'); await a.shot('char3d-rooms-390.png', 390, 844, true);
  await a.ev(`document.querySelector('[data-room="anime"]').click()`);
  await sleep(700);
  await b.ev(`location.hash='#/rooms'`);
  await sleep(500);
  await b.ev(`document.querySelector('[data-room="anime"]').click()`);
  await sleep(700);
  await b.ev(`document.querySelector('#roomInput').value='Hi everyone! New episode dekha?';document.querySelector('#roomSend').click()`);
  await sleep(500);
  await a.ev(`document.querySelector('#roomInput').value='Yes! Ending was crazy.';document.querySelector('#roomSend').click()`);
  await sleep(600);
  console.log('group head:', await a.ev(`document.querySelector('#roomTitle').textContent + ' | ' + document.querySelector('#roomOnline').textContent + ' | msgs=' + document.querySelectorAll('#roomMessages .msg').length`));
  await a.shot('char3d-group-390.png', 390, 844, true);
  await a.shot('char3d-group-1280.png', 1280, 900, false);
  await a.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await a.ev(`document.querySelector('#leaveRoom').click()`);
  await sleep(500);
  await a.goto('#/premium'); await a.shot('char3d-premium-390.png', 390, 844, true);
  await a.goto('#/profile'); await a.shot('char3d-profile-390.png', 390, 844, true);
  await a.goto('#/watch'); await a.shot('char3d-watch-390.png', 390, 844, true);
  await a.goto('#/premium'); await a.shot('char3d-premium-1280.png', 1280, 900, false);
  await a.goto('#/rooms'); await a.shot('char3d-rooms-1280.png', 1280, 900, false);
  await a.goto('#/home');
  const peer = await a.ev(`document.querySelector('#peerName').textContent`);
  console.log('chat peer:', peer);
  chrome.kill(); chrome2.kill();
  console.log('DONE — screenshots', OUT);
}
main().catch(e => { console.error(e); process.exit(1); });
