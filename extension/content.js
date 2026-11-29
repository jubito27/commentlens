(() => {
  // Duplicate injection guard (scripting.executeScript ke liye)
  if (window.__COMMENTLENS_CONTENT_LOADED__) return;
  window.__COMMENTLENS_CONTENT_LOADED__ = true;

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
    // Try json3 first
    try {
      const jsonUrl = baseUrl.includes("fmt=") ? baseUrl : `${baseUrl}&fmt=json3`;
      const resp = await fetch(jsonUrl);
      if (resp.ok) {
        const raw = await resp.text();
        if (raw && raw.trim().startsWith("{")) {
          const data = JSON.parse(raw);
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

    // Fallback to timedtext XML
    const xmlResp = await fetch(baseUrl);
    if (!xmlResp.ok) throw new Error(`Timedtext HTTP ${xmlResp.status}`);
    const xmlText = await xmlResp.text();
    if (!xmlText || !xmlText.trim()) throw new Error("Empty timedtext body");

    const doc = new DOMParser().parseFromString(xmlText, "text/xml");
    const nodes = Array.from(doc.querySelectorAll("text, p"));
    const segments = [];

    for (const node of nodes) {
      const text = decodeEntities(node.textContent || "");
      if (!text) continue;
      const startAttr = node.getAttribute("start");
      const tAttr = node.getAttribute("t");
      const start = startAttr !== null ? parseFloat(startAttr) : (tAttr !== null ? parseFloat(tAttr) / 1000 : 0);
      segments.push({
        start: Math.round(start * 100) / 100,
        timestamp: formatTimestamp(start),
        text
      });
    }
    return segments;
  }

  // Method 1 (Most Reliable): YouTube InnerTube ANDROID Player API (No PO token issue)
  async function fetchViaAndroidInnerTube(videoId, apiKey) {
    const resp = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "ANDROID",
            clientVersion: "20.10.38"
          }
        },
        videoId
      })
    });
    if (!resp.ok) throw new Error(`InnerTube player HTTP ${resp.status}`);
    const data = await resp.json();
    const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!tracks || !tracks.length) return { disabled: true };

    const track = pickBestTrack(tracks);
    const segments = await parseTrackSegments(track.baseUrl);
    if (!segments.length) throw new Error("Android track returned empty segments");

    return {
      success: true,
      video_id: videoId,
      language: track.languageCode || "auto",
      full_transcript: segments.map((s) => s.text).join(" "),
      segments,
      source: "browser-innertube"
    };
  }

  // Method 2: YouTube's own Web get_transcript endpoint (exact same call as Show Transcript button)
  async function fetchViaGetTranscriptEndpoint(videoId, htmlText, apiKey) {
    const paramsMatch = htmlText.match(/"getTranscriptEndpoint":\{"params":"([^"]+)"\}/);
    if (!paramsMatch) throw new Error("Transcript endpoint params not found");

    const clientVerMatch = htmlText.match(/"clientVersion":"([^"]+)"/);
    const resp = await fetch(`https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB",
            clientVersion: clientVerMatch ? clientVerMatch[1] : "2.20260101.00.00"
          }
        },
        params: paramsMatch[1]
      })
    });
    if (!resp.ok) throw new Error(`get_transcript HTTP ${resp.status}`);
    const data = await resp.json();

    const cueGroups =
      data?.actions?.[0]?.updateEngagementPanelAction?.content?.transcriptRenderer?.content
        ?.transcriptSearchPanelRenderer?.body?.transcriptSegmentListRenderer?.initialSegments || [];

    const segments = [];
    for (const item of cueGroups) {
      const seg = item?.transcriptSegmentRenderer;
      if (!seg) continue;
      const text = (seg.snippet?.runs || []).map((r) => r.text || "").join("").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const startSec = Number(seg.startMs || 0) / 1000;
      segments.push({
        start: Math.round(startSec * 100) / 100,
        timestamp: formatTimestamp(startSec),
        text
      });
    }

    if (!segments.length) throw new Error("get_transcript returned 0 segments");
    return {
      success: true,
      video_id: videoId,
      language: "auto",
      full_transcript: segments.map((s) => s.text).join(" "),
      segments,
      source: "browser-web-transcript"
    };
  }

  async function extractTranscriptFromPage(videoId) {
    const watchResp = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      credentials: "include"
    });
    if (!watchResp.ok) {
      return { success: false, error: `Watch page HTTP ${watchResp.status}` };
    }
    const htmlText = await watchResp.text();
    const apiKeyMatch = htmlText.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    const apiKey = apiKeyMatch ? apiKeyMatch[1] : "";

    const errors = [];

    // Try Method 1: Android InnerTube
    if (apiKey) {
      try {
        const res = await fetchViaAndroidInnerTube(videoId, apiKey);
        if (res.disabled) {
          return { success: false, disabled: true, error: "Captions/transcripts are disabled on this video." };
        }
        if (res.success) return res;
      } catch (e) {
        errors.push(`M1: ${e.message}`);
      }

      // Try Method 2: Web get_transcript
      try {
        const res = await fetchViaGetTranscriptEndpoint(videoId, htmlText, apiKey);
        if (res.success) return res;
      } catch (e) {
        errors.push(`M2: ${e.message}`);
      }
    }

    return {
      success: false,
      error: `Browser transcript extraction failed (${errors.join(" | ") || "No caption data"})`
    };
  }

  function seekYouTubeVideo(seconds) {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video) return { ok: false, error: "Video player not found." };
    video.currentTime = Math.max(0, Number(seconds) || 0);
    if (video.paused) video.play().catch(() => {});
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
        .catch((err) => sendResponse({ success: false, error: err.message || "Extraction error" }));
      return true;
    }

    return false;
  });
})();