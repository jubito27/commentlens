import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import {
  extractVideoId,
  computeVibeScore,
  fetchYouTubeMeta,
  analyzeSentimentWithFailover,
  summarizeCommentsWithFailover
} from "@/lib/commentlens";

export const maxDuration = 60;

async function getOrAnalyzeReport(supabase, videoId, maxComments) {
  const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();

  const { data: existing } = await supabase
    .from("reports")
    .select("*")
    .eq("video_id", videoId)
    .eq("max_comments", maxComments)
    .gte("created_at", twelveHoursAgo)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing) return existing;

  const [meta, sentimentRes] = await Promise.all([
    fetchYouTubeMeta(videoId),
    analyzeSentimentWithFailover(videoId, maxComments)
  ]);

  const { data: saved, error } = await supabase
    .from("reports")
    .insert({
      video_id: videoId,
      video_title: meta.video_title,
      channel_name: meta.channel_name,
      thumbnail_url: meta.thumbnail_url,
      max_comments: maxComments,
      provider: sentimentRes.provider,
      sentiment_data: sentimentRes.data,
      is_public: true
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return saved;
}

function buildComparativeComments(reports) {
  const perVideoQuota = Math.max(12, Math.floor(54 / reports.length));
  const tagged = [];
  const combinedCounts = { Positive: 0, Neutral: 0, Negative: 0 };

  reports.forEach((rep, idx) => {
    const label = `Video ${idx + 1} (${(rep.video_title || rep.video_id).slice(0, 45)})`;
    const sd = rep.sentiment_data || {};
    const pct = sd.percentages || {};
    const vibe = computeVibeScore(pct);

    combinedCounts.Positive += Number(sd.counts?.Positive || 0);
    combinedCounts.Neutral += Number(sd.counts?.Neutral || 0);
    combinedCounts.Negative += Number(sd.counts?.Negative || 0);

    tagged.push(
      `[CONTEXT ${label} | Vibe ${vibe}/100 | Pos ${pct.Positive || 0}% | Neg ${pct.Negative || 0}% | Keywords: ${(sd.top_keywords || []).slice(0, 5).map((k) => k.word).join(", ")}]`
    );

    const pool = [
      ...(sd.top_positive || []).map((c) => `[${label} | Praise] ${c.comment}`),
      ...(sd.top_negative || []).map((c) => `[${label} | Complaint] ${c.comment}`),
      ...(sd.comments || sd.all_comments || []).map((c) => {
        const text = typeof c === "string" ? c : c.comment;
        const sent = typeof c === "object" && c.sentiment ? c.sentiment : "Comment";
        return text ? `[${label} | ${sent}] ${text}` : null;
      })
    ].filter(Boolean);

    const unique = Array.from(new Set(pool)).slice(0, perVideoQuota);
    tagged.push(...unique);
  });

  return { comments: tagged.slice(0, 60), counts: combinedCounts };
}

export async function GET() {
  try {
    const supabase = getSupabase();
    const { data: rows, error } = await supabase
      .from("comparisons")
      .select("id, title, report_ids, created_at")
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) throw new Error(error.message);
    if (!rows?.length) return NextResponse.json({ comparisons: [] });

    const allIds = Array.from(new Set(rows.flatMap((r) => r.report_ids || [])));
    const { data: repRows } = await supabase
      .from("reports")
      .select("id, video_id, video_title, thumbnail_url, sentiment_data")
      .in("id", allIds);

    const repMap = new Map((repRows || []).map((r) => [r.id, r]));
    const enriched = rows.map((row) => ({
      ...row,
      videos: (row.report_ids || []).map((rid) => repMap.get(rid)).filter(Boolean)
    }));

    return NextResponse.json({ comparisons: enriched });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const rawUrls = Array.isArray(body.urls) ? body.urls : [];
    const maxComments = Math.min(200, Math.max(25, Number(body.max_comments || 100)));

    const videoIds = [];
    for (const raw of rawUrls) {
      const id = extractVideoId(raw);
      if (id && !videoIds.includes(id)) videoIds.push(id);
    }

    if (videoIds.length < 2 || videoIds.length > 3) {
      return NextResponse.json(
        { error: "Please provide 2 or 3 distinct, valid YouTube video URLs or IDs." },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // Analyse missing videos in parallel (reuses recent Supabase reports automatically)
    const reports = await Promise.all(
      videoIds.map((vid) => getOrAnalyzeReport(supabase, vid, maxComments))
    );

    // Cross-video AI synthesis via your existing 5-cloud LLM failover chain
    let aiDiffSummary = null;
    try {
      const comparativePayload = buildComparativeComments(reports);
      const llmRes = await summarizeCommentsWithFailover(
        `compare_${videoIds.join("_")}`,
        comparativePayload
      );
      aiDiffSummary = llmRes.summary || null;
    } catch {
      aiDiffSummary = null;
    }

    const defaultTitle = reports
      .map((r) => (r.video_title || r.video_id).slice(0, 32))
      .join(" vs ");

    const { data: saved, error: insertErr } = await supabase
      .from("comparisons")
      .insert({
        title: (body.title || "").trim() || defaultTitle,
        report_ids: reports.map((r) => r.id),
        ai_diff_summary: aiDiffSummary
      })
      .select()
      .single();

    if (insertErr) throw new Error(insertErr.message);

    return NextResponse.json({ id: saved.id, comparison: saved, reports }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err.message || "Comparison failed." },
      { status: 500 }
    );
  }
}