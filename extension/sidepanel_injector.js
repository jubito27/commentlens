(() => {
  if (window.__COMMENTLENS_SIDEPANEL_LOADED__) return;
  window.__COMMENTLENS_SIDEPANEL_LOADED__ = true;

  const extApi = typeof browser !== "undefined" ? browser : chrome;
  const PANEL_URL = extApi.runtime.getURL("sidepanel.html");
  const EXT_ORIGIN = new URL(PANEL_URL).origin;
  const WIDTH_KEY = "cl_sidepanel_width";
  const MIN_WIDTH = 360;

  let isOpen = false;
  let iframe = null;
  let currentVideoId = null;
  let loadedVideoId = null;
  let lastHref = location.href;
  let customWidth = null;

  function getMaxWidth() {
    return Math.max(MIN_WIDTH, Math.min(720, window.innerWidth - 32));
  }

  function getResponsiveDefaultWidth() {
    return Math.round(Math.min(480, Math.max(380, window.innerWidth * 0.28)));
  }

  function applySafeWidth(px) {
    const clamped = Math.round(Math.min(getMaxWidth(), Math.max(MIN_WIDTH, px)));
    drawer.style.width = `${clamped}px`;
    return clamped;
  }

  function extractVideoId(url) {
    if (!url) return null;
    const patterns = [
      /[?&]v=([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/|youtube\.com\/(?:shorts|embed|live)\/)([a-zA-Z0-9_-]{11})/
    ];
    for (const rx of patterns) {
      const m = url.match(rx);
      if (m) return m[1];
    }
    return null;
  }

  function formatTimestamp(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  function decodeEntities(str) {
    const doc = new DOMParser().parseFromString(`<!doctype html><body>${str}`, "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function extractJsonArrayAfter(source, marker) {
    const idx = source.indexOf(marker);
    if (idx === -1) return null;
    const start = source.indexOf("[", idx + marker.length);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < source.length; i++) {
      const ch = source[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === "[") depth++;
        else if (ch === "]") {
          depth--;
          if (depth === 0) return JSON.parse(source.slice(start, i + 1));
        }
      }
    }
    return null;
  }

  function pickBestTrack(tracks) {
    const preferred = ["en", "en-US", "en-GB", "hi"];
    for (const code of preferred) {
      const manual = tracks.find((t) => t.languageCode === code && t.kind !== "asr");
      if (manual) return manual;
      const any = tracks.find((t) => t.languageCode === code);
      if (any) return any;
    }
    return tracks[0];
  }

  async function parseTrackSegments(baseUrl) {
    try {
      const jsonUrl = baseUrl.includes("fmt=") ? baseUrl : `${baseUrl}&fmt=json3`;
      const resp = await fetch(jsonUrl, { credentials: "include" });
      if (resp.ok) {
        const textBody = await resp.text();
        if (textBody.trim().startsWith("{")) {
          const data = JSON.parse(textBody);
          const segments = [];
          for (const ev of data.events || []) {
            if (!ev.segs) continue;
            const text = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
            if (text) {
              const start = (ev.tStartMs || 0) / 1000;
              segments.push({
                start: Math.round(start * 100) / 100,
                timestamp: formatTimestamp(start),
                text
              });
            }
          }
          if (segments.length > 0) return segments;
        }
      }
    } catch (_) {}

    const xmlResp = await fetch(baseUrl, { credentials: "include" });
    if (!xmlResp.ok) throw new Error(`Timedtext HTTP ${xmlResp.status}`);
    const xmlText = await xmlResp.text();
    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    const segments = [];
    for (const node of Array.from(doc.querySelectorAll("text"))) {
      const text = decodeEntities(node.textContent || "");
      if (!text) continue;
      const start = parseFloat(node.getAttribute("start") || "0");
      segments.push({
        start: Math.round(start * 100) / 100,
        timestamp: formatTimestamp(start),
        text
      });
    }
    return segments;
  }

  async function extractTranscriptDirect(videoId) {
    const watchResp = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      credentials: "include"
    });
    if (!watchResp.ok) {
      return { success: false, error: `Watch page HTTP ${watchResp.status}` };
    }
    const html = await watchResp.text();

    let tracks = extractJsonArrayAfter(html, '"captionTracks":');

    if (!tracks || !tracks.length) {
      const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
      if (apiKeyMatch) {
        try {
          const pResp = await fetch(
            `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKeyMatch[1])}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                videoId,
                context: {
                  client: { clientName: "ANDROID", clientVersion: "20.10.38", hl: "en" }
                }
              })
            }
          );
          if (pResp.ok) {
            const pData = await pResp.json();
            tracks = pData?.captions?.playerCaptionsTracklistRenderer?.captionTracks || null;
          }
        } catch (_) {}
      }
    }

    if (!tracks || !tracks.length) {
      return { success: false, disabled: true, error: "No caption tracks found on this video." };
    }

    const track = pickBestTrack(tracks);
    if (!track?.baseUrl) {
      return { success: false, error: "Caption track URL unavailable." };
    }

    const segments = await parseTrackSegments(track.baseUrl);
    if (!segments.length) {
      return { success: false, error: "Empty transcript returned." };
    }

    return {
      success: true,
      video_id: videoId,
      language: track.languageCode || "unknown",
      full_transcript: segments.map((s) => s.text).join(" "),
      segments,
      source: "browser"
    };
  }

  function seekYouTubeVideo(seconds) {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video) return { ok: false, error: "Video player not found." };
    video.currentTime = Math.max(0, Number(seconds) || 0);
    if (video.paused) video.play().catch(() => {});
    return { ok: true };
  }

  // Mount isolated Shadow DOM host
  const host = document.createElement("div");
  host.id = "commentlens-sidepanel-host";
  const shadow = host.attachShadow({ mode: "open" });

  const styleLink = document.createElement("link");
  styleLink.rel = "stylesheet";
  styleLink.href = extApi.runtime.getURL("sidepanel_host.css");
  shadow.appendChild(styleLink);

  // Floating toggle pill
  const fab = document.createElement("button");
  fab.type = "button";
  fab.className = "cl-fab cl-hidden";
  fab.title = "Open CommentLens Side Panel (Alt + L)";

  const fabIcon = document.createElement("img");
  fabIcon.src = extApi.runtime.getURL("icon.svg");
  fabIcon.alt = "CommentLens";
  fabIcon.className = "cl-fab-icon";

  const fabLabel = document.createElement("span");
  fabLabel.textContent = "CommentLens";
  fab.append(fabIcon, fabLabel);

  // Slide-in drawer
  const drawer = document.createElement("aside");
  drawer.className = "cl-drawer";
  drawer.setAttribute("aria-label", "CommentLens Side Panel");

  const resizeHandle = document.createElement("div");
  resizeHandle.className = "cl-resize-handle";
  resizeHandle.title = "Drag to resize panel";
  drawer.appendChild(resizeHandle);

  shadow.append(fab, drawer);
  (document.documentElement || document.body).appendChild(host);

  if (extApi.storage?.local) {
    extApi.storage.local.get(WIDTH_KEY).then((res) => {
      const saved = Number(res?.[WIDTH_KEY]);
      if (saved >= MIN_WIDTH) {
        customWidth = saved;
        applySafeWidth(saved);
      } else {
        applySafeWidth(getResponsiveDefaultWidth());
      }
    }).catch(() => applySafeWidth(getResponsiveDefaultWidth()));
  } else {
    applySafeWidth(getResponsiveDefaultWidth());
  }

  // Auto-adjust width whenever screen or browser window resizes
  window.addEventListener("resize", () => {
    const target = customWidth || getResponsiveDefaultWidth();
    applySafeWidth(target);
  });

  function buildPanelUrl(videoId) {
    return `${PANEL_URL}?v=${encodeURIComponent(videoId || "")}&url=${encodeURIComponent(location.href)}`;
  }

  function ensureFrameLoaded(videoId) {
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.className = "cl-frame";
      iframe.title = "CommentLens Dashboard";
      iframe.setAttribute("allow", "clipboard-write");
      iframe.src = buildPanelUrl(videoId);
      drawer.appendChild(iframe);
      loadedVideoId = videoId;
      return;
    }

    if (videoId && videoId !== loadedVideoId) {
      loadedVideoId = videoId;
      iframe.contentWindow?.postMessage(
        { source: "commentlens-host", action: "VIDEO_CHANGED", videoId, url: location.href },
        EXT_ORIGIN
      );
    }
  }

  function syncVisibility() {
    const inFullscreen = Boolean(document.fullscreenElement);
    const hasVideo = Boolean(currentVideoId);

    if (inFullscreen || !hasVideo) {
      fab.classList.add("cl-hidden");
      if (isOpen) {
        isOpen = false;
        drawer.classList.remove("open");
      }
      return;
    }

    fab.classList.toggle("cl-hidden", isOpen);
  }

  function openPanel() {
    if (!currentVideoId || document.fullscreenElement) return;
    isOpen = true;
    ensureFrameLoaded(currentVideoId);
    drawer.classList.add("open");
    fab.classList.add("cl-hidden");
  }

  function closePanel() {
    isOpen = false;
    drawer.classList.remove("open");
    syncVisibility();
  }

  function togglePanel() {
    if (isOpen) closePanel();
    else openPanel();
  }

  function toggleWideMode() {
    const current = drawer.getBoundingClientRect().width;
    const compact = getResponsiveDefaultWidth();
    const wide = Math.round(Math.min(getMaxWidth(), Math.max(540, window.innerWidth * 0.4)));
    const next = current > compact + 40 ? compact : wide;
    customWidth = applySafeWidth(next);
    if (extApi.storage?.local) {
      extApi.storage.local.set({ [WIDTH_KEY]: customWidth }).catch(() => {});
    }
  }

  fab.addEventListener("click", openPanel);

  // Drag-to-resize drawer width
  let isResizing = false;
  resizeHandle.addEventListener("pointerdown", (e) => {
    isResizing = true;
    drawer.classList.add("resizing");
    if (iframe) iframe.style.pointerEvents = "none";
    resizeHandle.setPointerCapture(e.pointerId);
  });

  resizeHandle.addEventListener("pointermove", (e) => {
    if (!isResizing) return;
    customWidth = applySafeWidth(window.innerWidth - e.clientX);
  });

  function stopResize(e) {
    if (!isResizing) return;
    isResizing = false;
    drawer.classList.remove("resizing");
    if (iframe) iframe.style.pointerEvents = "auto";
    try { resizeHandle.releasePointerCapture(e.pointerId); } catch (_) {}
    if (customWidth && extApi.storage?.local) {
      extApi.storage.local.set({ [WIDTH_KEY]: customWidth }).catch(() => {});
    }
  }

  resizeHandle.addEventListener("pointerup", stopResize);
  resizeHandle.addEventListener("pointercancel", stopResize);

  // Handle messages from sidepanel.js
  window.addEventListener("message", async (event) => {
    if (event.origin !== EXT_ORIGIN) return;
    const data = event.data;
    if (!data || data.source !== "commentlens-panel") return;

    if (data.action === "CLOSE_PANEL") {
      closePanel();
      return;
    }

    if (data.action === "TOGGLE_WIDTH") {
      toggleWideMode();
      return;
    }

    if (data.action === "BRIDGE_REQUEST" && data.requestId) {
      const msg = data.message || {};
      let payload = { ok: false };

      try {
        if (msg.action === "SEEK_VIDEO") {
          payload = seekYouTubeVideo(msg.seconds);
        } else if (msg.action === "GET_TRANSCRIPT") {
          payload = await extractTranscriptDirect(msg.videoId || currentVideoId);
        }
      } catch (err) {
        payload = { success: false, error: err.message || "Bridge action failed." };
      }

      iframe?.contentWindow?.postMessage(
        {
          source: "commentlens-host",
          action: "BRIDGE_RESPONSE",
          requestId: data.requestId,
          payload
        },
        EXT_ORIGIN
      );
    }
  });

  // Keyboard shortcut: Alt + L
  window.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key.toLowerCase() !== "l") return;
    const tag = (e.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;
    if (!currentVideoId) return;
    e.preventDefault();
    togglePanel();
  });

  // YouTube SPA navigation watcher
  function checkRoute() {
    const vid = extractVideoId(location.href);
    const changed = vid !== currentVideoId;
    currentVideoId = vid;
    lastHref = location.href;

    if (changed && isOpen && currentVideoId) {
      ensureFrameLoaded(currentVideoId);
    }
    syncVisibility();
  }

  window.addEventListener("yt-navigate-finish", checkRoute);
  window.addEventListener("popstate", checkRoute);
  document.addEventListener("fullscreenchange", syncVisibility);

  setInterval(() => {
    if (location.href !== lastHref) checkRoute();
  }, 800);

  checkRoute();
})();