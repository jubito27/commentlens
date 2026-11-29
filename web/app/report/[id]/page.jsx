import { notFound } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { computeVibeScore } from "@/lib/commentlens";
import ReportView from "@/components/ReportView";

async function loadReport(id) {
  const supabase = getSupabase();
  const { data } = await supabase
    .from("reports")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return data;
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const report = await loadReport(id);
  if (!report) return { title: "Report Not Found — CommentLens" };

  const pct = report.sentiment_data?.percentages || {};
  const vibe = computeVibeScore(pct);
  const title = `${report.video_title || report.video_id} — Vibe ${vibe}/100 | CommentLens`;
  const description = `${pct.Positive || 0}% Positive • ${pct.Neutral || 0}% Neutral • ${pct.Negative || 0}% Negative across ${report.sentiment_data?.total_comments || 0} YouTube comments.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: report.thumbnail_url ? [{ url: report.thumbnail_url }] : []
    }
  };
}

export default async function ReportPage({ params }) {
  const { id } = await params;
  const report = await loadReport(id);
  if (!report) notFound();

  return <ReportView report={report} />;
}