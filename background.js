function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const DEFAULT_SETTINGS = {
  enabled: true,
  multiplier: 5,
  scaleClock: true,
  accelerateVideoAds: true,
  autoClick: false,
  mode: "whitelist", // "whitelist" | "aggressive"
  whitelist: [],
  blacklist: [],
  stats: {
    date: getLocalDateKey(),
    acceleratedCount: 0
  }
};

let statQueue = Promise.resolve();

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(null);
  const merged = { ...DEFAULT_SETTINGS, ...(existing || {}) };
  if (!merged.stats || typeof merged.stats.acceleratedCount !== "number") {
    merged.stats = { ...DEFAULT_SETTINGS.stats };
  }
  await chrome.storage.local.set(merged);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "INCREMENT_STAT") {
    incrementDailyStat()
      .then((stats) => sendResponse({ stats }))
      .catch(() => sendResponse({ stats: null }));
    return true;
  }
  return false;
});

function incrementDailyStat() {
  statQueue = statQueue
    .catch(() => null)
    .then(async () => {
    const today = getLocalDateKey();
    const data = await chrome.storage.local.get("stats");
    const stats = data.stats || { date: today, acceleratedCount: 0 };

    if (stats.date !== today) {
      stats.date = today;
      stats.acceleratedCount = 0;
    }
    stats.acceleratedCount += 1;

    await chrome.storage.local.set({ stats });
    return stats;
  });
  return statQueue;
}
