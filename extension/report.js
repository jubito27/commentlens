(async () => {
  const extApi = typeof browser !== "undefined" ? browser : chrome;
  document.getElementById("print-btn").addEventListener("click", () => window.print());

  const stored = await extApi.storage.local.get("cl_pending_report");
  const report = stored?.cl_pending_report;
  if (!report || !report.data) {
    document.getElementById("rep-meta").textContent = "No report data found. Open CommentLens and click PDF again.";
    return;
  }

  const { videoId, generatedAt, data, aiSummary } = report;
  document.getElementById("rep-meta").textContent = `Video ID: ${videoId}  |  Generated: ${generatedAt}  |  Total Comments: ${data.total_comments}`;

  const kpis = [
    ["Overall Mood", data.overall_mood || "Neutral"],
    ["Avg Length", `${data.avg_comment_length ?? "—"} chars`],
    ["Avg Words", `${data.avg_word_count ?? "—"} words`],
    ["Avg Likes", `${data.avg_likes ?? "—"}`]
  ];
  const kpiWrap = document.getElementById("rep-kpis");
  for (const [label, val] of kpis) {
    const div = document.createElement("div");
    div.className = "box";
    const l = document.createElement("div"); l.className = "box-lbl"; l.textContent = label;
    const v = document.createElement("div"); v.className = "box-val"; v.textContent = val;
    div.append(l, v);
    kpiWrap.appendChild(div);
  }

  const barsWrap = document.getElementById("rep-bars");
  const pct = data.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
  const cnt = data.counts || { Positive: 0, Neutral: 0, Negative: 0 };
  [
    ["Positive", pct.Positive, cnt.Positive, "pos"],
    ["Neutral", pct.Neutral, cnt.Neutral, "neu"],
    ["Negative", pct.Negative, cnt.Negative, "neg"]
  ].forEach(([name, p, c, cls]) => {
    const row = document.createElement("div"); row.className = "bar-row";
    const lbl = document.createElement("span"); lbl.className = "bar-lbl"; lbl.textContent = name;
    const trk = document.createElement("div"); trk.className = "bar-track";
    const fill = document.createElement("div"); fill.className = `bar-fill ${cls}`; fill.style.width = `${p}%`;
    trk.appendChild(fill);
    const stat = document.createElement("span"); stat.textContent = `${p}% (${c})`;
    row.append(lbl, trk, stat);
    barsWrap.appendChild(row);
  });

  if (aiSummary) {
    document.getElementById("rep-ai-section").style.display = "block";
    document.getElementById("rep-ai").textContent = aiSummary;
  }

  const kwWrap = document.getElementById("rep-keywords");
  for (const kw of (data.top_keywords || [])) {
    const span = document.createElement("span");
    span.className = "kw";
    span.textContent = `${kw.word} (${kw.count})`;
    kwWrap.appendChild(span);
  }

  const tbody = document.getElementById("rep-table");
  const all = data.all_comments || [...(data.top_positive || []), ...(data.top_negative || [])];
  for (const item of all) {
    const tr = document.createElement("tr");
    const td1 = document.createElement("td"); td1.textContent = item.sentiment;
    const td2 = document.createElement("td"); td2.textContent = `${Math.round((item.confidence || 0) * 100)}%`;
    const td3 = document.createElement("td"); td3.textContent = String(item.likes ?? 0);
    const td4 = document.createElement("td"); td4.textContent = item.comment;
    tr.append(td1, td2, td3, td4);
    tbody.appendChild(tr);
  }
})();