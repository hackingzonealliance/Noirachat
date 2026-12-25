# Omegle 2.0

Omegle 2.0 is a modern anonymous one-to-one chat application for spontaneous conversations with strangers. It supports both text and peer-to-peer video chat, interest-aware matchmaking, live presence information, and instant skip or disconnect controls.

The project recreates the core random-chat experience with a responsive interface and a single server-authoritative matchmaking system.

## Features

- Anonymous one-to-one text and video conversations
- Separate matchmaking queues for text and video users
- Optional interest-based matching
- Instant search, cancel, skip, end, and reconnect flows
- WebRTC video and audio communication
- Socket.IO signaling and text-message delivery
- ICE candidate queuing for reliable WebRTC negotiation
- Camera, microphone, and mobile camera-switch controls
- Live typing indicators and partner media status
- Live online, waiting, and active-conversation statistics
- Local camera preview and connection feedback
- Responsive layouts for desktop, tablet, and mobile
- Accessible controls, keyboard messaging, and reduced-motion support
- Server-side session validation and message rate limiting
- No account, profile, or persistent conversation history

## Technology

- Node.js
- Express
- EJS
- Socket.IO
- WebRTC
- HTML, CSS, and browser JavaScript

MongoDB is not required. Matchmaking and active sessions are intentionally held in memory by the running Node.js server.

## Getting Started

### Requirements

- Node.js 18 or newer
- npm
- A modern browser with WebRTC support

### Installation

```bash
npm install
```

### Start the application

```bash
npm start
```

Open:

```text
http://localhost:8080
```

For automatic restarts during development:

```bash
npm run dev
```

## Environment Configuration

Create a `.env` file based on `.env.example`.

```env
PORT=8080
NODE_ENV=development
TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
TURN_USERNAME=replace-me
TURN_CREDENTIAL=replace-me
```

The TURN settings are optional for local development but strongly recommended in production. STUN-only WebRTC connections can fail when users are behind restrictive NATs, corporate networks, or firewalls.

Camera and microphone access require either:

- `localhost` during development, or
- HTTPS in production.

## How Matchmaking Works

1. A user chooses text or video chat and optionally enters interests.
2. The browser joins the corresponding Socket.IO matchmaking queue.
3. The server selects another available user in the same chat mode.
4. Shared interests are preferred when possible.
5. The server creates a private conversation session.
6. Text messages are safely relayed through Socket.IO.
7. Video users exchange WebRTC offers, answers, and ICE candidates through the validated session.
8. Skipping or disconnecting destroys the old session and cleans up both users.

The server—not the browser—is responsible for deciding who is paired and where signaling messages are sent. This prevents self-matching, stale sessions, and unauthorized cross-session signaling.

## Project Structure

```text
Omegle-2.0/
├── app.js                       # Express and Socket.IO application
├── server.js                    # Backwards-compatible server entry
├── Assets/
│   ├── css/
│   │   └── app.css              # Responsive application design
│   ├── img/
│   └── js/
│       ├── home.js              # Landing page and interests
│       └── chat.js              # Chat, media, and WebRTC client
├── Server/
│   ├── routes/router.js         # Page routes
│   └── services/render.js       # EJS rendering
├── views/
│   ├── home.ejs
│   ├── chat.ejs
│   ├── index.ejs
│   ├── text_chat.ejs
│   └── video_chat.ejs
├── test/
│   └── realtime.test.js         # Two-client integration tests
├── .env.example
└── package.json
```

## Validation

Check the server and browser scripts:

```bash
npm run build
```

Run the real-time integration tests:

```bash
npm test
```

The tests create multiple Socket.IO clients and verify:

- Compatible users are paired
- Text and video queues remain separate
- Interests are matched correctly
- WebRTC signaling is relayed only within a session
- Text messages reach the correct stranger
- Skip and disconnect flows clean up sessions

## Production Deployment

Omegle 2.0 requires a persistent Node.js host with WebSocket support. Configure the host to:

- Run `npm start`
- Forward WebSocket upgrade requests
- Use HTTPS
- Provide TURN credentials
- Use sticky sessions or a shared Socket.IO adapter when running multiple instances

The current in-memory queue is designed for one server process. Horizontal scaling requires a shared adapter such as Redis and shared session coordination.

## Privacy and Safety

The application does not store messages or create public profiles. Conversations are anonymous, but anonymity does not guarantee that another person is trustworthy.

Users should:

- Be at least 18 years old
- Never share passwords, addresses, financial information, or other sensitive details
- Leave immediately when a conversation feels unsafe
- Avoid moving conversations to other platforms under pressure

For a public deployment, add active moderation, reporting, abuse prevention, rate limits, legal policies, and appropriate content-safety systems before accepting real users.

## License

This project is an independent educational rebuild of an anonymous random-chat concept. Review the project license and applicable local laws before public or commercial deployment.
