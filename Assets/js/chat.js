(() => {
  "use strict";

  const mode = document.body.dataset.mode === "video" ? "video" : "text";
  const interests = readInterests();
  const socket = io({ transports: ["websocket", "polling"] });

  const ui = {
    status: document.getElementById("sessionStatus"),
    statusText: document.getElementById("sessionStatusText"),
    primary: document.getElementById("primaryAction"),
    primaryLabel: document.getElementById("primaryActionLabel"),
    end: document.getElementById("endAction"),
    hint: document.getElementById("actionHint"),
    heading: document.getElementById("chatHeading"),
    messages: document.getElementById("messageList"),
    welcome: document.getElementById("welcomeMessage"),
    form: document.getElementById("messageForm"),
    input: document.getElementById("messageInput"),
    send: document.getElementById("sendMessage"),
    typing: document.getElementById("typingIndicator"),
    onlineCounts: [...document.querySelectorAll("[data-online-count]")],
    toastRegion: document.getElementById("toastRegion"),
    safetyButton: document.getElementById("safetyButton"),
    safetyDialog: document.getElementById("safetyDialog"),
    remoteVideo: document.getElementById("remoteVideo"),
    localVideo: document.getElementById("localVideo"),
    remotePlaceholder: document.getElementById("remotePlaceholder"),
    placeholderTitle: document.getElementById("placeholderTitle"),
    placeholderText: document.getElementById("placeholderText"),
    localEmpty: document.getElementById("localEmpty"),
    mic: document.getElementById("toggleMic"),
    camera: document.getElementById("toggleCamera"),
    flip: document.getElementById("flipCamera"),
    partnerMedia: document.getElementById("partnerMediaState"),
    videoBadge: document.querySelector(".video-badge"),
    interestSummary: document.getElementById("interestSummary"),
  };

  let state = "idle";
  let sessionId = null;
  let role = null;
  let localStream = null;
  let peerConnection = null;
  let pendingCandidates = [];
  let typingTimer = null;
  let disconnectTimer = null;
  let facingMode = "user";
  let iceRestartAttempted = false;
  let rtcConfigPromise = null;

  function readInterests() {
    try {
      const stored = JSON.parse(sessionStorage.getItem("omegle-interests") || "[]");
      if (!Array.isArray(stored)) return [];
      return stored
        .map((item) => String(item).trim().slice(0, 28))
        .filter(Boolean)
        .slice(0, 5);
    } catch {
      return [];
    }
  }

  function showInterests() {
    if (!ui.interestSummary) return;
    ui.interestSummary.replaceChildren();
    const values = interests.length ? interests : ["Open to anything"];
    values.forEach((interest) => {
      const chip = document.createElement("span");
      chip.textContent = interest;
      ui.interestSummary.append(chip);
    });
  }

  function setState(nextState, message = "") {
    state = nextState;
    ui.status.dataset.state = nextState;
    ui.primary.disabled = nextState === "preparing" || !socket.connected;

    const labels = {
      idle: mode === "video" ? "Start video chat" : "Find a stranger",
      preparing: "Opening camera…",
      searching: "Cancel search",
      connecting: "Next stranger",
      connected: "Next stranger",
      ended: "New conversation",
      error: "Try again",
    };

    const statusLabels = {
      idle: "Ready when you are",
      preparing: "Preparing your camera",
      searching: "Looking for a stranger",
      connecting: "Making a secure connection",
      connected: "You’re connected",
      ended: "Conversation ended",
      error: "Something went wrong",
    };

    ui.primaryLabel.textContent = labels[nextState] || labels.idle;
    ui.statusText.textContent = message || statusLabels[nextState] || statusLabels.idle;
    ui.end.hidden = nextState !== "connected" && nextState !== "connecting";
    ui.input.disabled = nextState !== "connected";
    ui.send.disabled = nextState !== "connected";
    ui.input.placeholder = nextState === "connected" ? "Type a message…" : "Start a chat to send messages";

    if (ui.remotePlaceholder) {
      ui.remotePlaceholder.classList.toggle("searching", nextState === "searching" || nextState === "connecting");
      if (nextState === "searching") {
        ui.placeholderTitle.textContent = "Finding someone new…";
        ui.placeholderText.textContent = "This usually only takes a moment.";
      } else if (nextState === "connecting") {
        ui.placeholderTitle.textContent = "Stranger found";
        ui.placeholderText.textContent = "Creating a private peer-to-peer connection.";
      } else if (nextState === "ended") {
        ui.placeholderTitle.textContent = "The conversation ended";
        ui.placeholderText.textContent = "Ready to meet someone else?";
      } else if (nextState === "error") {
        ui.placeholderTitle.textContent = "We couldn’t connect";
        ui.placeholderText.textContent = message || "Check your permissions and try again.";
      } else if (nextState === "idle") {
        ui.placeholderTitle.textContent = "Your next conversation starts here";
        ui.placeholderText.textContent = "Turn on your camera, then we’ll find someone new.";
      }
    }
  }

  function toast(message) {
    const element = document.createElement("div");
    element.className = "toast";
    element.textContent = message;
    ui.toastRegion.append(element);
    window.setTimeout(() => element.remove(), 3400);
  }

  function clearWelcome() {
    if (ui.welcome?.isConnected) ui.welcome.remove();
  }

  function appendSystem(message, strong = "") {
    clearWelcome();
    const element = document.createElement("div");
    element.className = "system-message";
    if (strong) {
      const bold = document.createElement("strong");
      bold.textContent = strong;
      element.append(bold, document.createElement("br"));
    }
    element.append(document.createTextNode(message));
    ui.messages.append(element);
    scrollMessages();
  }

  function appendMessage(message, mine, sentAt = Date.now()) {
    clearWelcome();
    const row = document.createElement("div");
    row.className = `message-row${mine ? " mine" : ""}`;

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";
    bubble.textContent = message;

    const time = document.createElement("span");
    time.className = "message-time";
    time.textContent = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(sentAt);

    row.append(bubble, time);
    ui.messages.append(row);
    scrollMessages();
  }

  function scrollMessages() {
    requestAnimationFrame(() => {
      ui.messages.scrollTop = ui.messages.scrollHeight;
    });
  }

  function resetMessages() {
    ui.messages.replaceChildren();
    ui.typing.hidden = true;
  }

  async function getRtcConfig() {
    if (!rtcConfigPromise) {
      rtcConfigPromise = fetch("/api/config", { cache: "no-store" })
        .then((response) => {
          if (!response.ok) throw new Error("Unable to load connection settings");
          return response.json();
        })
        .then((data) => ({ iceServers: data.iceServers || [] }))
        .catch(() => ({
          iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        }));
    }
    return rtcConfigPromise;
  }

  async function ensureLocalMedia() {
    if (mode !== "video") return true;
    if (localStream?.getTracks().some((track) => track.readyState === "live")) return true;

    if (!navigator.mediaDevices?.getUserMedia) {
      setState("error", "Camera access requires HTTPS or localhost");
      toast("Open this site over HTTPS or localhost to use video.");
      return false;
    }

    setState("preparing");
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      ui.localVideo.srcObject = localStream;
      ui.localEmpty.classList.add("hidden");
      ui.mic.disabled = false;
      ui.camera.disabled = false;
      ui.flip.disabled = false;
      return true;
    } catch (error) {
      const denied = error?.name === "NotAllowedError";
      setState("error", denied ? "Camera or microphone permission was denied" : "Camera or microphone is unavailable");
      toast(denied ? "Allow camera and microphone access in your browser, then try again." : "Another app may be using your camera.");
      return false;
    }
  }

  function stopRemoteMedia() {
    if (!ui.remoteVideo) return;
    const stream = ui.remoteVideo.srcObject;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    ui.remoteVideo.srcObject = null;
    ui.remotePlaceholder.classList.remove("hidden");
    ui.videoBadge?.classList.remove("active");
    if (ui.partnerMedia) ui.partnerMedia.hidden = true;
  }

  function closePeer() {
    window.clearTimeout(disconnectTimer);
    disconnectTimer = null;
    if (peerConnection) {
      peerConnection.ontrack = null;
      peerConnection.onicecandidate = null;
      peerConnection.onconnectionstatechange = null;
      peerConnection.close();
      peerConnection = null;
    }
    pendingCandidates = [];
    stopRemoteMedia();
  }

  async function flushCandidates() {
    if (!peerConnection?.remoteDescription) return;
    const candidates = pendingCandidates;
    pendingCandidates = [];
    for (const candidate of candidates) {
      try {
        await peerConnection.addIceCandidate(candidate);
      } catch (error) {
        console.warn("ICE candidate rejected", error);
      }
    }
  }

  async function createPeer() {
    closePeer();
    const config = await getRtcConfig();
    const connection = new RTCPeerConnection(config);
    peerConnection = connection;

    localStream.getTracks().forEach((track) => connection.addTrack(track, localStream));

    connection.ontrack = (event) => {
      if (connection !== peerConnection || !event.streams[0]) return;
      ui.remoteVideo.srcObject = event.streams[0];
      ui.remotePlaceholder.classList.add("hidden");
      ui.videoBadge?.classList.add("active");
      ui.remoteVideo.play().catch(() => {});
    };

    connection.onicecandidate = (event) => {
      if (!event.candidate || !sessionId || connection !== peerConnection) return;
      socket.emit("signal", {
        sessionId,
        type: "candidate",
        payload: event.candidate,
      });
    };

    connection.onconnectionstatechange = () => {
      if (connection !== peerConnection) return;
      const connectionState = connection.connectionState;

      if (connectionState === "connected") {
        window.clearTimeout(disconnectTimer);
        setState("connected");
        ui.heading.textContent = "You’re talking to a stranger";
        socket.emit("rtc-connected", { sessionId });
        appendSystem("Video and audio are now connected.", "You’re live");
      }

      if (connectionState === "disconnected") {
        window.clearTimeout(disconnectTimer);
        disconnectTimer = window.setTimeout(() => {
          if (peerConnection?.connectionState === "disconnected") handleRtcFailure();
        }, 5000);
      }

      if (connectionState === "failed") handleRtcFailure();
    };

    connection.oniceconnectionstatechange = () => {
      if (
        connection === peerConnection &&
        connection.iceConnectionState === "failed" &&
        role === "initiator" &&
        !iceRestartAttempted
      ) {
        iceRestartAttempted = true;
        makeOffer(true);
      }
    };
  }

  async function makeOffer(iceRestart = false) {
    if (!peerConnection || !sessionId) return;
    try {
      const offer = await peerConnection.createOffer({ iceRestart });
      await peerConnection.setLocalDescription(offer);
      socket.emit("signal", {
        sessionId,
        type: "offer",
        payload: peerConnection.localDescription,
      });
    } catch (error) {
      console.error("Offer failed", error);
      handleRtcFailure();
    }
  }

  async function handleSignal(data) {
    if (!sessionId || data.sessionId !== sessionId || mode !== "video") return;

    try {
      if (data.type === "candidate") {
        if (peerConnection?.remoteDescription) {
          await peerConnection.addIceCandidate(data.payload);
        } else {
          pendingCandidates.push(data.payload);
        }
        return;
      }

      if (data.type === "offer") {
        if (!peerConnection) await createPeer();
        await peerConnection.setRemoteDescription(data.payload);
        await flushCandidates();
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        socket.emit("signal", {
          sessionId,
          type: "answer",
          payload: peerConnection.localDescription,
        });
        return;
      }

      if (data.type === "answer" && peerConnection) {
        await peerConnection.setRemoteDescription(data.payload);
        await flushCandidates();
      }
    } catch (error) {
      console.error("Signaling failed", error);
      handleRtcFailure();
    }
  }

  function handleRtcFailure() {
    if (!sessionId) return;
    appendSystem("The peer-to-peer connection could not be established.");
    socket.emit("leave-session");
    cleanupSession(false);
    setState("error", "Video connection failed — try another stranger");
  }

  async function startSearch() {
    if (!socket.connected) {
      toast("Reconnecting to the server…");
      return;
    }

    if (!(await ensureLocalMedia())) return;
    cleanupSession(false);
    resetMessages();
    appendSystem("Looking for someone available…");
    setState("searching");
    socket.emit("find-match", { mode, interests });
  }

  function cancelSearch() {
    socket.emit("cancel-search");
    resetMessages();
    appendSystem("Search cancelled. Start again whenever you’re ready.");
    setState("idle");
  }

  function skipPartner() {
    if (!sessionId) {
      startSearch();
      return;
    }
    appendSystem("Finding your next conversation…");
    closePeer();
    sessionId = null;
    role = null;
    setState("searching");
    socket.emit("skip");
  }

  function endConversation() {
    if (sessionId) socket.emit("leave-session");
    cleanupSession(false);
    appendSystem("You ended the conversation.");
    setState("ended");
  }

  function cleanupSession(clearChat = false) {
    closePeer();
    sessionId = null;
    role = null;
    iceRestartAttempted = false;
    ui.typing.hidden = true;
    if (clearChat) resetMessages();
  }

  function sendMessage() {
    const message = ui.input.value.trim();
    if (!message || state !== "connected" || !sessionId) return;
    socket.emit("chat-message", { sessionId, message });
    appendMessage(message, true);
    ui.input.value = "";
    ui.input.style.height = "auto";
    socket.emit("typing", { sessionId, active: false });
  }

  function emitMediaState() {
    if (!sessionId || !localStream) return;
    socket.emit("media-state", {
      sessionId,
      audio: localStream.getAudioTracks().some((track) => track.enabled),
      video: localStream.getVideoTracks().some((track) => track.enabled),
    });
  }

  async function flipCamera() {
    if (!localStream || !peerConnection) return;
    facingMode = facingMode === "user" ? "environment" : "user";

    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: false,
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      const sender = peerConnection.getSenders().find((item) => item.track?.kind === "video");
      if (sender) await sender.replaceTrack(nextTrack);
      localStream.getVideoTracks().forEach((track) => {
        track.stop();
        localStream.removeTrack(track);
      });
      localStream.addTrack(nextTrack);
      ui.localVideo.srcObject = localStream;
    } catch {
      facingMode = facingMode === "user" ? "environment" : "user";
      toast("This device could not switch cameras.");
    }
  }

  ui.primary.disabled = true;
  ui.primary.addEventListener("click", () => {
    if (state === "searching") cancelSearch();
    else if (state === "connecting" || state === "connected") skipPartner();
    else startSearch();
  });
  ui.end.addEventListener("click", endConversation);

  ui.form.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage();
  });

  ui.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  });

  ui.input.addEventListener("input", () => {
    ui.input.style.height = "auto";
    ui.input.style.height = `${Math.min(ui.input.scrollHeight, 120)}px`;
    if (!sessionId || state !== "connected") return;
    socket.emit("typing", { sessionId, active: true });
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => {
      if (sessionId) socket.emit("typing", { sessionId, active: false });
    }, 900);
  });

  ui.mic?.addEventListener("click", () => {
    const track = localStream?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    ui.mic.setAttribute("aria-pressed", String(!track.enabled));
    ui.mic.setAttribute("aria-label", track.enabled ? "Mute microphone" : "Unmute microphone");
    emitMediaState();
  });

  ui.camera?.addEventListener("click", () => {
    const track = localStream?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    ui.camera.setAttribute("aria-pressed", String(!track.enabled));
    ui.camera.setAttribute("aria-label", track.enabled ? "Turn camera off" : "Turn camera on");
    emitMediaState();
  });

  ui.flip?.addEventListener("click", flipCamera);

  ui.safetyButton.addEventListener("click", () => ui.safetyDialog.showModal());
  ui.safetyDialog.querySelector(".dialog-close").addEventListener("click", () => ui.safetyDialog.close());
  ui.safetyDialog.querySelector(".dialog-confirm").addEventListener("click", () => ui.safetyDialog.close());
  ui.safetyDialog.addEventListener("click", (event) => {
    if (event.target === ui.safetyDialog) ui.safetyDialog.close();
  });

  socket.on("connect", () => {
    if (state === "idle" || state === "error") setState("idle");
  });

  socket.on("presence", ({ online }) => {
    ui.onlineCounts.forEach((element) => {
      element.textContent = Number(online || 0).toLocaleString();
    });
  });

  socket.on("queue-state", ({ status }) => {
    if (status === "searching") setState("searching");
    if (status === "idle" && state === "searching") setState("idle");
  });

  socket.on("match-found", async (data) => {
    sessionId = data.sessionId;
    role = data.role;
    pendingCandidates = [];
    iceRestartAttempted = false;
    resetMessages();

    const common = Array.isArray(data.sharedInterests) ? data.sharedInterests : [];
    appendSystem(
      common.length ? `You both like ${common.join(", ")}.` : "Be curious, kind, and protect your privacy.",
      "Stranger found"
    );

    setState(mode === "text" ? "connected" : "connecting");
    ui.heading.textContent = mode === "text" ? "You’re talking to a stranger" : "Connecting your video…";

    if (mode === "video") {
      await createPeer();
      if (role === "initiator") await makeOffer();
    }
  });

  socket.on("signal", handleSignal);
  socket.on("session-ready", () => {
    if (mode === "video" && sessionId) setState("connected");
  });

  socket.on("chat-message", ({ message, sentAt }) => {
    if (!sessionId) return;
    appendMessage(String(message), false, sentAt);
    ui.typing.hidden = true;
  });

  socket.on("typing", ({ active }) => {
    ui.typing.hidden = !active;
    if (active) scrollMessages();
  });

  socket.on("media-state", ({ audio, video }) => {
    if (!ui.partnerMedia) return;
    const states = [];
    if (!audio) states.push("Muted");
    if (!video) states.push("Camera off");
    ui.partnerMedia.textContent = states.join(" · ");
    ui.partnerMedia.hidden = states.length === 0;
  });

  socket.on("partner-left", ({ reason }) => {
    cleanupSession(false);
    appendSystem(reason || "Stranger disconnected.");
    ui.heading.textContent = "The stranger has left";
    setState("ended", "Stranger disconnected");
  });

  socket.on("session-closed", () => {
    cleanupSession(false);
    setState("ended");
  });

  socket.on("disconnect", () => {
    if (state !== "idle") {
      cleanupSession(false);
      appendSystem("Connection to the service was interrupted.");
      setState("error", "Reconnecting…");
    }
  });

  window.addEventListener("beforeunload", () => {
    localStream?.getTracks().forEach((track) => track.stop());
    peerConnection?.close();
  });

  showInterests();
  setState("idle");
})();
