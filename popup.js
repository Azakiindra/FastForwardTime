const powerPill = document.getElementById("powerPill");
const statusBadge = document.getElementById("statusBadge");
const multiplierGroup = document.getElementById("multiplierGroup");
const modeGroup = document.getElementById("modeGroup");
const modeDesc = document.getElementById("modeDesc");
const scaleClockToggle = document.getElementById("scaleClockToggle");
const videoAdsToggle = document.getElementById("videoAdsToggle");
const autoClickToggle = document.getElementById("autoClickToggle");
const siteActivePanel = document.getElementById("siteActivePanel");
const siteEmptyState = document.getElementById("siteEmptyState");
const currentHostEl = document.getElementById("currentHost");
const siteActionBtn = document.getElementById("siteActionBtn");
const statsCount = document.getElementById("statsCount");

const DEFAULT_SETTINGS = {
  enabled: true,
  multiplier: 5,
  scaleClock: true,
  accelerateVideoAds: true,
  autoClick: false,
  mode: "whitelist",
  whitelist: [],
  blacklist: []
};

let activeHostname = "";
let settings = { ...DEFAULT_SETTINGS };

function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url) {
    try {
      const parsed = new URL(tab.url);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        activeHostname = parsed.hostname;
      }
    } catch {
      activeHostname = "";
    }
  }

  const stored = await chrome.storage.local.get(null);
  settings = { ...DEFAULT_SETTINGS, ...(stored || {}) };
  render();
}

function render() {
  const enabled = settings.enabled !== false;

  powerPill.querySelectorAll(".pill-opt").forEach((btn) => {
    const isOnBtn = btn.dataset.power === "on";
    btn.classList.toggle("active", enabled ? isOnBtn : !isOnBtn);
  });

  const mult = Number(settings.multiplier ?? 5);
  multiplierGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.val) === mult);
  });

  const mode = settings.mode || "whitelist";
  modeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  modeDesc.textContent =
    mode === "aggressive"
      ? "All sites except blacklist"
      : "Whitelisted sites only";

  scaleClockToggle.checked = settings.scaleClock !== false;
  videoAdsToggle.checked = settings.accelerateVideoAds !== false;
  autoClickToggle.checked = Boolean(settings.autoClick);

  const siteActive =
    enabled &&
    activeHostname &&
    (mode === "aggressive"
      ? !(settings.blacklist || []).includes(activeHostname)
      : (settings.whitelist || []).includes(activeHostname));

  if (!enabled) {
    statusBadge.textContent = "Disabled";
    statusBadge.classList.add("off");
  } else if (!activeHostname) {
    statusBadge.textContent = "Standby";
    statusBadge.classList.add("off");
  } else if (siteActive) {
    statusBadge.textContent = "Active";
    statusBadge.classList.remove("off");
  } else {
    statusBadge.textContent = "Not listed";
    statusBadge.classList.add("off");
  }

  const today = getLocalDateKey();
  const stats = settings.stats;
  statsCount.textContent =
    stats && stats.date === today ? stats.acceleratedCount : 0;

  if (!activeHostname) {
    siteActivePanel.classList.add("hidden");
    siteEmptyState.classList.remove("hidden");
    return;
  }

  siteActivePanel.classList.remove("hidden");
  siteEmptyState.classList.add("hidden");
  currentHostEl.textContent = activeHostname;

  if (mode === "whitelist") {
    const inList = (settings.whitelist || []).includes(activeHostname);
    siteActionBtn.textContent = inList ? "Remove from Whitelist" : "Add to Whitelist";
  } else {
    const inList = (settings.blacklist || []).includes(activeHostname);
    siteActionBtn.textContent = inList ? "Remove from Blacklist" : "Add to Blacklist";
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const [key, { newValue }] of Object.entries(changes)) {
    settings[key] = newValue;
  }
  render();
});

powerPill.addEventListener("click", async (e) => {
  const btn = e.target.closest(".pill-opt");
  if (!btn) return;
  settings.enabled = btn.dataset.power === "on";
  await chrome.storage.local.set({ enabled: settings.enabled });
  render();
});

multiplierGroup.addEventListener("click", async (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  settings.multiplier = Number(btn.dataset.val);
  await chrome.storage.local.set({ multiplier: settings.multiplier });
  render();
});

modeGroup.addEventListener("click", async (e) => {
  const btn = e.target.closest(".seg-btn");
  if (!btn) return;
  settings.mode = btn.dataset.mode;
  await chrome.storage.local.set({ mode: settings.mode });
  render();
});

scaleClockToggle.addEventListener("change", async () => {
  settings.scaleClock = scaleClockToggle.checked;
  await chrome.storage.local.set({ scaleClock: settings.scaleClock });
  render();
});

videoAdsToggle.addEventListener("change", async () => {
  settings.accelerateVideoAds = videoAdsToggle.checked;
  await chrome.storage.local.set({ accelerateVideoAds: settings.accelerateVideoAds });
  render();
});

autoClickToggle.addEventListener("change", async () => {
  settings.autoClick = autoClickToggle.checked;
  await chrome.storage.local.set({ autoClick: settings.autoClick });
  render();
});

siteActionBtn.addEventListener("click", async () => {
  if (!activeHostname) return;
  const key = (settings.mode || "whitelist") === "aggressive" ? "blacklist" : "whitelist";
  const list = new Set(settings[key] || []);

  if (list.has(activeHostname)) {
    list.delete(activeHostname);
  } else {
    list.add(activeHostname);
  }

  settings[key] = Array.from(list);
  await chrome.storage.local.set({ [key]: settings[key] });
  render();
});

init();
