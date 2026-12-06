import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

export const maxDuration = 30;

function detectCloudMeta(rawUrl, idx) {
  const lower = rawUrl.toLowerCase();
  if (lower.includes("vercel.app")) {
    return { id: "vercel", name: "Vercel", role: "Primary No-Sleep LLM API", tier: "Serverless" };
  }
  if (lower.includes("netlify.app")) {
    return { id: "netlify", name: "Netlify", role: "Edge/Function Backup API", tier: "Serverless" };
  }
  if (lower.includes("onrender.com")) {
    return { id: "render", name: "Render", role: "Pre-Warmed Container API", tier: "Free Container" };
  }
  if (lower.includes("modal.run")) {
    return { id: "modal-llm", name: "Modal Video API", role: "Serverless Python Backup", tier: "Serverless" };
  }
  if (lower.includes("on.aws")) {
    return { id: "aws", name: "AWS Lambda", role: "Emergency Cloud Failover", tier: "Serverless" };
  }
  return { id: `cloud-${idx + 1}`, name: `Cloud Host ${idx + 1}`, role: "LLM Failover Node", tier: "HTTP API" };
}

async function probeLlmHost(rawUrl, idx) {
  const base = rawUrl.replace(/\/+$/, "");
  const meta = detectCloudMeta(base, idx);
  const start = performance.now();

  try {
    const resp = await fetch(`${base}/api/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Math.round(performance.now() - start);
    const body = await resp.json().catch(() => ({}));
    const ok = resp.ok && (body.status === "ok" || body.ok === true);

    return {
      ...meta,
      url: base,
      status: ok ? (latencyMs > 3000 ? "degraded" : "operational") : "down",
      http_status: resp.status,
      latency_ms: latencyMs,
      configured_llms: Array.isArray(body.configured_llms) ? body.configured_llms : [],
      note: ok ? (latencyMs > 3000 ? "Slow cold start" : "Healthy") : `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      ...meta,
      url: base,
      status: "down",
      http_status: 0,
      latency_ms: Math.round(performance.now() - start),
      configured_llms: [],
      note: err.name === "TimeoutError" ? "Timed out (8s — likely sleeping)" : err.message || "Unreachable",
    };
  }
}

