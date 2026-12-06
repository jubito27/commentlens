import { redisGet, redisSet } from "@/lib/redis";

export function extractVideoId(input) {
  const value = (input || "").trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(value)) return value;

  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/|youtube\.com\/(?:shorts|embed|live)\/)([a-zA-Z0-9_-]{11})/
  ];
  for (const rx of patterns) {
    const m = value.match(rx);
    if (m) return m[1];
  }
  return null;
}

export function computeVibeScore(percentages = {}) {
  const pos = Number(percentages.Positive || 0);
  const neg = Number(percentages.Negative || 0);
  return Math.max(0, Math.min(100, Math.round(50 + (pos - neg) * 0.5)));
}

export async function fetchYouTubeMeta(videoId) {
  const fallback = {
    video_title: `YouTube Video (${videoId})`,
    channel_name: "YouTube",
    thumbnail_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  };

  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const resp = await fetch(url, { next: { revalidate: 3600 } });
    if (!resp.ok) return fallback;
    const data = await resp.json();
    return {
      video_title: data.title || fallback.video_title,
      channel_name: data.author_name || fallback.channel_name,
      thumbnail_url: data.thumbnail_url || fallback.thumbnail_url
    };
  } catch {
    return fallback;
  }
}

async function callHfGradio(videoId, maxComments) {
  const spaceUrl = (process.env.HF_SPACE_URL || "").replace(/\/+$/, "");
  if (!spaceUrl) throw new Error("HF_SPACE_URL not configured");

  const headers = { "Content-Type": "application/json" };
  if (process.env.HF_TOKEN) headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;

  const endpoint = `${spaceUrl}/gradio_api/call/analyze`;
  const postResp = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ data: [videoId, Number(maxComments)] })
  });
  if (!postResp.ok) throw new Error(`HF HTTP ${postResp.status}`);

  const { event_id: eventId } = await postResp.json();
  const streamResp = await fetch(`${endpoint}/${eventId}`, { headers });
  const rawText = await streamResp.text();

  for (const block of rawText.split(/\r?\n\r?\n/)) {
    if (!block.includes("event: complete")) continue;
    const dataLine = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("\n");
    const parsed = JSON.parse(dataLine);
    const result = Array.isArray(parsed) ? parsed[0] : parsed;
    if (result?.error) throw new Error(result.error);
    return { data: result, provider: "Hugging Face" };
  }
  throw new Error("HF Space returned incomplete stream");
}

export async function analyzeSentimentWithFailover(videoId, maxComments = 100) {
  const cacheKey = `cl:sent:${videoId}:${Number(maxComments)}`;
  const hit = await redisGet(cacheKey);
  if (hit) return { data: hit, provider: "Upstash Redis Cache" };
  const modalUrl = (process.env.MODAL_ANALYZE_URL || "").trim();
  const errors = [];

  if (modalUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 50000);
      const resp = await fetch(modalUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ video_id: videoId, max_comments: Number(maxComments) }),
        signal: controller.signal
      });
      clearTimeout(timer);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || data.error || data.detail) {
        throw new Error(data.detail || data.error || `Modal HTTP ${resp.status}`);
      }
      await redisSet(cacheKey, data, 43200);
      return { data, provider: "Modal" };
    } catch (err) {
      errors.push(`Modal: ${err.message}`);
    }
  }

  try {
  const hfRes = await callHfGradio(videoId, maxComments);
  await redisSet(cacheKey, hfRes.data, 43200);
  return hfRes;
} catch (err) {
  errors.push(`HF: ${err.message}`);
}

  throw new Error(`All sentiment backends failed (${errors.join(" | ")})`);
}

export async function summarizeCommentsWithFailover(videoId, sentimentData) {
  const cacheKey = `cl:csum:${videoId}`;
  const hit = await redisGet(cacheKey);
  if (hit?.summary) return { summary: hit.summary, llm_provider: `${hit.llm_provider || "LLM"} (Redis)` };
  const urls = (process.env.LLM_BACKEND_URLS || "")
    .split(",")
    .map((u) => u.trim().replace(/\/+$/, ""))
    .filter((u) => u && !u.includes("YOUR-"));

  if (!urls.length) return { summary: null, llm_provider: null };

  const sampleComments = [
    ...(sentimentData.comments || sentimentData.all_comments || []).map((c) =>
      typeof c === "string" ? c : c.comment
    ),
    ...(sentimentData.top_positive || []).map((c) => c.comment),
    ...(sentimentData.top_negative || []).map((c) => c.comment)
  ]
    .filter(Boolean)
    .slice(0, 60);

  if (!sampleComments.length) return { summary: null, llm_provider: null };

  for (const base of urls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      const resp = await fetch(`${base}/api/summarize-comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_id: videoId,
          comments: sampleComments,
          counts: sentimentData.counts || {}
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      const data = await resp.json().catch(() => ({}));
      
      if (resp.ok && data.summary) {
        const result = {
          summary: data.summary,
          llm_provider: data.llm_provider || "LLM"
        };
        await redisSet(cacheKey, result, 86400);
        return result;
      }
    } catch {
      // Try next cloud host
    }
  }
  return { summary: null, llm_provider: null };
}
