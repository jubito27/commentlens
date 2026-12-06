"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

const STATUS_STYLES = {
  operational: {
    dot: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]",
    badge: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
    label: "Operational",
  },
  configured: {
    dot: "bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.65)]",
    badge: "border-blue-500/35 bg-blue-500/10 text-blue-300",
    label: "Configured",
  },
  degraded: {
    dot: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]",
    badge: "border-amber-500/35 bg-amber-500/10 text-amber-300",
    label: "Degraded",
  },
  down: {
    dot: "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]",
    badge: "border-rose-500/35 bg-rose-500/10 text-rose-300",
    label: "Down",
  },
  unconfigured: {
    dot: "bg-slate-500",
    badge: "border-white/10 bg-white/5 text-slate-400",
    label: "Not Set",
  },
  unknown: {
    dot: "bg-slate-500",
    badge: "border-white/10 bg-white/5 text-slate-400",
    label: "Standby",
  },
};

function latencyTone(ms) {
  if (!ms) return "text-slate-400";
  if (ms < 500) return "text-emerald-400";
  if (ms < 2000) return "text-amber-300";
  return "text-rose-400";
}

function latencyBarWidth(ms) {
  if (!ms) return 0;
  return Math.max(8, Math.min(100, Math.round((ms / 3000) * 100)));
}

