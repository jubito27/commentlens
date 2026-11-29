import { notFound } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { computeVibeScore } from "@/lib/commentlens";
import CompareView from "@/components/CompareView";

async function loadComparison(id) {
  const supabase = getSupabase();
  const { data: comparison } = await supabase
    .from("comparisons")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!comparison || !comparison.report_ids?.length) return null;

  const { data: rows } = await supabase
    .from("reports")
    .select("*")
    .in("id", comparison.report_ids);

  const byId = new Map((rows || []).map((r) => [r.id, r]));
  const orderedReports = comparison.report_ids.map((rid) => byId.get(rid)).filter(Boolean);

  if (orderedReports.length < 2) return null;
  return { comparison, reports: orderedReports };
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const loaded = await loadComparison(id);
  if (!loaded) return { title: "Comparison Not Found — CommentLens" };

  const { comparison, reports } = loaded;
  const summary = reports
    .map((r) => `${(r.video_title || r.video_id).slice(0, 28)} (Vibe ${computeVibeScore(r.sentiment_data?.percentages)}/100)`)
    .join(" vs ");

  return {
    title: `${comparison.title || "Video Comparison"} | CommentLens`,
    description: summary,
    openGraph: {
      title: `${comparison.title || "Video Comparison"} | CommentLens`,
      description: summary,
      images: reports[0]?.thumbnail_url ? [{ url: reports[0].thumbnail_url }] : []
    }
  };
}

export default async function CompareReportPage({ params }) {
  const { id } = await params;
  const loaded = await loadComparison(id);
  if (!loaded) notFound();

  return <CompareView comparison={loaded.comparison} reports={loaded.reports} />;
}