async function probeSentimentBackends() {
  const checks = [];

  // 1. Modal ONNX INT8 endpoint (GET returns 405 Method Not Allowed when gateway is live without burning YT quota)
  const modalUrl = (process.env.MODAL_ANALYZE_URL || "").trim();
  if (modalUrl) {
    checks.push(
      (async () => {
        const start = performance.now();
        try {
          const resp = await fetch(modalUrl, {
            method: "GET",
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          const latencyMs = Math.round(performance.now() - start);
          const alive = resp.status < 500;
          return {
            id: "modal-ml",
            name: "Modal (ONNX INT8)",
            role: "Primary XLM-RoBERTa Sentiment Engine",
            status: alive ? "operational" : "down",
            http_status: resp.status,
            latency_ms: latencyMs,
            note: alive ? "Endpoint reachable (0 quota probe)" : `HTTP ${resp.status}`,
          };
        } catch (err) {
          return {
            id: "modal-ml",
            name: "Modal (ONNX INT8)",
            role: "Primary XLM-RoBERTa Sentiment Engine",
            status: "down",
            http_status: 0,
            latency_ms: Math.round(performance.now() - start),
            note: err.name === "TimeoutError" ? "Timed out (8s)" : "Unreachable",
          };
        }
      })()
    );
  }

  // 2. Hugging Face Space (check /config so ZeroGPU quota is not consumed)
  const hfUrl = (process.env.HF_SPACE_URL || "").trim().replace(/\/+$/, "");
  if (hfUrl) {
    checks.push(
      (async () => {
        const start = performance.now();
        try {
          const resp = await fetch(`${hfUrl}/config`, {
            method: "GET",
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          const latencyMs = Math.round(performance.now() - start);
          const alive = resp.ok || resp.status < 500;
          return {
            id: "hf-space",
            name: "Hugging Face Space",
            role: "ZeroGPU Sentiment Failover",
            status: alive ? (latencyMs > 3000 ? "degraded" : "operational") : "down",
            http_status: resp.status,
            latency_ms: latencyMs,
            note: alive ? "Space awake (0 GPU quota probe)" : `HTTP ${resp.status}`,
          };
        } catch (err) {
          return {
            id: "hf-space",
            name: "Hugging Face Space",
            role: "ZeroGPU Sentiment Failover",
            status: "down",
            http_status: 0,
            latency_ms: Math.round(performance.now() - start),
            note: err.name === "TimeoutError" ? "Timed out (Space sleeping)" : "Unreachable",
          };
        }
      })()
    );
  }

  return Promise.all(checks);
}

async function probeRedis() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (!url || !token) {
    return {
      id: "upstash-redis",
      name: "Upstash Redis",
      role: "Shared Global Cache (<100ms hits)",
      status: "unconfigured",
      latency_ms: 0,
      note: "UPSTASH_REDIS_REST_URL not set",
    };
  }

  const start = performance.now();
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["PING"]),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    const latencyMs = Math.round(performance.now() - start);
    const data = await resp.json().catch(() => ({}));
    const ok = resp.ok && data.result === "PONG";

    return {
      id: "upstash-redis",
      name: "Upstash Redis",
      role: "Shared Global Cache (<100ms hits)",
      status: ok ? "operational" : "down",
      latency_ms: latencyMs,
      note: ok ? "PONG verified" : `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      id: "upstash-redis",
      name: "Upstash Redis",
      role: "Shared Global Cache (<100ms hits)",
      status: "down",
      latency_ms: Math.round(performance.now() - start),
      note: err.name === "TimeoutError" ? "Timed out (4s)" : "Connection failed",
    };
  }
}

async function probeSupabase() {
  const start = performance.now();
  try {
    const supabase = getSupabase();
    const [repRes, cmpRes] = await Promise.all([
      supabase.from("reports").select("id", { count: "exact", head: true }),
      supabase.from("comparisons").select("id", { count: "exact", head: true }),
    ]);
    const latencyMs = Math.round(performance.now() - start);
    if (repRes.error) throw new Error(repRes.error.message);

    return {
      id: "supabase",
      name: "Supabase PostgreSQL",
      role: "Reports & Comparisons Store",
      status: "operational",
      latency_ms: latencyMs,
      reports_count: repRes.count ?? 0,
      comparisons_count: cmpRes.count ?? 0,
      note: `${repRes.count ?? 0} reports • ${cmpRes.count ?? 0} comparisons`,
    };
  } catch (err) {
    return {
      id: "supabase",
      name: "Supabase PostgreSQL",
      role: "Reports & Comparisons Store",
      status: "down",
      latency_ms: Math.round(performance.now() - start),
      reports_count: 0,
      comparisons_count: 0,
      note: err.message || "Query failed",
    };
  }
}

async function runDeepLlmProbe(healthyHosts) {
  const target = healthyHosts[0];
  if (!target) {
    return { probed: false, via_host: null, providers: {} };
  }

  const start = performance.now();
  try {
    const resp = await fetch(`${target.url}/api/llm-debug`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(18000),
    });
    const latencyMs = Math.round(performance.now() - start);
    const data = await resp.json().catch(() => ({}));
    return {
      probed: resp.ok,
      via_host: target.name,
      total_latency_ms: latencyMs,
      providers: data || {},
    };
  } catch (err) {
    return {
      probed: false,
      via_host: target.name,
      error: err.message || "Deep LLM probe failed",
      providers: {},
    };
  }
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const deep = searchParams.get("deep") === "1";

  const llmUrls = (process.env.LLM_BACKEND_URLS || "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => u && !u.includes("YOUR-"));

  const [llmHosts, mlBackends, redis, supabase] = await Promise.all([
    Promise.all(llmUrls.map((u, idx) => probeLlmHost(u, idx))),
    probeSentimentBackends(),
    probeRedis(),
    probeSupabase(),
  ]);

  const healthyLlmHosts = llmHosts.filter((h) => h.status === "operational" || h.status === "degraded");
  const llmDebug = deep ? await runDeepLlmProbe(healthyLlmHosts) : null;

  // Build unified 4-LLM failover list
  const configuredSet = new Set(
    llmHosts.flatMap((h) => (h.configured_llms || []).map((name) => name.toLowerCase()))
  );

  const llmChain = [
    { key: "gemini", name: "Google Gemini", priority: "#1 Primary", role: "Fast summaries & translations" },
    { key: "openrouter", name: "OpenRouter", priority: "#2 Fallback", role: "Auto-routed free LLM pool" },
    { key: "groq", name: "Groq LPU", priority: "#3 Fallback", role: "Sub-second inference backup" },
    { key: "cohere", name: "Cohere", priority: "#4 Last Resort", role: "Final reliability safety net" },
  ].map((item) => {
    const live = llmDebug?.providers?.[item.key];
    let status = configuredSet.has(item.key) ? "configured" : "unknown";
    let detail = configuredSet.has(item.key)
      ? "Configured on active cloud hosts"
      : "Run Deep LLM Probe to verify live key";

    if (live) {
      status = live.ok ? "operational" : "down";
      detail = live.ok ? `Live reply: "${live.reply || "OK"}"` : (live.error || "Key check failed").slice(0, 120);
    }

    return { ...item, status, detail };
  });

  const allNodes = [...llmHosts, ...mlBackends, redis, supabase];
  const healthyCount = allNodes.filter((n) => n.status === "operational" || n.status === "degraded").length;
  const totalCount = allNodes.length;

  let overall = "operational";
  if (healthyCount === 0) overall = "outage";
  else if (healthyCount < totalCount) overall = "degraded";

  return NextResponse.json(
    {
      checked_at: new Date().toISOString(),
      overall,
      summary: {
        healthy_nodes: healthyCount,
        total_nodes: totalCount,
        reports_count: supabase.reports_count || 0,
        comparisons_count: supabase.comparisons_count || 0,
        redis_latency_ms: redis.latency_ms || 0,
        deep_probe_host: llmDebug?.via_host || null,
      },
      llm_hosts: llmHosts,
      ml_backends: mlBackends,
      infrastructure: [redis, supabase],
      llm_chain: llmChain,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}