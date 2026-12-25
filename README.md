# NoirChat — Random Chat, Next Level (18+)

Text + voice + video random chat. Interest, language aur mood match. Group rooms,
watch-together, voice mask, dost list, premium (CCPayment). **AI bilkul nahi** —
sawaal taiyaar list se aate hain. Halki site: zero dependency, sirf Node.js.

## Chalana

```bash
node server.js          # http://localhost:4173
node test-two-tab.js    # do user match + chat test (server chalu rakho)
node screenshot.js      # ui-check/ me screenshots (server chalu rakho)
```

## Kya-kya hai

- **Flow:** Age gate (18+ Yes/No, DOB nahi) → username (khud likho ya dice se random) + gender → Continue dabate hi seedha main chatting page, match search shuru. Lambi landing nahi hai. Rooms/Watch/Premium/Profile nav se milte hain.
- **Matchmaking:** mode (text/voice/video) + language + mood + interests; queue wala asal logic.
- **Chat:** real-time (SSE), typing indicator, sawaal button, dost add, report/block ek tap, Next.
- **Voice/Video:** WebRTC asal code — dono ki haa ke baad hi khulta hai, mute/camera band,
  voice mask, blur option, recording/screenshot chetaavni.
- **Group rooms:** 6 topic rooms, room chat, online count.
- **Watch Together:** YouTube link, play/pause/seek dost ke saath sync.
- **Premium:** Weekly $4.99 / Monthly $9.99 / Yearly $49.99 — CCPayment hosted checkout.
  Gender/sheher filter, HD video, robot mask premium gate me hain.
- **Admin:** `/#/admin` — reports list + ban (ADMIN_KEY chahiye).
- **UI:** cool white theme (reference style: halka neela-safed, bada bold font, neela button gehri kinari ke saath, safed gol card), saara text English, emoji ki jagah SVG icon, mobile bottom nav, desktop top nav.

## CCPayment keys kahan daalni hain

Render dashboard → service → Environment me ye daalo (`.env.example` dekho):

| Variable | Kya hai |
|---|---|
| `CCPAYMENT_APP_ID` | console.ccpayment.com se App ID |
| `CCPAYMENT_APP_SECRET` | App Secret (server par hi rehta hai, browser me kabhi nahi) |
| `CCPAYMENT_WEBHOOK_SECRET` | Webhook signature jaanch ke liye |
| `SITE_URL` | Site ka public URL, jaise `https://noirchat.onrender.com` |
| `ADMIN_KEY` | Khud ka rakha hua admin password |

CCPayment dashboard me webhook URL set karo: `https://TUMHARA-DOMAIN/api/ccpayment/webhook`

Bina keys ke site poori chalti hai, bas Premium checkout par saaf
"payment setup pending" dikhta hai — nakli success kabhi nahi.

## Render par host — GitHub se auto deploy

**Rule (Cybrion, 2026-12-25): abse har change GitHub par push hoga, Render wahi se
auto deploy karega.** Repo: https://github.com/hackingzonealliance/Noirachat
Render service `noirchat` (https://noirchat.onrender.com) isi repo ki `main`
branch se judi hai, auto-deploy ON hai. Secret/env/keys kabhi repo me mat daalo —
vo sirf Render Environment me rehte hain.

Nayi Web Service banana ho to (BuildxClone/Bot Crush wali service ko haath mat lagana):

- Runtime: Node · Build command: *(khaali)* · Start command: `node server.js`
- `PORT` Render khud deta hai. Upar wale env variables daal do.
- Free tier par site so jaati hai (pehla khulna dheema) aur ek hi instance chalta hai —
  matchmaking/rooms memory me hain, isliye abhi **1 instance** hi rakho.
  Zyada users aayein to Redis + database wala version banana hoga.

## Aage ke kadam (Cybrion ke tap)

1. CCPayment account + keys (upar wale env).
2. Apna domain jodo, `SITE_URL` update karo.
3. `ADMIN_KEY` set karke reports dekhna shuru karo.
4. Asli age-verification service (abhi sirf 18+ Yes/No self-confirm hai) — 18+ site ke liye zaroori.
5. Terms/Privacy page aur kanooni salah — khaas karke India ke rules par.
