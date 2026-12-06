
(() => {
  const extApi = typeof browser !== "undefined" ? browser : chrome;
  const CFG = window.COMMENTLENS_CONFIG || {};
  const PROVIDERS = CFG.COMMENTS_PROVIDERS || [];
  const LLM_PROVIDERS = CFG.LLM_PROVIDERS || [];

  const COOLDOWN_MS = 60 * 60 * 1000;
  const LLM_COOLDOWN_MS = 2 * 60 * 1000;
  const CACHE_PREFIX = "cl_v3_";
  const CSUM_PREFIX = "cl_csum_v1_";
  const SVG_NS = "http://www.w3.org/2000/svg";

  // DOM Elements
  const videoBadge = document.getElementById("video-badge");
  const maxCommentsSelect = document.getElementById("max-comments");
  const analyzeBtn = document.getElementById("analyze-btn");
  const refreshBtn = document.getElementById("refresh-btn");
  const statusBox = document.getElementById("status-box");
  const spinner = document.getElementById("spinner");
  const statusText = document.getElementById("status-text");
  const resultsEl = document.getElementById("results");

  const tabBtns = document.querySelectorAll("#mode-comments .tab-btn");
  const tabPanels = {
    overview: document.getElementById("tab-overview"),
    trends: document.getElementById("tab-trends"),
    comments: document.getElementById("tab-comments")
  };

  const chartModeBtn = document.getElementById("chart-mode-btn");
  const kwModeBtn = document.getElementById("kw-mode-btn");
  const exportCsvBtn = document.getElementById("export-csv-btn");
  const exportPdfBtn = document.getElementById("export-pdf-btn");

  // Comment AI Summary DOM
  const csumEmpty = document.getElementById("csum-empty");
  const csumBtn = document.getElementById("csum-btn");
  const csumRefreshBtn = document.getElementById("csum-refresh-btn");
  const csumCopyBtn = document.getElementById("csum-copy-btn");
  const csumProviderPill = document.getElementById("csum-provider-pill");
  const csumStatus = document.getElementById("csum-status");
  const csumSpinner = document.getElementById("csum-spinner");
  const csumStatusText = document.getElementById("csum-status-text");
  const csumBody = document.getElementById("csum-body");

  // Drill-down DOM
  const filterPills = document.querySelectorAll(".filter-pill");
  const commentSearch = document.getElementById("comment-search");
  const commentSort = document.getElementById("comment-sort");
  const clearFilterBtn = document.getElementById("clear-filter-btn");
  const drilldownCount = document.getElementById("drilldown-count");
  const drilldownList = document.getElementById("drilldown-list");

  // State
  let currentVideoId = null;
  let currentData = null;
  let currentAiSummary = "";
  let isPieMode = false;
  let isBarKeywordMode = false;
  let activeSentimentFilter = "All";

  // ---------------------------------------------------------
  // Shared Safe Markdown Renderer (exposed for video.js too)
  // ---------------------------------------------------------
  function appendInlineMd(parent, text) {
    const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const s = document.createElement("strong");
        s.textContent = part.slice(2, -2);
        parent.appendChild(s);
      } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        const c = document.createElement("code");
        c.className = "md-code";
        c.textContent = part.slice(1, -1);
        parent.appendChild(c);
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderMarkdownSafe(container, mdText) {
    container.replaceChildren();
    const lines = (mdText || "").replace(/\r\n/g, "\n").split("\n");
    let listEl = null;
    const flush = () => { if (listEl) { container.appendChild(listEl); listEl = null; } };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { flush(); continue; }
      if (/^#{1,4}\s+/.test(line)) {
        flush();
        const h = document.createElement("div");
        h.className = "md-h";
        appendInlineMd(h, line.replace(/^#{1,4}\s+/, ""));
        container.appendChild(h);
      } else if (/^[-*•]\s+/.test(line)) {
        if (!listEl || listEl.tagName !== "UL") { flush(); listEl = document.createElement("ul"); listEl.className = "md-list"; }
        const li = document.createElement("li");
        appendInlineMd(li, line.replace(/^[-*•]\s+/, ""));
        listEl.appendChild(li);
      } else if (/^\d+\.\s+/.test(line)) {
        if (!listEl || listEl.tagName !== "OL") { flush(); listEl = document.createElement("ol"); listEl.className = "md-list"; }
        const li = document.createElement("li");
        appendInlineMd(li, line.replace(/^\d+\.\s+/, ""));
        listEl.appendChild(li);
      } else {
        flush();
        const p = document.createElement("p");
        p.className = "md-p";
        appendInlineMd(p, line);
        container.appendChild(p);
      }
    }
    flush();
  }
  window.CommentLensMD = renderMarkdownSafe;

  // ---------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------
  function extractVideoId(url) {
    if (!url) return null;
    const patterns = [
      /[?&]v=([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/|youtube\.com\/(?:shorts|embed|live)\/)([a-zA-Z0-9_-]{11})/
    ];
    for (const rx of patterns) {
      const m = url.match(rx);
      if (m) return m[1];
    }
    return null;
  }

  function setStatus(msg, { loading = false, isError = false } = {}) {
    statusBox.classList.remove("hidden", "error");
    if (isError) statusBox.classList.add("error");
    spinner.classList.toggle("hidden", !loading);
    statusText.textContent = msg;
  }

  function hideStatus() {
    statusBox.classList.add("hidden");
    spinner.classList.add("hidden");
  }

  function setCsumStatus(msg, { loading = false, isError = false } = {}) {
    csumStatus.classList.remove("hidden", "error");
    if (isError) csumStatus.classList.add("error");
    csumSpinner.classList.toggle("hidden", !loading);
    csumStatusText.textContent = msg;
  }

  function hideCsumStatus() {
    csumStatus.classList.add("hidden");
    csumSpinner.classList.add("hidden");
  }

  function switchCommentsTab(target) {
    tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
    Object.entries(tabPanels).forEach(([k, el]) => el.classList.toggle("active", k === target));
  }

  function getAllComments(data) {
    if (Array.isArray(data.all_comments) && data.all_comments.length) return data.all_comments;
    return [...(data.top_positive || []), ...(data.top_negative || [])];
  }

  // ---------------------------------------------------------
  // Backend Failover Callers
  // ---------------------------------------------------------
  async function callGradioSpace(provider, videoId, maxComments, signal) {
    const payload = JSON.stringify({ data: [videoId, Number(maxComments)] });
    const headers = { "Content-Type": "application/json" };
    if (provider.token) headers.Authorization = `Bearer ${provider.token}`;

    let endpoint = `${provider.url}/gradio_api/call/analyze`;
    let postResp = await fetch(endpoint, { method: "POST", headers, body: payload, signal });
    if (postResp.status === 404) {
      endpoint = `${provider.url}/call/analyze`;
      postResp = await fetch(endpoint, { method: "POST", headers, body: payload, signal });
    }
    if (!postResp.ok) throw new Error(`HTTP ${postResp.status}`);

    const { event_id: eventId } = await postResp.json();
    const streamResp = await fetch(`${endpoint}/${eventId}`, { headers: provider.token ? { Authorization: `Bearer ${provider.token}` } : {}, signal });
    const raw = await streamResp.text();

    for (const block of raw.split(/\r?\n\r?\n/)) {
      let ev = "";
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) ev = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (ev === "error") throw new Error(dataLines.join(" ") || "ZeroGPU error");
      if (ev === "complete" && dataLines.length) {
        const parsed = JSON.parse(dataLines.join("\n"));
        const res = Array.isArray(parsed) ? parsed[0] : parsed;
        if (res?.error) throw new Error(res.error);
        return res;
      }
    }
    throw new Error("Incomplete stream response");
  }

  async function analyzeWithFailover(videoId, maxComments) {
    const activeProviders = PROVIDERS.filter((p) => p.url && !p.url.includes("PASTE_"));
    const cdKey = "cl_provider_cooldowns";
    const stored = await extApi.storage.local.get(cdKey);
    const cooldowns = stored[cdKey] || {};
    const now = Date.now();

    const ordered = [
      ...activeProviders.filter((p) => !(cooldowns[p.id] && now < cooldowns[p.id])),
      ...activeProviders.filter((p) => cooldowns[p.id] && now < cooldowns[p.id])
    ];

    const errors = [];
    for (let i = 0; i < ordered.length; i++) {
      const p = ordered[i];
      if (i > 0) setStatus(`Switching to ${p.name}…`, { loading: true });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      try {
        let data;
        if (p.type === "gradio") {
          data = await callGradioSpace(p, videoId, maxComments, controller.signal);
        } else {
          const resp = await fetch(p.url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ video_id: videoId, max_comments: Number(maxComments) }),
            signal: controller.signal
          });
          data = await resp.json().catch(() => ({}));
          if (!resp.ok || data.error || data.detail) {
            throw new Error(data.detail || data.error || `HTTP ${resp.status}`);
          }
        }
        clearTimeout(timer);
        if (cooldowns[p.id]) {
          delete cooldowns[p.id];
          await extApi.storage.local.set({ [cdKey]: cooldowns });
        }
        return { data, hostName: p.name };
      } catch (err) {
        clearTimeout(timer);
        errors.push(`${p.name}: ${err.name === "AbortError" ? "Timeout" : err.message}`);
        cooldowns[p.id] = Date.now() + COOLDOWN_MS;
        await extApi.storage.local.set({ [cdKey]: cooldowns });
      }
    }
    throw new Error(`All backends failed (${errors.join(" | ")})`);
  }

  async function callLlmBackend(path, payload) {
    const backends = LLM_PROVIDERS.filter((b) => b.url && !b.url.includes("PASTE_"));
    if (!backends.length) throw new Error("Set your Render URL in extension/config.js first.");

    const cdKey = "cl_vid_cooldowns";
    const stored = await extApi.storage.local.get(cdKey);
    const cooldowns = stored[cdKey] || {};
    const now = Date.now();
    const ordered = [
      ...backends.filter((b) => !(cooldowns[b.id] && now < cooldowns[b.id])),
      ...backends.filter((b) => cooldowns[b.id] && now < cooldowns[b.id])
    ];

    const errors = [];
    for (let i = 0; i < ordered.length; i++) {
      const b = ordered[i];
      if (i > 0) setCsumStatus(`Switching AI summary to ${b.name}…`, { loading: true });

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ordered.length === 1 ? 55000 : 35000);
      try {
        const resp = await fetch(`${b.url.replace(/\/+$/, "")}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        clearTimeout(timer);
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || data.error || data.detail) {
          throw new Error(data.detail || data.error || `HTTP ${resp.status}`);
        }
        if (cooldowns[b.id]) {
          delete cooldowns[b.id];
          await extApi.storage.local.set({ [cdKey]: cooldowns });
        }
        return { data, hostName: b.name };
      } catch (err) {
        clearTimeout(timer);
        errors.push(`${b.name}: ${err.name === "AbortError" ? "Timeout" : err.message}`);
        cooldowns[b.id] = Date.now() + LLM_COOLDOWN_MS;
        await extApi.storage.local.set({ [cdKey]: cooldowns });
      }
    }
    throw new Error(`AI Summary failed (${errors.join(" | ")})`);
  }

  // ---------------------------------------------------------
  // Visualizations
  // ---------------------------------------------------------
  function renderGauge(data) {
    const pct = data.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
    const score = Math.max(0, Math.min(100, Math.round(50 + (pct.Positive - pct.Negative) / 2)));
    const arcLen = 251.33;
    const fill = document.getElementById("gauge-fill");
    const dot = document.getElementById("gauge-dot");
    fill.style.strokeDashoffset = String(arcLen * (1 - score / 100));

    const rad = Math.PI * (1 - score / 100);
    dot.setAttribute("cx", (100 + 80 * Math.cos(rad)).toFixed(1));
    dot.setAttribute("cy", (100 - 80 * Math.sin(rad)).toFixed(1));

    document.getElementById("vibe-score").textContent = String(score);
    const moodEl = document.getElementById("overall-mood");
    moodEl.textContent = data.overall_mood || "Neutral";
    moodEl.className = `mood-tag mood-${(data.overall_mood || "Neutral").toLowerCase()}`;
  }

  function renderKpis(data) {
    const all = getAllComments(data);
    const total = data.total_comments || all.length || 1;
    const avgChars = data.avg_comment_length ?? (
      all.length ? Math.round((all.reduce((a, c) => a + (c.comment || "").length, 0) / all.length) * 10) / 10 : 0
    );
    const avgWords = data.avg_word_count ?? (
      all.length ? Math.round((all.reduce((a, c) => a + (c.comment || "").split(/\s+/).filter(Boolean).length, 0) / all.length) * 10) / 10 : 0
    );
    const avgLikes = data.avg_likes ?? (
      all.length ? Math.round((all.reduce((a, c) => a + (c.likes || 0), 0) / all.length) * 10) / 10 : 0
    );
    const totalLikes = data.total_likes ?? all.reduce((a, c) => a + (c.likes || 0), 0);

    const pos = data.counts?.Positive || 0;
    const neg = data.counts?.Negative || 0;
    const ratio = neg > 0 ? `${(pos / neg).toFixed(1)}x` : (pos > 0 ? `${pos}:0` : "0:0");

    document.getElementById("kpi-avg-chars").textContent = `${avgChars} ch`;
    document.getElementById("kpi-avg-words").textContent = `~${avgWords} words`;
    document.getElementById("kpi-avg-likes").textContent = `${avgLikes}`;
    document.getElementById("kpi-total-likes").textContent = `${totalLikes} total`;
    document.getElementById("kpi-pos-ratio").textContent = ratio;
  }

  function renderPieChart(data) {
    const svg = document.getElementById("pie-svg");
    const legend = document.getElementById("pie-legend");
    const donutCenter = document.getElementById("donut-center");
    const valEl = document.getElementById("donut-main-val");
    const lblEl = document.getElementById("donut-main-lbl");
    svg.replaceChildren();
    legend.replaceChildren();

    const pct = data.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
    const cnt = data.counts || { Positive: 0, Neutral: 0, Negative: 0 };
    const slices = [
      { key: "Positive", val: pct.Positive, count: cnt.Positive, color: "#22c55e", dot: "dot-pos" },
      { key: "Neutral", val: pct.Neutral, count: cnt.Neutral, color: "#f59e0b", dot: "dot-neu" },
      { key: "Negative", val: pct.Negative, count: cnt.Negative, color: "#ef4444", dot: "dot-neg" }
    ];

    const dominant = [...slices].sort((a, b) => b.val - a.val)[0];
    const setCenter = (v, l) => { valEl.textContent = `${v}%`; lblEl.textContent = l; };
    setCenter(dominant.val, dominant.key);
    donutCenter.classList.toggle("hidden", isPieMode);

    const cx = 70, cy = 70, rOut = 60, rIn = isPieMode ? 0 : 38;
    let startAngle = -90;

    for (const s of slices) {
      if (s.val > 0) {
        const sweep = Math.min(359.9, (s.val / 100) * 360);
        const endAngle = startAngle + sweep;
        const rad1 = (startAngle * Math.PI) / 180;
        const rad2 = (endAngle * Math.PI) / 180;
        const largeArc = sweep > 180 ? 1 : 0;

        const x1 = cx + rOut * Math.cos(rad1), y1 = cy + rOut * Math.sin(rad1);
        const x2 = cx + rOut * Math.cos(rad2), y2 = cy + rOut * Math.sin(rad2);

        let d;
        if (rIn === 0) {
          d = `M ${cx} ${cy} L ${x1} ${y1} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2} ${y2} Z`;
        } else {
          const ix1 = cx + rIn * Math.cos(rad2), iy1 = cy + rIn * Math.sin(rad2);
          const ix2 = cx + rIn * Math.cos(rad1), iy2 = cy + rIn * Math.sin(rad1);
          d = `M ${x1} ${y1} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${rIn} ${rIn} 0 ${largeArc} 0 ${ix2} ${iy2} Z`;
        }

        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", s.color);
        path.setAttribute("class", "pie-slice");
        path.addEventListener("mouseenter", () => setCenter(s.val, `${s.key} (${s.count})`));
        path.addEventListener("mouseleave", () => setCenter(dominant.val, dominant.key));
        svg.appendChild(path);
        startAngle = endAngle;
      }

      const li = document.createElement("li");
      li.className = "legend-row";
      const left = document.createElement("span");
      left.className = "legend-left";
      const dot = document.createElement("span");
      dot.className = `dot ${s.dot}`;
      left.append(dot, document.createTextNode(s.key));
      const right = document.createElement("span");
      right.className = "legend-val";
      right.textContent = `${s.val}% (${s.count})`;
      li.append(left, right);
      legend.appendChild(li);
    }
  }

  function renderVerticalBars(data) {
    const pct = data.percentages || { Positive: 0, Neutral: 0, Negative: 0 };
    const cnt = data.counts || { Positive: 0, Neutral: 0, Negative: 0 };
    document.getElementById("bar-val-pos").textContent = `${pct.Positive}%`;
    document.getElementById("bar-val-neu").textContent = `${pct.Neutral}%`;
    document.getElementById("bar-val-neg").textContent = `${pct.Negative}%`;
    document.getElementById("bar-cnt-pos").textContent = `${cnt.Positive}`;
    document.getElementById("bar-cnt-neu").textContent = `${cnt.Neutral}`;
    document.getElementById("bar-cnt-neg").textContent = `${cnt.Negative}`;
    document.getElementById("bar-pos").style.height = `${pct.Positive}%`;
    document.getElementById("bar-neu").style.height = `${pct.Neutral}%`;
    document.getElementById("bar-neg").style.height = `${pct.Negative}%`;
  }

  function renderTimeline(timeline) {
    const svg = document.getElementById("timeline-svg");
    const empty = document.getElementById("timeline-empty");
    const tip = document.getElementById("timeline-tooltip");
    svg.replaceChildren();

    if (!timeline || timeline.length === 0) {
      svg.classList.add("hidden");
      empty.classList.remove("hidden");
      return;
    }
    svg.classList.remove("hidden");
    empty.classList.add("hidden");

    const w = 340, h = 150, padL = 28, padR = 14, padT = 14, padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Grid lines
    [0, 50, 100].forEach((val) => {
      const y = padT + plotH * (1 - val / 100);
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", padL); line.setAttribute("x2", w - padR);
      line.setAttribute("y1", y); line.setAttribute("y2", y);
      line.setAttribute("stroke", "rgba(148,163,184,0.16)");
      line.setAttribute("stroke-dasharray", "3 3");
      svg.appendChild(line);

      const lbl = document.createElementNS(SVG_NS, "text");
      lbl.setAttribute("x", 2); lbl.setAttribute("y", y + 3);
      lbl.setAttribute("fill", "#64748b"); lbl.setAttribute("font-size", "8.5");
      lbl.textContent = `${val}%`;
      svg.appendChild(lbl);
    });

    const xAt = (i) => timeline.length === 1 ? padL + plotW / 2 : padL + (i / (timeline.length - 1)) * plotW;
    const yAt = (pct) => padT + plotH * (1 - pct / 100);

    const series = [
      { key: "pos_pct", color: "#22c55e" },
      { key: "neu_pct", color: "#f59e0b" },
      { key: "neg_pct", color: "#ef4444" }
    ];

    for (const s of series) {
      if (timeline.length > 1) {
        const pts = timeline.map((pt, i) => `${xAt(i).toFixed(1)},${yAt(pt[s.key]).toFixed(1)}`).join(" ");
        const poly = document.createElementNS(SVG_NS, "polyline");
        poly.setAttribute("fill", "none");
        poly.setAttribute("stroke", s.color);
        poly.setAttribute("stroke-width", "2.2");
        poly.setAttribute("points", pts);
        svg.appendChild(poly);
      }

      timeline.forEach((pt, i) => {
        const dot = document.createElementNS(SVG_NS, "circle");
        dot.setAttribute("cx", xAt(i).toFixed(1));
        dot.setAttribute("cy", yAt(pt[s.key]).toFixed(1));
        dot.setAttribute("r", "3.5");
        dot.setAttribute("fill", s.color);
        dot.style.cursor = "pointer";
        dot.addEventListener("mouseenter", () => {
          tip.textContent = `${pt.label} (${pt.total}): +${pt.pos_pct}% | ~${pt.neu_pct}% | -${pt.neg_pct}%`;
        });
        svg.appendChild(dot);
      });
    }

    timeline.forEach((pt, i) => {
      const t = document.createElementNS(SVG_NS, "text");
      t.setAttribute("x", xAt(i).toFixed(1));
      t.setAttribute("y", h - 7);
      t.setAttribute("text-anchor", "middle");
      t.setAttribute("fill", "#94a3b8");
      t.setAttribute("font-size", "8.5");
      t.textContent = pt.label;
      svg.appendChild(t);
    });
  }

  function renderKeywordsAndCloud(keywords) {
    const cloudBox = document.getElementById("wordcloud-box");
    const listEl = document.getElementById("keywords-list");
    const emptyEl = document.getElementById("keywords-empty");
    cloudBox.replaceChildren();
    listEl.replaceChildren();

    if (!keywords || !keywords.length) {
      cloudBox.classList.add("hidden");
      listEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    cloudBox.classList.toggle("hidden", isBarKeywordMode);
    listEl.classList.toggle("hidden", !isBarKeywordMode);

    const maxCnt = Math.max(...keywords.map((k) => k.count), 1);
    const minCnt = Math.min(...keywords.map((k) => k.count), 1);

    // Deterministic visual cloud order (big words centered nicely)
    const arranged = [];
    keywords.forEach((k, idx) => {
      if (idx % 2 === 0) arranged.push(k);
      else arranged.unshift(k);
    });

    const sentClass = { Positive: "wc-pos", Neutral: "wc-neu", Negative: "wc-neg" };
    const sentColor = { Positive: "#22c55e", Neutral: "#f59e0b", Negative: "#ef4444" };

    const jumpToWord = (word) => {
      activeSentimentFilter = "All";
      filterPills.forEach((p) => p.classList.toggle("active", p.dataset.sentiment === "All"));
      commentSearch.value = word;
      renderDrilldown();
      switchCommentsTab("comments");
    };

    for (const kw of arranged) {
      const norm = maxCnt === minCnt ? 0.6 : (kw.count - minCnt) / (maxCnt - minCnt);
      const fontSize = Math.round(11 + norm * 11);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `wc-word ${sentClass[kw.sentiment] || "wc-neu"}`;
      btn.style.fontSize = `${fontSize}px`;
      btn.style.fontWeight = norm > 0.45 ? "700" : "600";
      btn.textContent = `${kw.word}`;
      btn.title = `${kw.word}: ${kw.count} mentions (${kw.sentiment}) — Click to view comments`;
      btn.addEventListener("click", () => jumpToWord(kw.word));
      cloudBox.appendChild(btn);
    }

    for (const kw of keywords.slice(0, 10)) {
      const li = document.createElement("li");
      li.className = "kw-row";
      li.addEventListener("click", () => jumpToWord(kw.word));

      const head = document.createElement("div");
      head.className = "kw-head";
      const wSpan = document.createElement("span");
      wSpan.textContent = kw.word;
      const cSpan = document.createElement("span");
      cSpan.className = "card-hint";
      cSpan.textContent = `${kw.count} • ${kw.sentiment}`;
      head.append(wSpan, cSpan);

      const track = document.createElement("div");
      track.className = "kw-track";
      const fill = document.createElement("div");
      fill.className = "kw-fill";
      fill.style.width = `${Math.max(8, Math.round((kw.count / maxCnt) * 100))}%`;
      fill.style.background = sentColor[kw.sentiment] || "#60a5fa";
      track.appendChild(fill);

      li.append(head, track);
      listEl.appendChild(li);
    }
  }

  // ---------------------------------------------------------
  // Detailed Sentiment Drill-down
  // ---------------------------------------------------------
  function renderDrilldown() {
    if (!currentData) return;
    const all = getAllComments(currentData);
    const q = commentSearch.value.trim().toLowerCase();
    const sortBy = commentSort.value;

    document.getElementById("count-all").textContent = String(all.length);
    document.getElementById("count-pos").textContent = String(all.filter((c) => c.sentiment === "Positive").length);
    document.getElementById("count-neu").textContent = String(all.filter((c) => c.sentiment === "Neutral").length);
    document.getElementById("count-neg").textContent = String(all.filter((c) => c.sentiment === "Negative").length);

    let filtered = all.filter((item) => {
      if (activeSentimentFilter !== "All" && item.sentiment !== activeSentimentFilter) return false;
      if (q && !(item.comment || "").toLowerCase().includes(q)) return false;
      return true;
    });

    if (sortBy === "likes") {
      filtered.sort((a, b) => (b.likes || 0) - (a.likes || 0));
    } else if (sortBy === "newest") {
      filtered.sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
    } else {
      filtered.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
    }

    clearFilterBtn.classList.toggle("hidden", activeSentimentFilter === "All" && !q);
    drilldownCount.textContent = `Showing ${filtered.length} of ${all.length} comments`;
    drilldownList.replaceChildren();

    if (!filtered.length) {
      const li = document.createElement("li");
      li.className = "empty-msg";
      li.textContent = "No comments match this filter.";
      drilldownList.appendChild(li);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      const li = document.createElement("li");
      li.className = "comment-item";

      const meta = document.createElement("div");
      meta.className = "comment-meta";

      const chip = document.createElement("span");
      chip.className = `sent-chip sent-${item.sentiment}`;
      chip.textContent = `${item.sentiment} • ${Math.round((item.confidence || 0) * 100)}%`;

      const rightMeta = document.createElement("span");
      const dateStr = item.published_at ? new Date(item.published_at).toLocaleDateString() : "";
      const likesStr = typeof item.likes === "number" ? `👍 ${item.likes}` : "";
      rightMeta.textContent = [likesStr, dateStr].filter(Boolean).join(" · ");

      meta.append(chip, rightMeta);

      const textEl = document.createElement("div");
      textEl.textContent = item.comment;

      li.append(meta, textEl);
      frag.appendChild(li);
    }
    drilldownList.appendChild(frag);
  }

  // ---------------------------------------------------------
  // On-Demand AI Comment Summary
  // ---------------------------------------------------------
  function renderCommentSummaryUi(summaryText, providerLabel) {
    currentAiSummary = summaryText;
    hideCsumStatus();
    csumEmpty.classList.add("hidden");
    csumBody.classList.remove("hidden");
    csumCopyBtn.classList.remove("hidden");
    csumRefreshBtn.classList.remove("hidden");
    if (providerLabel) {
      csumProviderPill.textContent = providerLabel;
      csumProviderPill.classList.remove("hidden");
    }
    renderMarkdownSafe(csumBody, summaryText);
  }

  function resetCommentSummaryUi() {
    currentAiSummary = "";
    hideCsumStatus();
    csumEmpty.classList.remove("hidden");
    csumBody.classList.add("hidden");
    csumCopyBtn.classList.add("hidden");
    csumRefreshBtn.classList.add("hidden");
    csumProviderPill.classList.add("hidden");
  }

  async function generateCommentsAiSummary(forceRefresh = false) {
    if (!currentVideoId || !currentData) return;
    const cacheKey = `${CSUM_PREFIX}${currentVideoId}`;

    if (!forceRefresh) {
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]) {
        renderCommentSummaryUi(stored[cacheKey].summary, `Cached • ${stored[cacheKey].llm_provider || "AI"}`);
        return;
      }
    }

    const all = getAllComments(currentData);
    if (!all.length) return;

    csumBtn.disabled = true;
    csumEmpty.classList.add("hidden");
    setCsumStatus("Analyzing feedback, suggestions & concerns with AI…", { loading: true });

    try {
      const { data, hostName } = await callLlmBackend("/api/summarize-comments", {
        video_id: currentVideoId,
        comments: all.slice(0, 150)
      });
      await extApi.storage.local.set({
        [cacheKey]: { summary: data.summary, llm_provider: data.llm_provider || "", hostName }
      });
      renderCommentSummaryUi(data.summary, `Via ${hostName}${data.llm_provider ? " • " + data.llm_provider : ""}`);
    } catch (err) {
      setCsumStatus(err.message || "AI comment summary failed.", { isError: true });
      csumEmpty.classList.remove("hidden");
    } finally {
      csumBtn.disabled = false;
    }
  }

  // ---------------------------------------------------------
  // Export CSV & Printable PDF Report
  // ---------------------------------------------------------
  function exportCsv() {
    if (!currentData) return;
    const all = getAllComments(currentData);
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Comment", "Sentiment", "Confidence (%)", "Likes", "Published At"].join(","),
      ...all.map((c) => [
        esc(c.comment),
        esc(c.sentiment),
        Math.round((c.confidence || 0) * 100),
        c.likes ?? 0,
        esc(c.published_at || "")
      ].join(","))
    ];

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `commentlens_${currentVideoId || "report"}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportPdfReport() {
    if (!currentData) return;
    await extApi.storage.local.set({
      cl_pending_report: {
        videoId: currentVideoId,
        generatedAt: new Date().toLocaleString(),
        data: currentData,
        aiSummary: currentAiSummary
      }
    });
    await extApi.tabs.create({ url: extApi.runtime.getURL("report.html") });
  }

  // ---------------------------------------------------------
  // Render Full Comments Results & Main Flow
  // ---------------------------------------------------------
  async function renderResults(data, { fromCache = false, hostName = "" } = {}) {
    currentData = data;
    hideStatus();
    resultsEl.classList.remove("hidden");
    refreshBtn.hidden = false;

    document.getElementById("total-comments").textContent = `${data.total_comments} comments`;
    const hostTag = document.getElementById("host-tag");
    if (hostName) {
      hostTag.textContent = `Via ${hostName}`;
      hostTag.classList.remove("hidden");
    } else {
      hostTag.classList.add("hidden");
    }
    document.getElementById("cache-tag").classList.toggle("hidden", !fromCache);

    const shareWebBtn = document.getElementById("share-web-btn");
if (shareWebBtn) {
  shareWebBtn.addEventListener("click", async () => {
    const webBase = (window.COMMENTLENS_CONFIG?.WEB_DASHBOARD_URL || "").replace(/\/+$/, "");
    if (!webBase || webBase.includes("YOUR-") || !currentVideoId) return;

    const oldLabel = shareWebBtn.textContent;
    shareWebBtn.disabled = true;
    shareWebBtn.textContent = "Creating link…";

    try {
      const resp = await fetch(`${webBase}/api/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: currentVideoId,
          max_comments: Number(maxCommentsSelect?.value || 100),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.id) throw new Error(data.error || `HTTP ${resp.status}`);

      const reportUrl = `${webBase}/report/${data.id}`;
      await navigator.clipboard.writeText(reportUrl).catch(() => {});
      shareWebBtn.textContent = "Link Copied ✓";
      extApi.tabs.create({ url: reportUrl });
    } catch (err) {
      shareWebBtn.textContent = "Share Failed";
    } finally {
      shareWebBtn.disabled = false;
      setTimeout(() => { shareWebBtn.textContent = oldLabel; }, 2000);
    }
  });
}

    renderGauge(data);
    renderKpis(data);
    renderPieChart(data);
    renderVerticalBars(data);
    renderTimeline(data.timeline || []);
    renderKeywordsAndCloud(data.top_keywords || []);
    renderDrilldown();

    // Load cached AI Comment Summary if already generated earlier (NEVER auto-calls LLM)
    const csumStored = await extApi.storage.local.get(`${CSUM_PREFIX}${currentVideoId}`);
    if (csumStored?.[`${CSUM_PREFIX}${currentVideoId}`]) {
      const saved = csumStored[`${CSUM_PREFIX}${currentVideoId}`];
      renderCommentSummaryUi(saved.summary, `Cached${saved.llm_provider ? " • " + saved.llm_provider : ""}`);
    } else {
      resetCommentSummaryUi();
    }
  }

  async function runAnalysis(forceRefresh = false) {
    if (!currentVideoId) return;
    const maxComments = maxCommentsSelect.value;
    const cacheKey = `${CACHE_PREFIX}${currentVideoId}_${maxComments}`;

    if (!forceRefresh) {
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]) {
        renderResults(stored[cacheKey].data, { fromCache: true, hostName: stored[cacheKey].hostName });
        return;
      }
    }

    analyzeBtn.disabled = true;
    refreshBtn.hidden = true;
    resultsEl.classList.add("hidden");
    setStatus("Fetching YouTube comments & running sentiment analysis…", { loading: true });

    try {
      const { data, hostName } = await analyzeWithFailover(currentVideoId, maxComments);
      await extApi.storage.local.set({ [cacheKey]: { data, hostName, savedAt: Date.now() } });
      renderResults(data, { fromCache: false, hostName });
    } catch (err) {
      setStatus(err.message || "Could not analyze comments.", { isError: true });
    } finally {
      analyzeBtn.disabled = false;
    }
  }

  // Event Wiring
  tabBtns.forEach((btn) => btn.addEventListener("click", () => switchCommentsTab(btn.dataset.tab)));

  chartModeBtn.addEventListener("click", () => {
    isPieMode = !isPieMode;
    chartModeBtn.textContent = isPieMode ? "Switch to Donut" : "Switch to Pie";
    if (currentData) renderPieChart(currentData);
  });

  kwModeBtn.addEventListener("click", () => {
    isBarKeywordMode = !isBarKeywordMode;
    kwModeBtn.textContent = isBarKeywordMode ? "Word Cloud View" : "Bar Chart View";
    if (currentData) renderKeywordsAndCloud(currentData.top_keywords || []);
  });

  filterPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      activeSentimentFilter = pill.dataset.sentiment;
      filterPills.forEach((p) => p.classList.toggle("active", p === pill));
      renderDrilldown();
    });
  });

  commentSearch.addEventListener("input", renderDrilldown);
  commentSort.addEventListener("change", renderDrilldown);
  clearFilterBtn.addEventListener("click", () => {
    activeSentimentFilter = "All";
    commentSearch.value = "";
    filterPills.forEach((p) => p.classList.toggle("active", p.dataset.sentiment === "All"));
    renderDrilldown();
  });

  csumBtn.addEventListener("click", () => generateCommentsAiSummary(false));
  csumRefreshBtn.addEventListener("click", () => generateCommentsAiSummary(true));
  csumCopyBtn.addEventListener("click", async () => {
    if (!currentAiSummary) return;
    await navigator.clipboard.writeText(currentAiSummary);
    csumCopyBtn.textContent = "Copied ✓";
    setTimeout(() => { csumCopyBtn.textContent = "Copy"; }, 1300);
  });

  exportCsvBtn.addEventListener("click", exportCsv);
  exportPdfBtn.addEventListener("click", exportPdfReport);
  analyzeBtn.addEventListener("click", () => runAnalysis(false));
  refreshBtn.addEventListener("click", () => runAnalysis(true));

  maxCommentsSelect.addEventListener("change", async () => {
    if (!currentVideoId) return;
    const cacheKey = `${CACHE_PREFIX}${currentVideoId}_${maxCommentsSelect.value}`;
    const stored = await extApi.storage.local.get(cacheKey);
    if (stored?.[cacheKey]) {
      renderResults(stored[cacheKey].data, { fromCache: true, hostName: stored[cacheKey].hostName });
    }
  });

  async function init() {
    try {
      const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
      currentVideoId = extractVideoId(tabs[0]?.url);
      if (!currentVideoId) {
        videoBadge.textContent = "No video";
        setStatus("Open any YouTube video or Short, then click CommentLens.");
        return;
      }
      videoBadge.textContent = currentVideoId;
      videoBadge.className = "badge badge-ready";
      analyzeBtn.disabled = false;

      const cacheKey = `${CACHE_PREFIX}${currentVideoId}_${maxCommentsSelect.value}`;
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]) {
        renderResults(stored[cacheKey].data, { fromCache: true, hostName: stored[cacheKey].hostName });
      }
    } catch (_) {
      setStatus("Could not read active tab URL.", { isError: true });
    }
  }

  init();
})();