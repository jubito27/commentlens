export const config = {
  path: "/api/*"
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const SUMMARY_SYSTEM =
  "You are an expert AI note-taker and summarizer. Provide clear, structured, and insightful summaries in clean Markdown.";

const SUMMARY_USER = (transcript) => `Analyze the following YouTube video transcript and generate a structured summary:

### Requirements:
1. **Core Summary**: 2-3 concise paragraphs summarizing the main theme.
2. **Key Takeaways**: Bullet points highlighting key learnings, tools, or conclusions.
3. **Actionable Insights**: Any direct recommendations or next steps mentioned.

Transcript:
${transcript}`;

const TRANSLATE_SYSTEM =
  "You are a professional multilingual translator. Translate the provided text accurately while preserving markdown formatting, bullet points, headings, tone, and technical precision. Do not add any conversational remarks; return only the translated text.";

const TRANSLATE_USER = (lang, text) => `Translate the following text into **${lang}**.

Text to translate:
${text}`;

const COMMENTS_SUMMARY_SYSTEM =
  "You are an expert YouTube audience analyst. Analyze viewer comments and extract clear, concise insights in clean Markdown without fluff.";

const COMMENTS_SUMMARY_USER = (count, block) => `Analyze the following YouTube video comments and generate a structured audience report:

### Requirements:
1. **Overall Discussion**: 2-3 crisp lines summarizing what viewers are talking about most.
2. **Common Feedback**: Bullet points on what the audience liked or appreciated.
3. **Audience Suggestions**: Bullet points on ideas, requests, or improvements viewers want.
4. **Key Concerns & Complaints**: Bullet points on criticisms, doubts, or issues raised (mention if none).

Comments (${count} samples):
${block}`;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS
    }
  });
}

async function fetchWithTimeout(url, options, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------
// 5-Tier Cloud LLM Providers
// ---------------------------------------------------------

async function callGemini(systemPrompt, userPrompt) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const resp = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 }
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error("Empty Gemini response");
  return text;
}

async function callOpenAICompat(url, apiKey, model, systemPrompt, userPrompt, extraHeaders = {}) {
  const resp = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...extraHeaders
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: 2048,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Empty response");
  return text;
}

async function callOpenRouter(systemPrompt, userPrompt) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY not configured");
  const model = process.env.OPENROUTER_MODEL || "openrouter/free";
  return callOpenAICompat(
    "https://openrouter.ai/api/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    userPrompt,
    {
      "HTTP-Referer": "https://commentlens.app",
      "X-Title": "CommentLens"
    }
  );
}

async function callGrok(systemPrompt, userPrompt) {
  const apiKey = process.env.XAI_API_KEY || process.env.GROK_API_KEY;
  if (!apiKey) throw new Error("XAI_API_KEY/GROK_API_KEY not configured");
  const model = process.env.GROK_MODEL || "grok-4.1-fast";
  return callOpenAICompat(
    "https://api.x.ai/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    userPrompt
  );
}

async function callGroq(systemPrompt, userPrompt) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  return callOpenAICompat(
    "https://api.groq.com/openai/v1/chat/completions",
    apiKey,
    model,
    systemPrompt,
    userPrompt
  );
}

