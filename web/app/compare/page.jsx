"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function ComparePage() {
  const router = useRouter();
  const [urls, setUrls] = useState(["", ""]);
  const [title, setTitle] = useState("");
  const [maxComments, setMaxComments] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    fetch("/api/compare")
      .then((r) => r.json())
      .then((d) => setRecent(d.comparisons || []))
      .catch(() => {});
  }, []);

  function updateUrl(index, value) {
    setUrls((prev) => prev.map((u, i) => (i === index ? value : u)));
  }

  function toggleThirdVideo() {
    setUrls((prev) => (prev.length === 2 ? [...prev, ""] : prev.slice(0, 2)));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const cleaned = urls.map((u) => u.trim()).filter(Boolean);
    if (cleaned.length < 2) {
      setError("Enter at least 2 YouTube video URLs or IDs.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const resp = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          urls: cleaned,
          title: title.trim(),
          max_comments: Number(maxComments)
        })
      });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        throw new Error(data.error || `Comparison failed (${resp.status})`);
      }
      router.push(`/compare/${data.id}`);
    } catch (err) {
      setError(err.message || "Could not compare these videos.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <div className="mb-8 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-slate-300">
              ←
            </span>
            Single Video Analyser
          </Link>
        </div>

        <header className="mb-8 text-center">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-xs font-semibold text-purple-300">
            Competitor & Video-vs-Video Matrix
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Compare audience sentiment side by side
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-400">
            Paste 2 or 3 YouTube links to benchmark Vibe Scores, positive/negative splits, trending keywords, and AI audience gaps in one shareable report.
          </p>
        </header>

        <form
          onSubmit={handleSubmit}
          className="mb-12 space-y-4 rounded-2xl border border-white/10 bg-[#101420] p-5 shadow-2xl"
        >
          <div className="space-y-3">
            {urls.map((val, idx) => (
              <div key={idx}>
                <label className="mb-1 block text-xs font-semibold text-slate-400">
                  Video {idx + 1} URL or ID
                </label>
                <input
                  type="text"
                  value={val}
                  onChange={(e) => updateUrl(idx, e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or 11-char ID"
                  className="w-full rounded-xl border border-white/10 bg-[#090b10] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  disabled={loading}
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={toggleThirdVideo}
              disabled={loading}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10"
            >
              {urls.length === 2 ? "+ Add 3rd Competitor Video" : "− Remove 3rd Video"}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional title (e.g. React vs Vue 2026)"
                className="rounded-xl border border-white/10 bg-[#090b10] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none sm:w-56"
                disabled={loading}
              />
              <select
                value={maxComments}
                onChange={(e) => setMaxComments(Number(e.target.value))}
                className="rounded-xl border border-white/10 bg-[#090b10] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                disabled={loading}
              >
                <option value={50}>Top 50 / video</option>
                <option value={100}>Top 100 / video</option>
                <option value={150}>Top 150 / video</option>
                <option value={200}>Top 200 / video</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            {loading ? "Running parallel sentiment analysis & AI comparison..." : "Compare Videos"}
          </button>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}
        </form>

        {/* Recent Saved Comparisons */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Recent Comparisons
            </h2>
            <span className="text-xs text-slate-500">{recent.length} saved</span>
          </div>

          {recent.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#101420]/50 p-8 text-center text-sm text-slate-500">
              No comparisons saved yet. Paste 2–3 YouTube URLs above to benchmark them.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {recent.map((item) => (
                <Link
                  key={item.id}
                  href={`/compare/${item.id}`}
                  className="group rounded-2xl border border-white/10 bg-[#101420] p-4 transition hover:border-blue-500/40"
                >
                  <div className="mb-3 flex -space-x-2 overflow-hidden">
                    {(item.videos || []).map((v) => (
                      <img
                        key={v.id}
                        src={v.thumbnail_url || `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`}
                        alt={v.video_title || v.video_id}
                        className="h-12 w-20 rounded-lg border-2 border-[#101420] object-cover"
                      />
                    ))}
                  </div>
                  <h3 className="line-clamp-2 text-sm font-bold text-slate-100 group-hover:text-blue-300">
                    {item.title || "Video Comparison"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {(item.report_ids || []).length} videos •{" "}
                    {new Date(item.created_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}