function StatusCard({ item }) {
  const st = STATUS_STYLES[item.status] || STATUS_STYLES.unknown;
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#101420] p-4 transition hover:border-white/20">
      <div>
        <div className="mb-2 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
            <div>
              <h3 className="text-sm font-bold text-white">{item.name}</h3>
              <p className="text-[11px] text-slate-400">{item.role}</p>
            </div>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.badge}`}>
            {st.label}
          </span>
        </div>

        <p className="mt-2 text-xs text-slate-300">{item.note}</p>

        {item.configured_llms?.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {item.configured_llms.map((llm) => (
              <span
                key={llm}
                className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300"
              >
                {llm}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 border-t border-white/5 pt-3">
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="text-slate-500">Response Latency</span>
          <span className={`font-mono font-semibold tabular-nums ${latencyTone(item.latency_ms)}`}>
            {item.latency_ms ? `${item.latency_ms} ms` : "—"}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              item.status === "down"
                ? "bg-rose-500"
                : item.latency_ms > 2000
                ? "bg-amber-400"
                : "bg-emerald-500"
            }`}
            style={{ width: `${latencyBarWidth(item.latency_ms)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export default function StatusPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deepLoading, setDeepLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [error, setError] = useState("");

  const fetchStatus = useCallback(async ({ deep = false } = {}) => {
    if (deep) setDeepLoading(true);
    else setLoading(true);
    setError("");

    try {
      const resp = await fetch(`/api/status${deep ? "?deep=1" : ""}`, { cache: "no-store" });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      setData(json);
    } catch (err) {
      setError(err.message || "Could not reach telemetry endpoint.");
    } finally {
      setLoading(false);
      setDeepLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus({ deep: false });
  }, [fetchStatus]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => fetchStatus({ deep: false }), 30000);
    return () => clearInterval(id);
  }, [autoRefresh, fetchStatus]);

  const bannerConfig =
    data?.overall === "operational"
      ? {
          wrap: "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-200",
          dot: "bg-emerald-400",
          title: "All Multi-Cloud Systems Operational",
        }
      : data?.overall === "outage"
      ? {
          wrap: "border-rose-500/35 bg-rose-500/[0.08] text-rose-200",
          dot: "bg-rose-500",
          title: "Major Service Outage Detected",
        }
      : {
          wrap: "border-amber-500/35 bg-amber-500/[0.08] text-amber-200",
          dot: "bg-amber-400",
          title: "Partial Cloud Degradation (Failover Active)",
        };

  return (
    <main className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Top Navigation */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-slate-300">
                ←
              </span>
              CommentLens
            </Link>
            <span className="text-slate-600">/</span>
            <span className="text-sm font-semibold text-emerald-300">Live Telemetry</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                autoRefresh
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {autoRefresh ? "Auto-Refresh: ON (30s)" : "Auto-Refresh: OFF"}
            </button>
            <button
              type="button"
              onClick={() => fetchStatus({ deep: false })}
              disabled={loading || deepLoading}
              className="rounded-lg border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
            >
              {loading ? "Checking…" : "Refresh Checks"}
            </button>
            <button
              type="button"
              onClick={() => fetchStatus({ deep: true })}
              disabled={loading || deepLoading}
              className="rounded-lg border border-blue-500/40 bg-blue-500/15 px-3.5 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-500/25 disabled:opacity-50"
            >
              {deepLoading ? "Probing 4 LLMs…" : "Run Deep LLM Probe"}
            </button>
          </div>
        </div>

        {/* Header */}
        <header className="mb-6">
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Multi-Cloud Status & Failover Telemetry
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Real-time health, round-trip latency, and active provider status across CommentLens's 5 cloud hosts, ML inference engines, Redis cache, and 4-LLM chain.
          </p>
        </header>

        {error && (
          <div className="mb-6 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Loading Skeleton */}
        {!data && loading && (
          <div className="grid gap-4 sm:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-36 animate-pulse rounded-2xl border border-white/5 bg-[#101420]" />
            ))}
          </div>
        )}

        {data && (
          <>
            {/* Overall Banner */}
            <section
              className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4 ${bannerConfig.wrap}`}
            >
              <div className="flex items-center gap-3">
                <span className={`h-3 w-3 rounded-full ${bannerConfig.dot}`} />
                <span className="text-sm font-bold sm:text-base">{bannerConfig.title}</span>
              </div>
              <span className="font-mono text-xs opacity-80">
                Checked{" "}
                {new Date(data.checked_at).toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            </section>

            {/* KPI Strip */}
            <section className="mb-8 grid gap-4 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-[#101420] p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Healthy Nodes
                </span>
                <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                  {data.summary.healthy_nodes}{" "}
                  <span className="text-sm font-medium text-slate-400">/ {data.summary.total_nodes}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#101420] p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Global Redis Cache
                </span>
                <div className={`mt-1 text-2xl font-extrabold tabular-nums ${latencyTone(data.summary.redis_latency_ms)}`}>
                  {data.summary.redis_latency_ms ? `${data.summary.redis_latency_ms} ms` : "Offline"}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#101420] p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Saved Web Reports
                </span>
                <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                  {data.summary.reports_count}
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#101420] p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Video Comparisons
                </span>
                <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                  {data.summary.comparisons_count}
                </div>
              </div>
            </section>

            {/* 5 Cloud LLM Hosts */}
            <section className="mb-8">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  5-Cloud LLM Failover Hosts
                </h2>
                <span className="text-xs text-slate-500">Order: Primary → Emergency Backup</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.llm_hosts.map((host) => (
                  <StatusCard key={host.id} item={host} />
                ))}
              </div>
            </section>

            {/* ML Sentiment Engines + Core Infrastructure */}
            <section className="mb-8">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                ML Sentiment Backends & Shared Data Layer
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[...data.ml_backends, ...data.infrastructure].map((item) => (
                  <StatusCard key={item.id} item={item} />
                ))}
              </div>
            </section>

            {/* 4-LLM Failover Chain */}
            <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    4-LLM Provider Failover Chain
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {data.summary.deep_probe_host
                      ? `Live key verification executed via ${data.summary.deep_probe_host}`
                      : "Click 'Run Deep LLM Probe' above to test live API keys end-to-end"}
                  </p>
                </div>
                <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 font-mono text-[11px] text-blue-300">
                  Gemini → OpenRouter → Groq → Cohere
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.llm_chain.map((llm) => {
                  const st = STATUS_STYLES[llm.status] || STATUS_STYLES.unknown;
                  return (
                    <div
                      key={llm.key}
                      className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold text-slate-400">
                          {llm.priority}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${st.badge}`}>
                          {st.label}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white">{llm.name}</h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">{llm.role}</p>
                      <p className="mt-2 line-clamp-2 font-mono text-[11px] text-slate-300">
                        {llm.detail}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}