async function callCohere(systemPrompt, userPrompt) {
  const apiKey = process.env.COHERE_API_KEY;
  if (!apiKey) throw new Error("COHERE_API_KEY not configured");
  const model = process.env.COHERE_MODEL || "command-r-08-2024";

  const resp = await fetchWithTimeout("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  const text = data?.message?.content?.[0]?.text?.trim();
  if (!text) throw new Error("Empty Cohere response");
  return text;
}

const LLM_CHAIN = [
  ["gemini", callGemini],
  ["openrouter", callOpenRouter],
  ["grok", callGrok],
  ["groq", callGroq],
  ["cohere", callCohere]
];

async function generateWithFallback(systemPrompt, userPrompt) {
  const errors = [];
  for (const [name, fn] of LLM_CHAIN) {
    try {
      const output = await fn(systemPrompt, userPrompt);
      if (output) return { output, provider: name };
    } catch (err) {
      errors.push(`${name}: ${err.name === "AbortError" ? "Timed out" : err.message}`);
    }
  }
  throw new Error(`All LLM providers failed -> ${errors.join(" | ")}`);
}

// ---------------------------------------------------------
// Router
// ---------------------------------------------------------

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  // GET /api/health
  if (path === "/api/health") {
    const configured = [
      ["gemini", process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY],
      ["openrouter", process.env.OPENROUTER_API_KEY],
      ["grok", process.env.XAI_API_KEY || process.env.GROK_API_KEY],
      ["groq", process.env.GROQ_API_KEY],
      ["cohere", process.env.COHERE_API_KEY]
    ]
      .filter(([, val]) => Boolean(val))
      .map(([name]) => name);

    return jsonResponse({
      status: "ok",
      service: "commentlens-netlify",
      configured_llms: configured
    });
  }

  // GET /api/llm-debug
  if (path === "/api/llm-debug") {
    const report = {};
    await Promise.all(
      LLM_CHAIN.map(async ([name, fn]) => {
        try {
          const out = await fn("Reply with OK.", "Say OK");
          report[name] = { ok: true, reply: out.slice(0, 30) };
        } catch (err) {
          report[name] = { ok: false, error: err.message };
        }
      })
    );
    return jsonResponse(report);
  }

  if (req.method !== "POST") {
    return jsonResponse({ detail: "Method not allowed" }, 405);
  }

  let body = {};
  try {
    body = await req.json();
  } catch (_) {
    return jsonResponse({ detail: "Invalid JSON body" }, 400);
  }

  // POST /api/summarize
  if (path === "/api/summarize") {
    const transcript = (body.transcript || "").trim();
    if (!transcript) {
      return jsonResponse({ detail: "Missing 'transcript' text." }, 400);
    }
    try {
      const { output, provider } = await generateWithFallback(
        SUMMARY_SYSTEM,
        SUMMARY_USER(transcript.slice(0, 40000))
      );
      return jsonResponse({
        success: true,
        video_id: body.url || null,
        summary: output,
        llm_provider: provider,
        cached: false
      });
    } catch (err) {
      return jsonResponse({ detail: err.message }, 502);
    }
  }

  // POST /api/translate
  if (path === "/api/translate") {
    const text = (body.text || "").trim();
    const targetLanguage = (body.target_language || "Hinglish").trim();
    if (!text) {
      return jsonResponse({ detail: "Missing 'text' field to translate." }, 400);
    }
    try {
      const { output, provider } = await generateWithFallback(
        TRANSLATE_SYSTEM,
        TRANSLATE_USER(targetLanguage, text.slice(0, 30000))
      );
      return jsonResponse({
        success: true,
        target_language: targetLanguage,
        translated_text: output,
        llm_provider: provider
      });
    } catch (err) {
      return jsonResponse({ detail: err.message }, 502);
    }
  }

  // POST /api/summarize-comments
  if (path === "/api/summarize-comments") {
    const comments = Array.isArray(body.comments) ? body.comments : [];
    const lines = [];

    for (const item of comments.slice(0, 150)) {
      if (item && typeof item === "object") {
        const txt = String(item.comment || item.text || "").trim();
        if (txt) {
          const tag = item.sentiment ? `[${item.sentiment}, ${item.likes || 0} likes] ` : "";
          lines.push(`- ${tag}${txt}`);
        }
      } else if (typeof item === "string" && item.trim()) {
        lines.push(`- ${item.trim()}`);
      }
    }

    if (!lines.length) {
      return jsonResponse({ detail: "Provide a non-empty 'comments' list." }, 400);
    }

    try {
      const { output, provider } = await generateWithFallback(
        COMMENTS_SUMMARY_SYSTEM,
        COMMENTS_SUMMARY_USER(lines.length, lines.join("\n").slice(0, 28000))
      );
      return jsonResponse({
        success: true,
        video_id: body.video_id || null,
        summary: output,
        llm_provider: provider,
        cached: false
      });
    } catch (err) {
      return jsonResponse({ detail: err.message }, 502);
    }
  }

  return jsonResponse({ detail: "Route not found" }, 404);
};