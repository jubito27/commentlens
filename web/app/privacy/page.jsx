import Link from "next/link";

export const metadata = {
  title: "Privacy Policy — CommentLens",
  description: "How CommentLens handles YouTube video IDs, transcripts, local cache, and shared web reports.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#090b10] text-slate-100">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-8 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 text-slate-300">
              ←
            </span>
            Back to CommentLens
          </Link>
          <span className="text-xs text-slate-500">Last updated: December 2026</span>
        </div>

        <article className="space-y-6 rounded-2xl border border-white/10 bg-[#101420] p-6 sm:p-8">
          <header className="border-b border-white/10 pb-5">
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              CommentLens Privacy Policy
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              CommentLens is an open-source YouTube comment sentiment and video summarisation tool. We collect only the minimum video metadata required to run your requested analysis.
            </p>
          </header>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Data We Process (On-Demand Only)</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              CommentLens only runs when you explicitly trigger an analysis, transcript summary, translation, or share action on a YouTube video. Depending on the feature you click, the extension processes:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-300">
              <li>
                <strong>Active YouTube Video ID:</strong> Extracted from the active YouTube tab URL solely to fetch public comments via the YouTube Data API v3.
              </li>
              <li>
                <strong>Public Video Captions / Transcripts:</strong> Read inside your browser tab when you open the Video AI workspace so AI summaries and translations can be generated.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Data We Never Collect</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-300">
              <li>No Google or YouTube account credentials, cookies, or login tokens.</li>
              <li>No browsing history outside the active YouTube video you choose to analyse.</li>
              <li>No personal identifiers, IP tracking profiles, ads, or third-party analytics trackers.</li>
              <li>No selling, renting, or sharing of user data with data brokers.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Local Storage & Global Caching</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              To keep results fast and reduce API usage, recent sentiment metrics, transcripts, and AI summaries are cached locally in your browser's <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-blue-300">storage.local</code> and temporarily in Upstash Redis (12–24 hours TTL) keyed strictly by public YouTube video ID—never by user identity.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Cloud & AI Infrastructure</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Public video IDs, public comment samples, and transcript text are transmitted over HTTPS to CommentLens serverless APIs hosted across Modal, Hugging Face Spaces, Vercel, Netlify, Render, and AWS Lambda, which route summarisation and translation prompts to configured LLM providers (Google Gemini, OpenRouter, Groq, or Cohere).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Public Shareable Reports</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              When you generate a report or comparison on the CommentLens Web Dashboard (or click Share Web Report), the resulting public video analytics are stored in Supabase PostgreSQL under a shareable URL so anyone with the link can view it.
            </p>
          </section>

          <section className="space-y-2 border-t border-white/10 pt-5">
            <h2 className="text-base font-bold text-white">6. Contact & Source Code</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              CommentLens is open source. You can inspect the full codebase or report a privacy issue on{" "}
              <a
                href="https://github.com/jubito27/commentlens"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-blue-400 underline hover:text-blue-300"
              >
                GitHub (jubito27/commentlens)
              </a>
              .
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}