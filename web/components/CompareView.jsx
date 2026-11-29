"use client";

import { useState } from "react";
import Link from "next/link";

const VIDEO_ACCENTS = [
  { badge: "border-blue-500/40 bg-blue-500/15 text-blue-300", bar: "bg-blue-500", label: "Video 1" },
  { badge: "border-purple-500/40 bg-purple-500/15 text-purple-300", bar: "bg-purple-500", label: "Video 2" },
  { badge: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300", bar: "bg-cyan-400", label: "Video 3" }
];

function computeVibe(percentages = {}) {
  const pos = Number(percentages.Positive || 0);
  const neg = Number(percentages.Negative || 0);
  return Math.max(0, Math.min(100, Math.round(50 + (pos - neg) * 0.5)));
}

function renderSummaryLines(text) {
  if (!text) return null;
  return text.split(/\r?\n/).map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;
    if (trimmed.startsWith("#")) {
      return (
        <h4 key={i} className="mt-3 text-xs font-bold uppercase tracking-wider text-blue-300">
          {trimmed.replace(/^#+\s*/, "")}
        </h4>
      );
    }
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      return (
        <p key={i} className="pl-3 text-sm leading-relaxed text-slate-300">
          • {trimmed.slice(2).replace(/\*\*/g, "")}
        </p>
      );
    }
    return (
      <p key={i} className="text-sm leading-relaxed text-slate-300">
        {trimmed.replace(/\*\*/g, "")}
      </p>
    );
  });
}

