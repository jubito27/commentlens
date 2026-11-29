(() => {
  const extApi = typeof browser !== "undefined" ? browser : chrome;

  function formatTimestamp(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => String(n).padStart(2, "0");
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  function decodeEntities(str) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<!doctype html><body>${str}`, "text/html");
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
          if (depth === 0) {
            return JSON.parse(source.slice(start, i + 1));
          }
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
    // 1. Try YouTube json3 format
    try {
      const jsonUrl = baseUrl.includes("fmt=") ? baseUrl : `${baseUrl}&fmt=json3`;
      const resp = await fetch(jsonUrl, { credentials: "include" });
      if (resp.ok) {
        const data = await resp.json();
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
    } catch (_) {
      // Fallback to XML below
    }

    // 2. Fallback to standard timedtext XML
    const xmlResp = await fetch(baseUrl, { credentials: "include" });
    if (!xmlResp.ok) throw new Error(`Timedtext HTTP ${xmlResp.status}`);
    const xmlText = await xmlResp.text();
    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    const nodes = Array.from(doc.querySelectorAll("text"));
    const segments = [];

    for (const node of nodes) {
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

  async function extractTranscriptFromPage(videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const resp = await fetch(watchUrl, { credentials: "include" });
    if (!resp.ok) {
      return { success: false, error: `Watch page fetch HTTP ${resp.status}` };
    }
    const html = await resp.text();
    const tracks = extractJsonArrayAfter(html, '"captionTracks":');
    if (!tracks || tracks.length === 0) {
      return { success: false, error: "No caption tracks found on page." };
    }

    const track = pickBestTrack(tracks);
    if (!track || !track.baseUrl) {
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
    if (video.paused) {
      video.play().catch(() => {});
    }
    return { ok: true };
  }

  extApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.action) return false;

    if (message.action === "SEEK_VIDEO") {
      sendResponse(seekYouTubeVideo(message.seconds));
      return false;
    }

    if (message.action === "GET_TRANSCRIPT") {
      extractTranscriptFromPage(message.videoId)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ success: false, error: err.message || "Browser extraction failed." }));
      return true; // Keeps async message channel open
    }

    return false;
  });
})();