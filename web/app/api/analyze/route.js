import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import {
  extractVideoId,
  fetchYouTubeMeta,
  analyzeSentimentWithFailover,
  summarizeCommentsWithFailover
} from "@/lib/commentlens";

export const maxDuration = 60;

export async function POST(request) {
  try {
    const body = await request.json();
    const videoId = extractVideoId(body.url || body.video_id);
    const maxComments = Math.min(200, Math.max(25, Number(body.max_comments || 100)));
    const forceRefresh = Boolean(body.force_refresh);
    const includeSummary = body.include_summary !== false;

    if (!videoId) {
      return NextResponse.json(
        { error: "Please paste a valid YouTube video URL, Short link, or 11-character ID." },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // Reuse a fresh report from the last 12 hours unless forceRefresh is requested
    if (!forceRefresh) {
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

      if (existing) {
        return NextResponse.json({ id: existing.id, cached: true, report: existing });
      }
    }

    const [meta, sentimentRes] = await Promise.all([
      fetchYouTubeMeta(videoId),
      analyzeSentimentWithFailover(videoId, maxComments)
    ]);

    const summaryRes = includeSummary
      ? await summarizeCommentsWithFailover(videoId, sentimentRes.data)
      : { summary: null, llm_provider: null };

    const row = {
      video_id: videoId,
      video_title: meta.video_title,
      channel_name: meta.channel_name,
      thumbnail_url: meta.thumbnail_url,
      max_comments: maxComments,
      provider: sentimentRes.provider,
      sentiment_data: sentimentRes.data,
      comments_summary: summaryRes.summary,
      llm_provider: summaryRes.llm_provider,
      is_public: true
    };

    const { data: saved, error: insertErr } = await supabase
      .from("reports")
      .insert(row)
      .select()
      .single();

    if (insertErr) throw new Error(insertErr.message);

    return NextResponse.json({ id: saved.id, cached: false, report: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err.message || "Analysis failed." },
      { status: 500 }
    );
  }
}