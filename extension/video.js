(() => {
  const extApi = typeof browser !== "undefined" ? browser : chrome;

  // Priority 1: Render | Priority 2: Modal
  const VIDEO_BACKENDS = [
    {
      id: "render",
      name: "Render",
      url: "https://commentlens-video.onrender.com"
    },
    {
      id: "modal",
      name: "Modal",
      url: "https://chirag-sharma1008cs--commentlens-api-video-api.modal.run"
    }
  ];

  const COOLDOWN_MS = 2 * 60 * 1000; // 2 min cooldown on backend failure
  const CACHE_PREFIX = "cl_vid_v1_";

  // DOM References
  const modeBtns = document.querySelectorAll(".mode-btn");
  const modePanels = {
    comments: document.getElementById("mode-comments"),
    video: document.getElementById("mode-video")
  };

  const runBtn = document.getElementById("vid-run-btn");
  const refreshBtn = document.getElementById("vid-refresh-btn");
  const statusBox = document.getElementById("vid-status-box");
  const spinner = document.getElementById("vid-spinner");
  const statusText = document.getElementById("vid-status-text");
  const skeleton = document.getElementById("vid-skeleton");
  const workspace = document.getElementById("vid-workspace");

  const vTabBtns = document.querySelectorAll(".vid-tab-btn");
  const vPanels = {
    summary: document.getElementById("vtab-summary"),
    transcript: document.getElementById("vtab-transcript"),
    translate: document.getElementById("vtab-translate")
  };

  const providerPill = document.getElementById("vid-provider-pill");
  const summaryContent = document.getElementById("vid-summary-content");
  const copySummaryBtn = document.getElementById("vid-copy-summary");
  const langChips = document.querySelectorAll(".lang-chip");

  const langPill = document.getElementById("vid-lang-pill");
  const copyTranscriptBtn = document.getElementById("vid-copy-transcript");
  const searchInput = document.getElementById("vid-transcript-search");
  const transcriptCount = document.getElementById("vid-transcript-count");
  const transcriptList = document.getElementById("vid-transcript-list");

  const trSourceSelect = document.getElementById("vid-tr-source");
  const trLangSelect = document.getElementById("vid-tr-lang");
  const trBtn = document.getElementById("vid-tr-btn");
  const trStatusBox = document.getElementById("vid-tr-status");
  const trSpinner = document.getElementById("vid-tr-spinner");
  const trStatusText = document.getElementById("vid-tr-status-text");
  const trOutput = document.getElementById("vid-tr-output");
  const copyTranslatedBtn = document.getElementById("vid-copy-translated");

  // State
  let activeTabId = null;
  let currentVideoId = null;
  let currentTranscriptData = null; // { full_transcript, segments, language }
  let currentSummaryOriginal = "";
  let currentSummaryDisplayed = "";
  let summaryTranslations = {}; // { Hinglish: "...", Hindi: "..." }
  let lastStudioTranslation = "";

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

  function setTranslateStatus(msg, { loading = false, isError = false } = {}) {
    trStatusBox.classList.remove("hidden", "error");
    if (isError) trStatusBox.classList.add("error");
    trSpinner.classList.toggle("hidden", !loading);
    trStatusText.textContent = msg;
  }

  function hideTranslateStatus() {
    trStatusBox.classList.add("hidden");
    trSpinner.classList.add("hidden");
  }

  async function copyWithFeedback(text, btn) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const old = btn.textContent;
      btn.textContent = "Copied ✓";
      setTimeout(() => { btn.textContent = old; }, 1400);
    } catch (_) {
      btn.textContent = "Failed";
      setTimeout(() => { btn.textContent = "Copy"; }, 1400);
    }
  }

  // ---------------------------------------------------------
  // Safe Markdown -> DOM Renderer (Zero innerHTML / AMO safe)
  // ---------------------------------------------------------
  function appendInlineFormatted(parent, text) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    const parts = text.split(tokenRegex);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const strong = document.createElement("strong");
        strong.textContent = part.slice(2, -2);
        parent.appendChild(strong);
      } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        const code = document.createElement("code");
        code.className = "md-code";
        code.textContent = part.slice(1, -1);
        parent.appendChild(code);
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderMarkdownSafe(container, mdText) {
    container.replaceChildren();
    const lines = (mdText || "").replace(/\r\n/g, "\n").split("\n");
    let currentList = null;

    const flushList = () => {
      if (currentList) {
        container.appendChild(currentList);
        currentList = null;
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }

      if (/^#{1,4}\s+/.test(line)) {
        flushList();
        const h = document.createElement("div");
        h.className = "md-h";
        appendInlineFormatted(h, line.replace(/^#{1,4}\s+/, ""));
        container.appendChild(h);
        continue;
      }

      if (/^[-*•]\s+/.test(line)) {
        if (!currentList || currentList.tagName !== "UL") {
          flushList();
          currentList = document.createElement("ul");
          currentList.className = "md-list";
        }
        const li = document.createElement("li");
        appendInlineFormatted(li, line.replace(/^[-*•]\s+/, ""));
        currentList.appendChild(li);
        continue;
      }

      if (/^\d+\.\s+/.test(line)) {
        if (!currentList || currentList.tagName !== "OL") {
          flushList();
          currentList = document.createElement("ol");
          currentList.className = "md-list";
        }
        const li = document.createElement("li");
        appendInlineFormatted(li, line.replace(/^\d+\.\s+/, ""));
        currentList.appendChild(li);
        continue;
      }

      flushList();
      const p = document.createElement("p");
      p.className = "md-p";
      appendInlineFormatted(p, line);
      container.appendChild(p);
    }

    flushList();
  }

  // ---------------------------------------------------------
  // Failover API Caller (Render -> Modal with Timeout & Cooldown)
  // ---------------------------------------------------------
  function getConfiguredBackends() {
    return VIDEO_BACKENDS.filter((b) => b.url && !b.url.includes("PASTE_"));
  }

  async function callVideoApi(path, payload, onSwitching) {
    const backends = getConfiguredBackends();
    if (!backends.length) {
      throw new Error("Paste your Render URL in extension/video.js (VIDEO_BACKENDS) first.");
    }

    const cdKey = "cl_vid_cooldowns";
    const stored = await extApi.storage.local.get(cdKey);
    const cooldowns = stored[cdKey] || {};
    const now = Date.now();

    // Order: non-cooled backends first, cooled backends last as emergency fallback
    const ready = backends.filter((b) => !(cooldowns[b.id] && now < cooldowns[b.id]));
    const cooled = backends.filter((b) => cooldowns[b.id] && now < cooldowns[b.id]);
    const ordered = [...ready, ...cooled];

    const timeoutMs = ordered.length === 1 ? 55000 : 35000;
    const errors = [];

    for (let i = 0; i < ordered.length; i++) {
      const backend = ordered[i];
      const baseUrl = backend.url.replace(/\/+$/, "");

      if (i > 0 && typeof onSwitching === "function") {
        onSwitching(backend.name);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const resp = await fetch(`${baseUrl}${path}`, {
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

        // Clear cooldown on success
        if (cooldowns[backend.id]) {
          delete cooldowns[backend.id];
          await extApi.storage.local.set({ [cdKey]: cooldowns });
        }

        return { data, hostName: backend.name };
      } catch (err) {
        clearTimeout(timer);
        const msg = err.name === "AbortError" ? "Timed out" : (err.message || "Network error");
        errors.push(`${backend.name}: ${msg}`);
        cooldowns[backend.id] = Date.now() + COOLDOWN_MS;
        await extApi.storage.local.set({ [cdKey]: cooldowns });
      }
    }

    throw new Error(`Video backends failed (${errors.join(" | ")})`);
  }

  // ---------------------------------------------------------
  // Transcript Extraction (Browser IP first -> Backend fallback)
  // ---------------------------------------------------------
  async function getTranscriptSmart(videoId) {
    // 1. Try content.js inside the open YouTube tab (bypasses cloud IP blocks)
    if (activeTabId !== null) {
      try {
        const res = await extApi.tabs.sendMessage(activeTabId, {
          action: "GET_TRANSCRIPT",
          videoId
        });
        if (res && res.success && res.full_transcript) {
          return res;
        }
      } catch (_) {
        // Tab might need refresh or is not yet injected; fall back to backend
      }
    }

    // 2. Fallback to Render -> Modal /api/transcript
    setStatus("Fetching transcript via server…", { loading: true });
    const { data } = await callVideoApi("/api/transcript", { url: videoId }, (nextHost) => {
      setStatus(`Switching transcript fetch to ${nextHost}…`, { loading: true });
    });
    return data;
  }

  // ---------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------
  function renderTranscript(filterText = "") {
    transcriptList.replaceChildren();
    const segments = currentTranscriptData?.segments || [];
    const q = filterText.trim().toLowerCase();

    const filtered = q
      ? segments.filter((s) => s.text.toLowerCase().includes(q) || s.timestamp.includes(q))
      : segments;

    transcriptCount.textContent = q
      ? `${filtered.length} / ${segments.length} lines`
      : `${segments.length} lines`;

    if (!filtered.length) {
      const li = document.createElement("li");
      li.className = "empty-msg";
      li.textContent = q ? "No matching transcript lines found." : "Transcript unavailable.";
      transcriptList.appendChild(li);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const seg of filtered) {
      const li = document.createElement("li");
      li.className = "tr-row";

      const tsBtn = document.createElement("button");
      tsBtn.type = "button";
      tsBtn.className = "ts-btn";
      tsBtn.textContent = seg.timestamp;
      tsBtn.title = `Jump video to ${seg.timestamp}`;
      tsBtn.addEventListener("click", () => {
        if (activeTabId !== null) {
          extApi.tabs.sendMessage(activeTabId, {
            action: "SEEK_VIDEO",
            seconds: seg.start
          }).catch(() => {});
        }
      });

      const txt = document.createElement("span");
      txt.className = "tr-text";
      txt.textContent = seg.text;

      li.appendChild(tsBtn);
      li.appendChild(txt);
      frag.appendChild(li);
    }
    transcriptList.appendChild(frag);
  }

  function renderSummary(text, hostLabel) {
    currentSummaryDisplayed = text;
    renderMarkdownSafe(summaryContent, text);
    if (hostLabel) {
      providerPill.textContent = hostLabel;
      providerPill.classList.remove("hidden");
    }
  }

  function showWorkspace(transcriptData, summaryData, fromCache = false) {
    hideStatus();
    skeleton.classList.add("hidden");
    workspace.classList.remove("hidden");
    refreshBtn.hidden = false;

    currentTranscriptData = transcriptData;
    currentSummaryOriginal = summaryData.summary || "";
    summaryTranslations = summaryData.translations || {};

    langPill.textContent = (transcriptData.language || "auto").toUpperCase();
    renderTranscript(searchInput.value);

    // Reset quick-lang chips to Original
    langChips.forEach((c) => c.classList.toggle("active", c.dataset.lang === "Original"));

    const llmName = summaryData.llm_provider ? ` • ${summaryData.llm_provider}` : "";
    const hostLabel = fromCache
      ? `Cached${llmName}`
      : `Via ${summaryData.hostName || "API"}${llmName}`;
    renderSummary(currentSummaryOriginal, hostLabel);
  }

  // ---------------------------------------------------------
  // Core Actions
  // ---------------------------------------------------------
  async function runVideoPipeline(forceRefresh = false) {
    if (!currentVideoId) return;
    const cacheKey = `${CACHE_PREFIX}${currentVideoId}`;

    if (!forceRefresh) {
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored && stored[cacheKey]) {
        const cached = stored[cacheKey];
        showWorkspace(cached.transcript, cached.summary, true);
        return;
      }
    }

    runBtn.disabled = true;
    refreshBtn.hidden = true;
    workspace.classList.add("hidden");
    skeleton.classList.remove("hidden");
    setStatus("Extracting video transcript…", { loading: true });

    try {
      const transcriptData = await getTranscriptSmart(currentVideoId);

      setStatus("Generating structured AI summary…", { loading: true });
      const { data: summaryRes, hostName } = await callVideoApi(
        "/api/summarize",
        {
          url: currentVideoId,
          transcript: transcriptData.full_transcript
        },
        (nextHost) => setStatus(`Render busy — switching to ${nextHost}…`, { loading: true })
      );

      const summaryObj = {
        summary: summaryRes.summary,
        llm_provider: summaryRes.llm_provider || "",
        hostName,
        translations: {}
      };

      await extApi.storage.local.set({
        [cacheKey]: {
          transcript: transcriptData,
          summary: summaryObj,
          savedAt: Date.now()
        }
      });

      showWorkspace(transcriptData, summaryObj, false);
    } catch (err) {
      skeleton.classList.add("hidden");
      setStatus(err.message || "Could not summarize this video.", { isError: true });
    } finally {
      runBtn.disabled = false;
    }
  }

  async function handleQuickSummaryTranslate(targetLang) {
    if (!currentSummaryOriginal) return;

    langChips.forEach((c) => c.classList.toggle("active", c.dataset.lang === targetLang));

    if (targetLang === "Original") {
      renderSummary(currentSummaryOriginal);
      return;
    }

    if (summaryTranslations[targetLang]) {
      renderSummary(summaryTranslations[targetLang]);
      return;
    }

    setStatus(`Translating summary into ${targetLang}…`, { loading: true });
    try {
      const { data, hostName } = await callVideoApi(
        "/api/translate",
        { text: currentSummaryOriginal, target_language: targetLang },
        (nextHost) => setStatus(`Switching translation to ${nextHost}…`, { loading: true })
      );

      hideStatus();
      summaryTranslations[targetLang] = data.translated_text;

      // Persist translation into cache
      const cacheKey = `${CACHE_PREFIX}${currentVideoId}`;
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored && stored[cacheKey]) {
        stored[cacheKey].summary.translations = summaryTranslations;
        await extApi.storage.local.set({ [cacheKey]: stored[cacheKey] });
      }

      const llmTag = data.llm_provider ? ` • ${data.llm_provider}` : "";
      renderSummary(data.translated_text, `Via ${hostName}${llmTag}`);
    } catch (err) {
      setStatus(err.message || "Translation failed.", { isError: true });
    }
  }

  async function handleStudioTranslate() {
    const sourceType = trSourceSelect.value;
    const targetLang = trLangSelect.value;
    const sourceText =
      sourceType === "summary"
        ? currentSummaryOriginal
        : (currentTranscriptData?.full_transcript || "");

    if (!sourceText) {
      setTranslateStatus("Generate the video summary/transcript first.", { isError: true });
      return;
    }

    trBtn.disabled = true;
    copyTranslatedBtn.classList.add("hidden");
    trOutput.classList.add("hidden");
    setTranslateStatus(`Translating ${sourceType} into ${targetLang}…`, { loading: true });

    try {
      const { data } = await callVideoApi(
        "/api/translate",
        { text: sourceText, target_language: targetLang },
        (nextHost) => setTranslateStatus(`Switching translation to ${nextHost}…`, { loading: true })
      );

      hideTranslateStatus();
      lastStudioTranslation = data.translated_text || "";
      renderMarkdownSafe(trOutput, lastStudioTranslation);
      trOutput.classList.remove("hidden");
      copyTranslatedBtn.classList.remove("hidden");
    } catch (err) {
      setTranslateStatus(err.message || "Translation failed.", { isError: true });
    } finally {
      trBtn.disabled = false;
    }
  }

  // ---------------------------------------------------------
  // Event Wiring & Init
  // ---------------------------------------------------------
  modeBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      modeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      modePanels.comments.classList.toggle("active", mode === "comments");
      modePanels.video.classList.toggle("active", mode === "video");

      // Auto-load cached video summary when user switches to Video AI tab
      if (mode === "video" && currentVideoId && !currentSummaryOriginal) {
        const cacheKey = `${CACHE_PREFIX}${currentVideoId}`;
        const stored = await extApi.storage.local.get(cacheKey);
        if (stored && stored[cacheKey]) {
          showWorkspace(stored[cacheKey].transcript, stored[cacheKey].summary, true);
        }
      }
    });
  });

  vTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.vtab;
      vTabBtns.forEach((b) => b.classList.toggle("active", b === btn));
      Object.entries(vPanels).forEach(([key, panel]) => {
        panel.classList.toggle("active", key === target);
      });
    });
  });

  runBtn.addEventListener("click", () => runVideoPipeline(false));
  refreshBtn.addEventListener("click", () => runVideoPipeline(true));
  copySummaryBtn.addEventListener("click", () => copyWithFeedback(currentSummaryDisplayed, copySummaryBtn));
  copyTranscriptBtn.addEventListener("click", () =>
    copyWithFeedback(currentTranscriptData?.full_transcript || "", copyTranscriptBtn)
  );
  copyTranslatedBtn.addEventListener("click", () =>
    copyWithFeedback(lastStudioTranslation, copyTranslatedBtn)
  );
  searchInput.addEventListener("input", () => renderTranscript(searchInput.value));
  langChips.forEach((chip) => {
    chip.addEventListener("click", () => handleQuickSummaryTranslate(chip.dataset.lang));
  });
  trBtn.addEventListener("click", handleStudioTranslate);

  async function initVideoTab() {
    try {
      const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      activeTabId = activeTab?.id ?? null;
      currentVideoId = extractVideoId(activeTab?.url);

      if (!currentVideoId) {
        setStatus("Open any YouTube video or Short to summarize its transcript.");
        return;
      }
      runBtn.disabled = false;
    } catch (_) {
      setStatus("Could not read active tab.", { isError: true });
    }
  }

  initVideoTab();
})();