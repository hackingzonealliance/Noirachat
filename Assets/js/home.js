(() => {
  "use strict";

  const input = document.getElementById("interestInput");
  const addButton = document.getElementById("addInterest");
  const chips = document.getElementById("interestChips");
  const count = document.getElementById("interestCount");
  const consent = document.getElementById("ageConsent");
  const choices = [...document.querySelectorAll("[data-chat-route]")];
  const onlineCounts = [...document.querySelectorAll("[data-online-count]")];
  const interests = [];

  function normalize(value) {
    return value.trim().replace(/\s+/g, " ").slice(0, 28);
  }

  function renderInterests() {
    chips.replaceChildren();
    interests.forEach((interest) => {
      const chip = document.createElement("span");
      chip.className = "interest-chip";
      chip.append(document.createTextNode(interest));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${interest}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        interests.splice(interests.indexOf(interest), 1);
        renderInterests();
      });

      chip.append(remove);
      chips.append(chip);
    });

    count.textContent = String(interests.length);
    input.disabled = interests.length >= 5;
    input.placeholder = interests.length >= 5 ? "Maximum reached" : "Music, films, travel…";
  }

  function addInterest() {
    const value = normalize(input.value);
    if (!value || interests.length >= 5) return;
    if (!interests.some((item) => item.toLowerCase() === value.toLowerCase())) {
      interests.push(value);
    }
    input.value = "";
    renderInterests();
    input.focus();
  }

  function updateConsent() {
    choices.forEach((button) => {
      button.disabled = !consent.checked;
    });
  }

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addInterest();
    }
  });
  addButton.addEventListener("click", addInterest);
  consent.addEventListener("change", updateConsent);

  choices.forEach((button) => {
    button.addEventListener("click", () => {
      if (!consent.checked) return;
      sessionStorage.setItem("omegle-interests", JSON.stringify(interests));
      window.location.assign(button.dataset.chatRoute);
    });
  });

  try {
    const stored = JSON.parse(sessionStorage.getItem("omegle-interests") || "[]");
    stored.slice(0, 5).forEach((item) => {
      const value = normalize(String(item));
      if (value) interests.push(value);
    });
  } catch {
    sessionStorage.removeItem("omegle-interests");
  }

  if (typeof io === "function") {
    const socket = io();
    socket.on("presence", ({ online }) => {
      onlineCounts.forEach((element) => {
        element.textContent = Number(online || 0).toLocaleString();
      });
    });
  }

  renderInterests();
  updateConsent();
})();