export default function CompareView({ comparison, reports }) {
  const [copied, setCopied] = useState(false);

  const enriched = reports.map((r, idx) => {
    const sd = r.sentiment_data || {};
    const pct = sd.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
    const cnt = sd.counts || { Positive: 0, Neutral: 0, Negative: 0 };
    return {
      ...r,
      accent: VIDEO_ACCENTS[idx % VIDEO_ACCENTS.length],
      vibe: computeVibe(pct),
      pct,
      cnt,
      total: Number(sd.total_comments || 0),
      mood: sd.overall_mood || "Neutral",
      keywords: sd.top_keywords || [],
      topPos: sd.top_positive || [],
      topNeg: sd.top_negative || []
    };
  });

  const bestVibe = enriched.reduce((a, b) => (b.vibe > a.vibe ? b : a), enriched[0]);
  const mostPositive = enriched.reduce(
    (a, b) => (Number(b.pct.Positive || 0) > Number(a.pct.Positive || 0) ? b : a),
    enriched[0]
  );
  const lowestNegative = enriched.reduce(
    (a, b) => (Number(b.pct.Negative || 0) < Number(a.pct.Negative || 0) ? b : a),
    enriched[0]
  );

  async function handleCopy() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Top Bar */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-slate-300">
                ←
              </span>
              Dashboard
            </Link>
            <span className="text-slate-600">/</span>
            <Link href="/compare" className="text-sm font-semibold text-blue-300 hover:text-blue-200">
              New Comparison
            </Link>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleCopy}
              className="rounded-lg border border-blue-500/40 bg-blue-500/15 px-3.5 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-500/25"
            >
              {copied ? "Share Link Copied ✓" : "Copy Comparison Link"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-lg border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              Export PDF
            </button>
          </div>
        </div>

        {/* Title & Metadata */}
        <header className="mb-6">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-0.5 text-xs font-semibold text-blue-300">
            Head-to-Head Audience Comparison • {enriched.length} Videos
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            {comparison.title || "Video-vs-Video Sentiment Report"}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Generated{" "}
            {new Date(comparison.created_at).toLocaleString("en-IN", {
              dateStyle: "medium",
              timeStyle: "short"
            })}
          </p>
        </header>

        {/* Winner Highlights Strip */}
        <section className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Highest Vibe Score
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
              {bestVibe.vibe} <span className="text-xs font-medium text-slate-400">/ 100</span>
            </div>
            <p className="mt-1 truncate text-xs text-slate-300">{bestVibe.video_title}</p>
          </div>

          <div className="rounded-2xl border border-blue-500/25 bg-blue-500/[0.06] p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-300">
              Most Positive Audience
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
              {mostPositive.pct.Positive || 0}%
            </div>
            <p className="mt-1 truncate text-xs text-slate-300">{mostPositive.video_title}</p>
          </div>

          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Lowest Complaints
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-white">
              {lowestNegative.pct.Negative || 0}%{" "}
              <span className="text-xs font-medium text-slate-400">negative</span>
            </div>
            <p className="mt-1 truncate text-xs text-slate-300">{lowestNegative.video_title}</p>
          </div>
        </section>

        {/* Side-by-Side Video Scorecards */}
        <section
          className={`mb-6 grid gap-5 ${
            enriched.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"
          }`}
        >
          {enriched.map((vid) => {
            const isWinner = vid.id === bestVibe.id;
            return (
              <div
                key={vid.id}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-[#101420] ${
                  isWinner ? "border-emerald-500/45 shadow-lg shadow-emerald-950/30" : "border-white/10"
                }`}
              >
                <div className="relative h-40 w-full bg-black">
                  <img
                    src={vid.thumbnail_url || `https://i.ytimg.com/vi/${vid.video_id}/hqdefault.jpg`}
                    alt={vid.video_title || vid.video_id}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute left-2.5 top-2.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold backdrop-blur ${vid.accent.badge}`}
                  >
                    {vid.accent.label}
                  </span>
                  {isWinner && (
                    <span className="absolute right-2.5 top-2.5 rounded-full bg-emerald-500 px-2.5 py-0.5 text-[11px] font-bold text-slate-950">
                      Top Vibe ★
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <h2 className="line-clamp-2 text-sm font-bold text-white">
                    {vid.video_title || vid.video_id}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {vid.channel_name || "YouTube"} • {vid.total} comments
                  </p>

                  <div className="my-4 flex items-end justify-between rounded-xl border border-white/5 bg-white/[0.03] px-3.5 py-2.5">
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Vibe Score
                      </span>
                      <span className="text-2xl font-extrabold tabular-nums text-white">
                        {vid.vibe}
                      </span>
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                      {vid.mood}
                    </span>
                  </div>

                  {/* Mini sentiment split bars */}
                  <div className="space-y-2 text-xs">
                    {[
                      { k: "Positive", color: "bg-emerald-500", txt: "text-emerald-400" },
                      { k: "Neutral", color: "bg-amber-400", txt: "text-amber-300" },
                      { k: "Negative", color: "bg-rose-500", txt: "text-rose-400" }
                    ].map((s) => (
                      <div key={s.k}>
                        <div className="mb-1 flex justify-between">
                          <span className={s.txt}>{s.k}</span>
                          <span className="font-mono text-slate-300">
                            {vid.pct[s.k] || 0}% ({vid.cnt[s.k] || 0})
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                          <div
                            className={`h-full rounded-full ${s.color}`}
                            style={{ width: `${Math.min(100, Number(vid.pct[s.k] || 0))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3 text-xs">
                    <Link
                      href={`/report/${vid.id}`}
                      className="font-semibold text-blue-400 hover:text-blue-300"
                    >
                      Open Full Report →
                    </Link>
                    <a
                      href={`https://www.youtube.com/watch?v=${vid.video_id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-400 hover:text-white"
                    >
                      YouTube ↗
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* Grouped Sentiment Comparison Chart */}
        <section className="mb-6 rounded-2xl border border-white/10 bg-[#101420] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Side-by-Side Sentiment Matrix
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {enriched.map((vid) => (
                <span key={vid.id} className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className={`h-2.5 w-2.5 rounded-sm ${vid.accent.bar}`} />
                  {vid.accent.label}: {(vid.video_title || vid.video_id).slice(0, 24)}
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-3">
            {["Positive", "Neutral", "Negative"].map((metric) => (
              <div key={metric} className="rounded-xl border border-white/5 bg-white/[0.02] p-4">
                <div className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300">
                  {metric} Share
                </div>
                <div className="flex h-36 items-end justify-around gap-3 border-b border-white/10 pb-2">
                  {enriched.map((vid) => {
                    const val = Number(vid.pct[metric] || 0);
                    return (
                      <div key={vid.id} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-slate-200">
                          {val}%
                        </span>
                        <div className="flex h-24 w-full max-w-[44px] items-end rounded-t-md bg-white/5">
                          <div
                            className={`w-full rounded-t-md ${vid.accent.bar}`}
                            style={{ height: `${Math.max(4, Math.min(100, val))}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-400">{vid.accent.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* AI Competitor Gap Insights */}
        {comparison.ai_diff_summary && (
          <section className="mb-6 rounded-2xl border border-blue-500/25 bg-gradient-to-b from-[#131a2c] to-[#101420] p-5">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-300">
              AI Cross-Video Audience Insights
            </h2>
            <div>{renderSummaryLines(comparison.ai_diff_summary)}</div>
          </section>
        )}

        {/* Trending Keywords & Top Complaints Comparison */}
        <section
          className={`grid gap-5 ${
            enriched.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"
          }`}
        >
          {enriched.map((vid) => (
            <div key={vid.id} className="rounded-2xl border border-white/10 bg-[#101420] p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${vid.accent.badge}`}>
                  {vid.accent.label}
                </span>
                <span className="truncate text-xs font-semibold text-slate-300">
                  {vid.video_title}
                </span>
              </div>

              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Top Keywords
              </h3>
              <div className="mb-4 flex flex-wrap gap-1.5">
                {vid.keywords.length ? (
                  vid.keywords.slice(0, 7).map((kw) => {
                    const pillTone =
                      kw.sentiment === "Positive"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : kw.sentiment === "Negative"
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                        : "border-white/10 bg-white/5 text-slate-300";
                    return (
                      <span
                        key={kw.word}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] ${pillTone}`}
                      >
                        {kw.word} ({kw.count})
                      </span>
                    );
                  })
                ) : (
                  <span className="text-xs text-slate-500">No repeated keywords</span>
                )}
              </div>

              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-rose-400">
                Standout Negative Comment
              </h3>
              <p className="rounded-xl border border-white/5 bg-white/[0.03] p-3 text-xs leading-relaxed text-slate-300">
                {vid.topNeg[0]?.comment || "No strongly negative comments detected."}
              </p>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}