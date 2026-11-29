"use client";

import { useState } from "react";
import Link from "next/link";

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

export default function ReportView({ report }) {
  const [copied, setCopied] = useState(false);

  const data = report.sentiment_data || {};
  const pct = data.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
  const cnt = data.counts || { Positive: 0, Neutral: 0, Negative: 0 };
  const vibe = computeVibe(pct);
  const keywords = data.top_keywords || [];
  const timeline = data.timeline || [];
  const topPos = data.top_positive || [];
  const topNeg = data.top_negative || [];

  // Semi-circle gauge arc math (radius 80, half-circumference ~251.3)
  const arcLen = 251.33;
  const dashOffset = arcLen - (arcLen * vibe) / 100;

  async function handleCopyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {/* Top Nav */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/20 text-blue-400">
              ←
            </span>
            CommentLens Dashboard
          </Link>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleCopyLink}
              className="rounded-lg border border-blue-500/40 bg-blue-500/15 px-3.5 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-500/25"
            >
              {copied ? "Link Copied ✓" : "Copy Share Link"}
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

        {/* Video Hero Card */}
        <section className="mb-6 flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#101420] p-5 sm:flex-row sm:items-center">
          <a
            href={`https://www.youtube.com/watch?v=${report.video_id}`}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 overflow-hidden rounded-xl border border-white/10"
          >
            <img
              src={report.thumbnail_url || `https://i.ytimg.com/vi/${report.video_id}/hqdefault.jpg`}
              alt={report.video_title || report.video_id}
              className="h-28 w-48 object-cover"
            />
          </a>
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-emerald-300">
                {report.video_id}
              </span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
                {data.total_comments || 0} comments
              </span>
              {report.provider && (
                <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-blue-300">
                  Via {report.provider}
                </span>
              )}
            </div>
            <h1 className="text-lg font-bold leading-snug text-white sm:text-xl">
              {report.video_title || `YouTube Video ${report.video_id}`}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {report.channel_name || "YouTube"} • Generated{" "}
              {new Date(report.created_at).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short"
              })}
            </p>
          </div>
        </section>

        {/* Top Charts Grid */}
        <div className="mb-6 grid gap-5 md:grid-cols-2">
          {/* Vibe Score Gauge */}
          <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Audience Vibe Meter
              </h2>
              <span className="text-xs font-semibold text-slate-300">
                Mood: {data.overall_mood || "Neutral"}
              </span>
            </div>

            <div className="relative mx-auto flex max-w-[260px] flex-col items-center">
              <svg viewBox="0 0 200 115" className="w-full">
                <defs>
                  <linearGradient id="webVibeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#ef4444" />
                    <stop offset="50%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#22c55e" />
                  </linearGradient>
                </defs>
                <path
                  d="M 20 100 A 80 80 0 0 1 180 100"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="14"
                  strokeLinecap="round"
                />
                <path
                  d="M 20 100 A 80 80 0 0 1 180 100"
                  fill="none"
                  stroke="url(#webVibeGrad)"
                  strokeWidth="14"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="-mt-12 text-center">
                <div className="text-4xl font-extrabold tabular-nums text-white">{vibe}</div>
                <div className="text-xs font-semibold text-slate-400">out of 100</div>
              </div>
              <div className="mt-3 flex w-full justify-between text-[11px] text-slate-500">
                <span>Negative</span>
                <span>Balanced</span>
                <span>Positive</span>
              </div>
            </div>
          </section>

          {/* Sentiment Breakdown Bars */}
          <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#101420] p-5">
            <h2 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">
              Sentiment Breakdown
            </h2>

            <div className="space-y-4">
              {[
                { key: "Positive", color: "bg-emerald-500", text: "text-emerald-400" },
                { key: "Neutral", color: "bg-amber-400", text: "text-amber-300" },
                { key: "Negative", color: "bg-rose-500", text: "text-rose-400" }
              ].map((item) => (
                <div key={item.key}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className={`font-semibold ${item.text}`}>{item.key}</span>
                    <span className="font-mono text-xs text-slate-300">
                      {pct[item.key] || 0}% ({cnt[item.key] || 0})
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full ${item.color}`}
                      style={{ width: `${Math.min(100, Number(pct[item.key] || 0))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* AI Comment Summary */}
        {report.comments_summary && (
          <section className="mb-6 rounded-2xl border border-blue-500/20 bg-gradient-to-b from-[#131a2c] to-[#101420] p-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-blue-300">
                AI Comment Summary & Key Themes
              </h2>
              {report.llm_provider && (
                <span className="rounded-full border border-blue-400/30 bg-blue-500/10 px-2.5 py-0.5 text-[11px] text-blue-200">
                  {report.llm_provider}
                </span>
              )}
            </div>
            <div>{renderSummaryLines(report.comments_summary)}</div>
          </section>
        )}

        {/* Keywords & Timeline Row */}
        {(keywords.length > 0 || timeline.length > 0) && (
          <div className="mb-6 grid gap-5 md:grid-cols-2">
            {keywords.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
                <h2 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Top Trending Keywords
                </h2>
                <div className="space-y-2.5">
                  {keywords.slice(0, 8).map((kw) => {
                    const maxCount = keywords[0]?.count || 1;
                    const widthPct = Math.max(8, Math.round((kw.count / maxCount) * 100));
                    const barColor =
                      kw.sentiment === "Positive"
                        ? "bg-emerald-500/80"
                        : kw.sentiment === "Negative"
                        ? "bg-rose-500/80"
                        : "bg-blue-500/80";
                    return (
                      <div key={kw.word} className="flex items-center gap-3 text-xs">
                        <span className="w-24 truncate font-medium text-slate-200">{kw.word}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${widthPct}%` }} />
                        </div>
                        <span className="w-8 text-right font-mono text-slate-400">{kw.count}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {timeline.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
                <h2 className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Sentiment Over Time
                </h2>
                <div className="space-y-2.5">
                  {timeline.slice(-7).map((pt) => (
                    <div key={pt.label} className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-400">
                        <span>{pt.label}</span>
                        <span className="font-mono">{pt.total} comments</span>
                      </div>
                      <div className="flex h-2.5 overflow-hidden rounded-full bg-white/5">
                        <div className="bg-emerald-500" style={{ width: `${pt.pos_pct || 0}%` }} />
                        <div className="bg-amber-400" style={{ width: `${pt.neu_pct || 0}%` }} />
                        <div className="bg-rose-500" style={{ width: `${pt.neg_pct || 0}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Top Positive & Negative Comments */}
        <div className="grid gap-5 md:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-400">
              Top Positive Comments
            </h2>
            <ul className="space-y-3">
              {topPos.length ? (
                topPos.map((c, idx) => (
                  <li key={idx} className="rounded-xl border border-white/5 bg-white/[0.03] p-3 text-sm text-slate-200">
                    <p>{c.comment}</p>
                    <span className="mt-1.5 block font-mono text-[11px] text-emerald-400/80">
                      Confidence: {Math.round((c.confidence || 0) * 100)}%
                    </span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No strongly positive comments detected.</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#101420] p-5">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-rose-400">
              Top Negative Comments
            </h2>
            <ul className="space-y-3">
              {topNeg.length ? (
                topNeg.map((c, idx) => (
                  <li key={idx} className="rounded-xl border border-white/5 bg-white/[0.03] p-3 text-sm text-slate-200">
                    <p>{c.comment}</p>
                    <span className="mt-1.5 block font-mono text-[11px] text-rose-400/80">
                      Confidence: {Math.round((c.confidence || 0) * 100)}%
                    </span>
                  </li>
                ))
              ) : (
                <li className="text-xs text-slate-500">No strongly negative comments detected.</li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}