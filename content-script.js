(() => {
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

  function getTopHostname() {
    try {
      if (window === window.top) {
        return window.location.hostname;
      }
      if (window.top?.location?.hostname) {
        return window.top.location.hostname;
      }
    } catch {
      // Cross-origin iframe: fall back to ancestorOrigins
    }

    try {
      const ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length > 0) {
        const topOrigin = ancestors[ancestors.length - 1];
        if (topOrigin && topOrigin !== "null") {
          return new URL(topOrigin).hostname;
        }
      }
    } catch {
      // Ignore invalid ancestor origin
    }

    if (document.referrer) {
      try {
        return new URL(document.referrer).hostname;
      } catch {
        // Ignore invalid referrer
      }
    }

    return window.location.hostname;
  }

  const hostname = getTopHostname();
  let currentSettings = null;
  let lastSentConfig = null;
  let statReported = false;
  let autoClickEnabled = false;
  let autoClickObserver = null;
  let autoClickTimer = null;
  let domReadyListener = null;
  const clickedElements = new WeakSet();

  function isSiteActive(settings) {
    if (!settings || settings.enabled === false || !hostname) return false;
    const whitelist = settings.whitelist || [];
    const blacklist = settings.blacklist || [];

    if (settings.mode === "aggressive") {
      return !blacklist.includes(hostname);
    }
    return whitelist.includes(hostname);
  }

  function sendConfigToPage(settings) {
    const nextConfig = {
      active: isSiteActive(settings),
      multiplier: Number(settings.multiplier ?? 5),
      scaleClock: settings.scaleClock !== false,
      accelerateVideoAds: settings.accelerateVideoAds !== false
    };

    const isInitialInactive = lastSentConfig === null && !nextConfig.active;
    const configChanged =
      !lastSentConfig ||
      lastSentConfig.active !== nextConfig.active ||
      lastSentConfig.multiplier !== nextConfig.multiplier ||
      lastSentConfig.scaleClock !== nextConfig.scaleClock ||
      lastSentConfig.accelerateVideoAds !== nextConfig.accelerateVideoAds;

    lastSentConfig = nextConfig;

    if (configChanged && !isInitialInactive) {
      window.postMessage(
        {
          source: "FFT_CONTENT",
          type: "CONFIG_UPDATE",
          ...nextConfig
        },
        "*"
      );
    }

    manageAutoClick(nextConfig.active && Boolean(settings.autoClick));
  }

  const SKIP_TEXT_REGEX =
    /^(skip(\s+(ad|ads|video))?|close(\s+ad)?|lanjut(kan)?|continue|get\s+link|lewati(\s+iklan)?)$/i;
  const SKIP_PLAYER_SELECTOR = [
    ".ytp-skip-ad-button",
    ".ytp-ad-skip-button",
    ".ytp-ad-skip-button-modern",
    "[class*='skip-button']",
    "[class*='skip_button']",
    "[data-testid*='skip']"
  ].join(", ");
  const CANDIDATE_SELECTOR = `button, a, [role='button'], ${SKIP_PLAYER_SELECTOR}`;

  function normalizeLabel(raw) {
    return (raw || "")
      .replace(/[›»>×✕✖]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isSkipButton(el) {
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") {
      return false;
    }

    const label = normalizeLabel(
      el.textContent || el.getAttribute("aria-label") || el.getAttribute("title")
    );
    if (SKIP_TEXT_REGEX.test(label)) {
      return true;
    }

    if (typeof el.matches === "function" && el.matches(SKIP_PLAYER_SELECTOR)) {
      if (/\b\d+\s*(s|sec|detik)?\b/i.test(label) && /\bin\b/i.test(label)) {
        return false;
      }
      return true;
    }

    return false;
  }

  function isElementVisible(el) {
    if (el.getClientRects().length === 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
  }

  function collectCandidates(root, results = [], depth = 0) {
    if (!root || depth > 4) return results;
    for (const el of root.querySelectorAll(CANDIDATE_SELECTOR)) {
      results.push(el);
    }
    for (const host of root.querySelectorAll("*")) {
      if (host.shadowRoot) {
        collectCandidates(host.shadowRoot, results, depth + 1);
      }
    }
    return results;
  }

  function tryAutoClick() {
    if (!autoClickEnabled || !document.body) return false;
    const candidates = collectCandidates(document.body);
    for (const el of candidates) {
      if (!clickedElements.has(el) && isSkipButton(el) && isElementVisible(el)) {
        clickedElements.add(el);
        el.click();
        return true;
      }
    }
    return false;
  }

  function scheduleAutoClickCheck() {
    if (!autoClickEnabled || autoClickTimer !== null) return;
    autoClickTimer = window.setTimeout(() => {
      autoClickTimer = null;
      tryAutoClick();
    }, 150);
  }

  function manageAutoClick(shouldRun) {
    autoClickEnabled = Boolean(shouldRun);

    if (!autoClickEnabled) {
      if (domReadyListener) {
        window.removeEventListener("DOMContentLoaded", domReadyListener);
        domReadyListener = null;
      }
      if (autoClickTimer !== null) {
        window.clearTimeout(autoClickTimer);
        autoClickTimer = null;
      }
      if (autoClickObserver) {
        autoClickObserver.disconnect();
        autoClickObserver = null;
      }
      return;
    }

    if (autoClickObserver || domReadyListener) return;

    const startObserving = () => {
      domReadyListener = null;
      if (!autoClickEnabled || !document.body) return;

      tryAutoClick();

      autoClickObserver = new MutationObserver(() => {
        scheduleAutoClickCheck();
      });

      autoClickObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "style", "class"]
      });
    };

    if (document.body) {
      startObserving();
    } else {
      domReadyListener = startObserving;
      window.addEventListener("DOMContentLoaded", domReadyListener, { once: true });
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source === "FFT_PAGE" && event.data?.type === "TIMER_ACCELERATED") {
      if (!statReported && lastSentConfig?.active) {
        statReported = true;
        try {
          chrome.runtime.sendMessage({ type: "INCREMENT_STAT" }).catch(() => {});
        } catch {
          // Ignore if extension context was invalidated
        }
      }
    }
  });

  chrome.storage.local.get(null, (settings) => {
    currentSettings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    sendConfigToPage(currentSettings);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !currentSettings) return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      currentSettings[key] = newValue;
    }
    sendConfigToPage(currentSettings);
  });
})();
