(() => {
  if (window.__fftInstalled) return;
  window.__fftInstalled = true;

  const originalSetInterval = window.setInterval.bind(window);
  const originalClearInterval = window.clearInterval.bind(window);
  const originalSetTimeout = window.setTimeout.bind(window);
  const originalClearTimeout = window.clearTimeout.bind(window);
  const OriginalDate = Date;
  const originalDateNow = OriginalDate.now.bind(OriginalDate);
  const originalPerfNow = window.performance.now.bind(window.performance);
  const originalRAF = window.requestAnimationFrame.bind(window);

  const MAX_TIMER_DELAY = 2147483647;
  const MIN_TRACKED_DELAY = 25;
  const MIN_SCALED_DELAY = 4;

  let config = {
    active: false,
    multiplier: 5,
    scaleClock: true,
    accelerateVideoAds: true
  };

  let realDateAnchor = originalDateNow();
  let virtualDateAnchor = realDateAnchor;
  let realPerfAnchor = originalPerfNow();
  let virtualPerfAnchor = realPerfAnchor;

  let nextVirtualId = 1000000000;
  const timers = new Map();
  let notifiedStat = false;

  function allocateVirtualId() {
    while (timers.has(nextVirtualId)) {
      nextVirtualId = nextVirtualId >= 2000000000 ? 1000000000 : nextVirtualId + 1;
    }
    return nextVirtualId++;
  }

  function getEffectiveSpeed() {
    if (!config.active) return 1;
    if (config.multiplier === 0) return 50; // Mode Instan
    return Math.max(config.multiplier, 1);
  }

  function getClockSpeed() {
    return config.active && config.scaleClock ? getEffectiveSpeed() : 1;
  }

  function resetClockAnchors() {
    realDateAnchor = originalDateNow();
    virtualDateAnchor = realDateAnchor;
    realPerfAnchor = originalPerfNow();
    virtualPerfAnchor = realPerfAnchor;
  }

  function virtualDateNow() {
    if (!config.active || !config.scaleClock) {
      return originalDateNow();
    }
    const now = originalDateNow();
    return Math.floor(virtualDateAnchor + (now - realDateAnchor) * getClockSpeed());
  }

  function virtualPerfNow() {
    if (!config.active || !config.scaleClock) {
      return originalPerfNow();
    }
    const now = originalPerfNow();
    return virtualPerfAnchor + (now - realPerfAnchor) * getClockSpeed();
  }

  function reanchorClock() {
    const realDate = originalDateNow();
    const realPerf = originalPerfNow();
    virtualDateAnchor = Math.floor(
      virtualDateAnchor + (realDate - realDateAnchor) * getClockSpeed()
    );
    realDateAnchor = realDate;
    virtualPerfAnchor =
      virtualPerfAnchor + (realPerf - realPerfAnchor) * getClockSpeed();
    realPerfAnchor = realPerf;
  }

  function notifyAccelerated() {
    if (!notifiedStat && config.active) {
      notifiedStat = true;
      window.postMessage({ source: "FFT_PAGE", type: "TIMER_ACCELERATED" }, "*");
    }
  }

  function computeDelay(delay) {
    const numericDelay = Number(delay) || 0;
    if (!config.active || numericDelay < MIN_TRACKED_DELAY) return numericDelay;
    notifyAccelerated();
    return Math.max(Math.floor(numericDelay / getEffectiveSpeed()), MIN_SCALED_DELAY);
  }

  function WrappedDate(...args) {
    if (!(this instanceof WrappedDate)) {
      if (!config.active || !config.scaleClock) {
        return OriginalDate();
      }
      return new OriginalDate(virtualDateNow()).toString();
    }
    if (args.length === 0 && config.active && config.scaleClock) {
      return new OriginalDate(virtualDateNow());
    }
    return new OriginalDate(...args);
  }
  WrappedDate.prototype = OriginalDate.prototype;
  Object.setPrototypeOf(WrappedDate, OriginalDate);
  WrappedDate.now = function () {
    return virtualDateNow();
  };
  WrappedDate.parse = OriginalDate.parse.bind(OriginalDate);
  WrappedDate.UTC = OriginalDate.UTC.bind(OriginalDate);
  window.Date = WrappedDate;

  window.performance.now = function () {
    return virtualPerfNow();
  };

  window.requestAnimationFrame = function (callback) {
    if (!config.active || !config.scaleClock || typeof callback !== "function") {
      return originalRAF(callback);
    }
    return originalRAF((frameTs) => {
      const ts =
        config.active && config.scaleClock
          ? virtualPerfAnchor + (frameTs - realPerfAnchor) * getClockSpeed()
          : frameTs;
      callback(ts);
    });
  };

  window.setInterval = function (fn, delay, ...args) {
    const numericDelay = Number(delay) || 0;
    if (
      !Number.isFinite(numericDelay) ||
      numericDelay < MIN_TRACKED_DELAY ||
      numericDelay > MAX_TIMER_DELAY
    ) {
      return originalSetInterval(fn, delay, ...args);
    }

    const vId = allocateVirtualId();
    const appliedDelay = computeDelay(numericDelay);
    timers.set(vId, {
      kind: "interval",
      fn,
      delay: numericDelay,
      appliedDelay,
      args,
      realId: originalSetInterval(fn, appliedDelay, ...args)
    });
    return vId;
  };

  window.setTimeout = function (fn, delay, ...args) {
    const numericDelay = Number(delay) || 0;
    if (
      !Number.isFinite(numericDelay) ||
      numericDelay < MIN_TRACKED_DELAY ||
      numericDelay > MAX_TIMER_DELAY
    ) {
      return originalSetTimeout(fn, delay, ...args);
    }
    if (typeof fn !== "function") {
      return originalSetTimeout(fn, computeDelay(numericDelay), ...args);
    }

    const vId = allocateVirtualId();
    const invoke = () => {
      timers.delete(vId);
      fn(...args);
    };

    timers.set(vId, {
      kind: "timeout",
      fn,
      args,
      remainingVirtual: numericDelay,
      lastRealTime: originalPerfNow(),
      lastSpeed: getEffectiveSpeed(),
      invoke,
      realId: originalSetTimeout(invoke, computeDelay(numericDelay))
    });
    return vId;
  };

  function clearTrackedTimer(id, nativeClear) {
    const entry = timers.get(id);
    if (entry) {
      if (entry.kind === "interval") {
        originalClearInterval(entry.realId);
      } else {
        originalClearTimeout(entry.realId);
      }
      timers.delete(id);
      return;
    }
    return nativeClear(id);
  }

  window.clearInterval = function (id) {
    return clearTrackedTimer(id, originalClearInterval);
  };

  window.clearTimeout = function (id) {
    return clearTrackedTimer(id, originalClearTimeout);
  };

  function rescheduleActiveTimers() {
    const now = originalPerfNow();
    const newSpeed = getEffectiveSpeed();

    for (const [vId, entry] of timers) {
      if (entry.kind === "interval") {
        const nextDelay = computeDelay(entry.delay);
        if (nextDelay !== entry.appliedDelay) {
          originalClearInterval(entry.realId);
          entry.appliedDelay = nextDelay;
          entry.realId = originalSetInterval(entry.fn, nextDelay, ...entry.args);
        }
        continue;
      }

      const elapsedReal = now - entry.lastRealTime;
      entry.remainingVirtual = Math.max(
        0,
        entry.remainingVirtual - elapsedReal * entry.lastSpeed
      );
      entry.lastRealTime = now;
      entry.lastSpeed = newSpeed;

      originalClearTimeout(entry.realId);
      if (entry.remainingVirtual <= 0) {
        timers.delete(vId);
        entry.realId = originalSetTimeout(entry.invoke, 0);
      } else {
        const nextDelay = Math.max(
          Math.floor(entry.remainingVirtual / newSpeed),
          MIN_SCALED_DELAY
        );
        if (config.active) notifyAccelerated();
        entry.realId = originalSetTimeout(entry.invoke, nextDelay);
      }
    }
  }

  const MAX_VIDEO_RATE = 16;
  const AD_FRAME_HOST_REGEX =
    /(^|\.)(imasdk\.googleapis\.com|2mdn\.net|doubleclick\.net|googlesyndication\.com|springserve\.com|aniview\.com|spotxchange\.com)$/i;
  const AD_SRC_REGEX = /doubleclick\.net|googlesyndication\.com|2mdn\.net/i;
  const AD_CONTAINER_SELECTOR = [
    ".html5-video-player.ad-showing",
    ".html5-video-player.ad-interrupting",
    ".video-js.vjs-ad-playing",
    ".jw-flag-ads",
    ".ima-ad-container",
    "[data-ad-playing='true']",
    "[class*='ad-showing']",
    "[class*='ad-playing']",
    "[class*='ima-ad']"
  ].join(", ");

  const AD_CLASS_ID_REGEX =
    /(^|[-_\s])(ad|ads|ima)[-_]?(container|player|wrapper|video|slot|overlay|showing|playing|banner)($|[-_\s])/i;
  const AD_BADGE_TEXT_REGEX = /^(ad|advertisement|iklan|sponsored)$/i;

  const acceleratedVideos = new Map();
  let videoAdObserver = null;
  let videoAdInterval = null;
  let videoAdThrottleTimer = null;
  let videoDomReadyListener = null;
  let applyingVideoRate = false;

  function getVideoAdSpeed() {
    return Math.min(Math.max(getEffectiveSpeed(), 1), MAX_VIDEO_RATE);
  }

  function hasAdAncestorMeta(video) {
    let el = video.parentElement;
    for (let depth = 0; el && depth < 5; depth += 1, el = el.parentElement) {
      const tag = el.tagName;
      if (tag === "BODY" || tag === "HTML") break;
      const cls = typeof el.className === "string" ? el.className : "";
      const id = el.id || "";
      if (AD_CLASS_ID_REGEX.test(cls) || AD_CLASS_ID_REGEX.test(id)) {
        return true;
      }
      if (depth < 3 && typeof el.querySelectorAll === "function") {
        const nodes = el.querySelectorAll("span, div, p, label");
        if (nodes.length <= 40) {
          for (const node of nodes) {
            if (node.children && node.children.length > 0) continue;
            const txt = (node.textContent || "").trim();
            if (txt && txt.length <= 20 && AD_BADGE_TEXT_REGEX.test(txt)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  function isAdVideoElement(video) {
    if (!video || video.ended) return false;
    try {
      if (AD_FRAME_HOST_REGEX.test(window.location?.hostname || "")) {
        return true;
      }
      if (typeof video.closest === "function" && video.closest(AD_CONTAINER_SELECTOR)) {
        return true;
      }
      if (hasAdAncestorMeta(video)) {
        return true;
      }
      const src = video.currentSrc || video.src || "";
      if (src && AD_SRC_REGEX.test(src)) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  function collectVideos(root, results = [], depth = 0) {
    if (!root || depth > 4 || typeof root.querySelectorAll !== "function") {
      return results;
    }
    for (const v of root.querySelectorAll("video")) {
      results.push(v);
    }
    for (const host of root.querySelectorAll("*")) {
      if (host.shadowRoot) {
        collectVideos(host.shadowRoot, results, depth + 1);
      }
    }
    return results;
  }

  function restoreVideo(video) {
    const saved = acceleratedVideos.get(video);
    if (!saved) return;
    acceleratedVideos.delete(video);
    try {
      video.removeEventListener("ratechange", saved.onRateChange);
      applyingVideoRate = true;
      video.playbackRate = saved.playbackRate;
      video.muted = saved.muted;
    } catch {
      // Ignore detached or restricted media elements
    } finally {
      applyingVideoRate = false;
    }
  }

  function restoreAllVideos() {
    for (const video of Array.from(acceleratedVideos.keys())) {
      restoreVideo(video);
    }
  }

  function applyAdVideoSpeed(video) {
    const targetRate = getVideoAdSpeed();
    if (!acceleratedVideos.has(video)) {
      const saved = {
        playbackRate: video.playbackRate > 0 && video.playbackRate <= 4 ? video.playbackRate : 1,
        muted: Boolean(video.muted),
        onRateChange: () => {
          if (applyingVideoRate) return;
          if (!config.active || !config.accelerateVideoAds || !isAdVideoElement(video)) {
            restoreVideo(video);
            return;
          }
          const rate = getVideoAdSpeed();
          if (Math.abs(video.playbackRate - rate) > 0.05) {
            try {
              applyingVideoRate = true;
              video.playbackRate = rate;
            } catch {
              // Ignore
            } finally {
              applyingVideoRate = false;
            }
          }
        }
      };
      acceleratedVideos.set(video, saved);
      try {
        video.addEventListener("ratechange", saved.onRateChange);
      } catch {
        // Ignore
      }
    }

    try {
      applyingVideoRate = true;
      if (!video.muted) video.muted = true;
      if (Math.abs(video.playbackRate - targetRate) > 0.05) {
        video.playbackRate = targetRate;
      }
      notifyAccelerated();
    } catch {
      // Ignore playbackRate restrictions
    } finally {
      applyingVideoRate = false;
    }
  }

  function scanAndAccelerateAdVideos() {
    if (!config.active || !config.accelerateVideoAds) {
      restoreAllVideos();
      return;
    }
    if (typeof document === "undefined" || !document.documentElement) return;

    const videos = collectVideos(document);
    const activeSet = new Set();

    for (const video of videos) {
      if (isAdVideoElement(video)) {
        activeSet.add(video);
        applyAdVideoSpeed(video);
      }
    }

    for (const tracked of Array.from(acceleratedVideos.keys())) {
      if (!activeSet.has(tracked)) {
        restoreVideo(tracked);
      }
    }
  }

  function manageVideoAdAcceleration(shouldRun) {
    if (!shouldRun) {
      if (videoDomReadyListener && typeof window.removeEventListener === "function") {
        window.removeEventListener("DOMContentLoaded", videoDomReadyListener);
        videoDomReadyListener = null;
      }
      if (videoAdObserver) {
        videoAdObserver.disconnect();
        videoAdObserver = null;
      }
      if (videoAdThrottleTimer !== null) {
        originalClearTimeout(videoAdThrottleTimer);
        videoAdThrottleTimer = null;
      }
      if (videoAdInterval !== null) {
        originalClearInterval(videoAdInterval);
        videoAdInterval = null;
      }
      restoreAllVideos();
      return;
    }

    scanAndAccelerateAdVideos();

    if (videoAdInterval === null) {
      videoAdInterval = originalSetInterval(scanAndAccelerateAdVideos, 250);
    }

    if (videoAdObserver || typeof MutationObserver === "undefined" || typeof document === "undefined") {
      return;
    }

    const scheduleVideoScan = () => {
      if (videoAdThrottleTimer !== null) return;
      videoAdThrottleTimer = originalSetTimeout(() => {
        videoAdThrottleTimer = null;
        scanAndAccelerateAdVideos();
      }, 150);
    };

    const startObserver = () => {
      videoDomReadyListener = null;
      if (!config.active || !config.accelerateVideoAds || !document.documentElement) return;
      if (videoAdObserver) return;

      videoAdObserver = new MutationObserver(scheduleVideoScan);
      videoAdObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "src", "data-ad-playing"]
      });
      scanAndAccelerateAdVideos();
    };

    if (document.documentElement) {
      startObserver();
    } else if (!videoDomReadyListener) {
      videoDomReadyListener = startObserver;
      window.addEventListener("DOMContentLoaded", videoDomReadyListener, { once: true });
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source === "FFT_CONTENT" && event.data?.type === "CONFIG_UPDATE") {
      const nextConfig = {
        active: Boolean(event.data.active),
        multiplier: Number(event.data.multiplier ?? 5),
        scaleClock: event.data.scaleClock !== false,
        accelerateVideoAds: event.data.accelerateVideoAds !== false
      };

      const prevActive = config.active;
      const prevScaleClock = config.scaleClock;
      const prevMultiplier = config.multiplier;

      if (nextConfig.active && nextConfig.scaleClock) {
        if (prevActive && prevScaleClock) {
          reanchorClock();
        } else {
          resetClockAnchors();
        }
      }

      config = nextConfig;

      if (prevActive !== config.active || prevMultiplier !== config.multiplier) {
        rescheduleActiveTimers();
      }

      manageVideoAdAcceleration(config.active && config.accelerateVideoAds);
    }
  });
})();
