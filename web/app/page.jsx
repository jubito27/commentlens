"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function HomePage() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [maxComments, setMaxComments] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);

  useEffect(() => {
    fetch("/api/reports")
      .then((r) => r.json())
      .then((d) => setHistory(d.reports || []))
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setError("");

    try {
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), max_comments: Number(maxComments) })
      });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        throw new Error(data.error || `Request failed (${resp.status})`);
      }
      router.push(`/report/${data.id}`);
    } catch (err) {
      setError(err.message || "Could not analyse this video.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        {/* Hero */}
        <header className="mb-10 text-center">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-300">
            CommentLens Web Dashboard
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            See the real mood behind any YouTube video
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-400 sm:text-base">
            Paste any YouTube video or Shorts link to run multilingual sentiment analytics, AI theme summaries, and get a permanent shareable report link—no extension required.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              href="/compare"
              className="inline-flex items-center gap-2 rounded-xl border border-purple-500/35 bg-purple-500/10 px-4 py-2 text-xs font-semibold text-purple-200 transition hover:bg-purple-500/20"
            >
              Compare 2–3 Videos Side-by-Side →
            </Link>
            <Link
              href="/status"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Live Cloud Status
            </Link>
          </div>
        </header>

        {/* URL Analyser Form */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto mb-12 max-w-3xl rounded-2xl border border-white/10 bg-[#101420] p-4 shadow-2xl"
        >
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste YouTube URL, Shorts link, or 11-char video ID..."
              className="flex-1 rounded-xl border border-white/10 bg-[#090b10] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              disabled={loading}
            />
            <select
              value={maxComments}
              onChange={(e) => setMaxComments(Number(e.target.value))}
              className="rounded-xl border border-white/10 bg-[#090b10] px-3 py-3 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
              disabled={loading}
            >
              <option value={50}>Top 50</option>
              <option value={100}>Top 100</option>
              <option value={150}>Top 150</option>
              <option value={200}>Top 200</option>
            </select>
            <button
              type="submit"
              disabled={loading || !url.trim()}
              className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              {loading ? "Analysing..." : "Analyse"}
            </button>
          </div>

          {error && (
            <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
        </form>

        {/* Recent Saved Reports */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">
              Recent Shareable Reports
            </h2>
            <span className="text-xs text-slate-500">{history.length} saved</span>
          </div>

          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#101420]/50 p-10 text-center text-sm text-slate-500">
              No reports saved yet. Paste a YouTube link above to generate your first shareable report.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {history.map((item) => {
                const pct = item.sentiment_data?.percentages || {};
                const mood = item.sentiment_data?.overall_mood || "Neutral";
                return (
                  <Link
                    key={item.id}
                    href={`/report/${item.id}`}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-[#101420] transition hover:border-blue-500/40"
                  >
                    <div className="relative h-36 w-full overflow-hidden bg-black">
                      <img
                        src={item.thumbnail_url || `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`}
                        alt={item.video_title || item.video_id}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                      <span className="absolute right-2 top-2 rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
                        {mood}
                      </span>
                    </div>
                    <div className="p-4">
                      <h3 className="line-clamp-2 text-sm font-semibold text-slate-100 group-hover:text-blue-300">
                        {item.video_title || item.video_id}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">{item.channel_name || "YouTube"}</p>
                      <div className="mt-3 flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-emerald-400">+{pct.Positive || 0}%</span>
                        <span className="text-amber-300">~{pct.Neutral || 0}%</span>
                        <span className="text-rose-400">-{pct.Negative || 0}%</span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <footer className="border-t border-white/5 py-6 text-center text-xs text-slate-500">
        <Link href="/privacy" className="hover:text-slate-300">Privacy Policy</Link>
        <span className="mx-2">•</span>
        <Link href="/status" className="hover:text-slate-300">System Status</Link>
      </footer>
    </main>
  );
}