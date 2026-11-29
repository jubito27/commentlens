(() => {
  const extApi = typeof browser !== "undefined" ? browser : chrome;
  const VIDEO_BACKENDS = window.COMMENTLENS_CONFIG?.LLM_PROVIDERS || [];

  const COOLDOWN_MS = 2 * 60 * 1000;
  const TR_CACHE_PREFIX = "cl_vid_tr_v2_";
  const SUM_CACHE_PREFIX = "cl_vid_sum_v2_";

  const modeBtns = document.querySelectorAll(".mode-btn");
  const modePanels = {
    comments: document.getElementById("mode-comments"),
    video: document.getElementById("mode-video")
  };

  const vTabBtns = document.querySelectorAll("#mode-video .vid-tab-btn");
  const vPanels = {
    transcript: document.getElementById("vtab-transcript"),
    summary: document.getElementById("vtab-summary"),
    translate: document.getElementById("vtab-translate")
  };
  const dotTranscript = document.getElementById("vid-dot-transcript");
  const dotSummary = document.getElementById("vid-dot-summary");

  const fetchTrBtn = document.getElementById("vid-fetch-tr-btn");
  const trCta = document.getElementById("vid-tr-cta");
  const trRefreshBtn = document.getElementById("vid-tr-refresh-btn");
  const trLoadStatus = document.getElementById("vid-tr-load-status");
  const trLoadSpinner = document.getElementById("vid-tr-load-spinner");
  const trLoadText = document.getElementById("vid-tr-load-text");
  const trContentWrap = document.getElementById("vid-tr-content-wrap");
  const langPill = document.getElementById("vid-lang-pill");
  const copyTranscriptBtn = document.getElementById("vid-copy-transcript");
  const exportTrBtn = document.getElementById("vid-export-tr-btn");
  const searchInput = document.getElementById("vid-transcript-search");
  const transcriptCount = document.getElementById("vid-transcript-count");
  const transcriptList = document.getElementById("vid-transcript-list");

  const genSumBtn = document.getElementById("vid-gen-sum-btn");
  const sumCta = document.getElementById("vid-sum-cta");
  const sumRefreshBtn = document.getElementById("vid-sum-refresh-btn");
  const sumStatus = document.getElementById("vid-sum-status");
  const sumSpinner = document.getElementById("vid-sum-spinner");
  const sumStatusText = document.getElementById("vid-sum-status-text");
  const sumSkeleton = document.getElementById("vid-sum-skeleton");
  const sumContentWrap = document.getElementById("vid-sum-content-wrap");
  const providerPill = document.getElementById("vid-provider-pill");
  const copySummaryBtn = document.getElementById("vid-copy-summary");
  const langChips = document.querySelectorAll(".lang-chip");
  const summaryContent = document.getElementById("vid-summary-content");

  const trSourceSelect = document.getElementById("vid-tr-source");
  const trLangSelect = document.getElementById("vid-tr-lang");
  const translateBtn = document.getElementById("vid-translate-btn");
  const translateStatus = document.getElementById("vid-translate-status");
  const translateSpinner = document.getElementById("vid-translate-spinner");
  const translateText = document.getElementById("vid-translate-text");
  const translateOutput = document.getElementById("vid-translate-output");
  const copyTranslatedBtn = document.getElementById("vid-copy-translated");

  let activeTabId = null;
  let currentVideoId = null;
  let currentTranscriptData = null;
  let inFlightTranscriptPromise = null;
  let currentSummaryOriginal = "";
  let currentSummaryDisplayed = "";
  let summaryTranslations = {};
  let lastStudioTranslation = "";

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

  function showBoxStatus(box, spin, textEl, msg, { loading = false, isError = false } = {}) {
    box.classList.remove("hidden", "error");
    if (isError) box.classList.add("error");
    spin.classList.toggle("hidden", !loading);
    textEl.textContent = msg;
  }

  function hideBoxStatus(box, spin) {
    box.classList.add("hidden");
    spin.classList.add("hidden");
  }

  function renderMd(container, text) {
    if (typeof window.CommentLensMD === "function") window.CommentLensMD(container, text);
    else container.textContent = text || "";
  }

  async function copyWithFeedback(text, btn) {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    const old = btn.textContent;
    btn.textContent = "Copied ✓";
    setTimeout(() => { btn.textContent = old; }, 1300);
  }

  // Auto-inject content.js if the YouTube tab was opened before extension reload
  async function sendTabMessageSafe(tabId, message) {
    try {
      return await extApi.tabs.sendMessage(tabId, message);
    } catch (_) {
      if (extApi.scripting && typeof extApi.scripting.executeScript === "function") {
        await extApi.scripting.executeScript({
          target: { tabId },
          files: ["content.js"]
        });
        return await extApi.tabs.sendMessage(tabId, message);
      }
      throw new Error("Refresh the YouTube tab once so CommentLens can attach.");
    }
  }

  // Silent Render Wake-up Ping (runs in parallel when popup opens — 0 AI credits)
  function warmupLlmBackendSilent() {
    const primary = VIDEO_BACKENDS.find((b) => b.url && !b.url.includes("PASTE_"));
    if (!primary) return;
    fetch(`${primary.url.replace(/\/+$/, "")}/api/health`, { method: "GET" }).catch(() => {});
  }

  async function callVideoApi(path, payload, onSwitching) {
    const backends = VIDEO_BACKENDS.filter((b) => b.url && !b.url.includes("PASTE_"));
    if (!backends.length) {
      throw new Error("Paste your Render URL in extension/config.js first.");
    }

    const cdKey = "cl_vid_cooldowns";
    const stored = await extApi.storage.local.get(cdKey);
    const cooldowns = stored[cdKey] || {};
    const now = Date.now();
    const ordered = [
      ...backends.filter((b) => !(cooldowns[b.id] && now < cooldowns[b.id])),
      ...backends.filter((b) => cooldowns[b.id] && now < cooldowns[b.id])
    ];

    const timeoutMs = ordered.length === 1 ? 55000 : 35000;
    const errors = [];

    for (let i = 0; i < ordered.length; i++) {
      const b = ordered[i];
      if (i > 0 && typeof onSwitching === "function") onSwitching(b.name);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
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
        errors.push(`${b.name}: ${err.name === "AbortError" ? "Timed out" : err.message}`);
        cooldowns[b.id] = Date.now() + COOLDOWN_MS;
        await extApi.storage.local.set({ [cdKey]: cooldowns });
      }
    }
    throw new Error(`Video backends failed (${errors.join(" | ")})`);
  }

  function renderTranscriptSegments(filterText = "") {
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
      li.textContent = q ? "No matching lines." : "No timestamped segments available.";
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
          sendTabMessageSafe(activeTabId, { action: "SEEK_VIDEO", seconds: seg.start }).catch(() => {});
        }
      });

      const txt = document.createElement("span");
      txt.className = "tr-text";
      txt.textContent = seg.text;

      li.append(tsBtn, txt);
      frag.appendChild(li);
    }
    transcriptList.appendChild(frag);
  }

  function showTranscriptUi(data) {
    currentTranscriptData = data;
    hideBoxStatus(trLoadStatus, trLoadSpinner);
    trCta.classList.add("hidden");
    trContentWrap.classList.remove("hidden");
    langPill.textContent = (data.language || "auto").toUpperCase();
    langPill.classList.remove("hidden");
    copyTranscriptBtn.classList.remove("hidden");
    exportTrBtn.classList.remove("hidden");
    trRefreshBtn.classList.remove("hidden");
    dotTranscript.classList.remove("hidden");
    renderTranscriptSegments(searchInput.value);
  }

  // Deduplicated Browser-First Transcript Fetcher (never hits blocked cloud IPs unnecessarily)
  async function ensureTranscript({ forceRefresh = false, statusCb = null } = {}) {
    if (!currentVideoId) throw new Error("Open a YouTube video first.");
    const cacheKey = `${TR_CACHE_PREFIX}${currentVideoId}`;

    if (!forceRefresh) {
      if (currentTranscriptData?.full_transcript) return currentTranscriptData;
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]?.full_transcript) {
        showTranscriptUi(stored[cacheKey]);
        return stored[cacheKey];
      }
      if (inFlightTranscriptPromise) {
        if (statusCb) statusCb("Finishing background transcript fetch…");
        return await inFlightTranscriptPromise;
      }
    }

    const task = (async () => {
      if (statusCb) statusCb("Extracting transcript from YouTube tab (0 AI credits)…");

      if (activeTabId === null) {
        throw new Error("Active YouTube tab not found.");
      }

      const res = await sendTabMessageSafe(activeTabId, {
        action: "GET_TRANSCRIPT",
        videoId: currentVideoId
      });

      if (res?.success && res.full_transcript) {
        await extApi.storage.local.set({ [cacheKey]: res });
        showTranscriptUi(res);
        return res;
      }

      if (res?.disabled) {
        throw new Error("Captions/transcripts are disabled by the creator on this video.");
      }

      throw new Error(res?.error || "Could not extract transcript from this YouTube tab. Refresh the tab once and retry.");
    })();

    inFlightTranscriptPromise = task;
    try {
      return await task;
    } finally {
      if (inFlightTranscriptPromise === task) inFlightTranscriptPromise = null;
    }
  }

  async function handleFetchTranscriptClick(forceRefresh = false) {
    fetchTrBtn.disabled = true;
    showBoxStatus(trLoadStatus, trLoadSpinner, trLoadText, "Extracting transcript (0 AI credits)…", { loading: true });
    try {
      await ensureTranscript({
        forceRefresh,
        statusCb: (m) => showBoxStatus(trLoadStatus, trLoadSpinner, trLoadText, m, { loading: true })
      });
    } catch (err) {
      showBoxStatus(trLoadStatus, trLoadSpinner, trLoadText, err.message || "Transcript unavailable.", { isError: true });
    } finally {
      fetchTrBtn.disabled = false;
    }
  }

  function showSummaryUi(summaryObj, fromCache = false) {
    currentSummaryOriginal = summaryObj.summary || "";
    currentSummaryDisplayed = currentSummaryOriginal;
    summaryTranslations = summaryObj.translations || {};

    hideBoxStatus(sumStatus, sumSpinner);
    sumSkeleton.classList.add("hidden");
    sumCta.classList.add("hidden");
    sumContentWrap.classList.remove("hidden");
    copySummaryBtn.classList.remove("hidden");
    sumRefreshBtn.classList.remove("hidden");
    dotSummary.classList.remove("hidden");

    const llmTag = summaryObj.llm_provider ? ` • ${summaryObj.llm_provider}` : "";
    providerPill.textContent = fromCache ? `Cached${llmTag}` : `Via ${summaryObj.hostName || "API"}${llmTag}`;
    providerPill.classList.remove("hidden");

    langChips.forEach((c) => c.classList.toggle("active", c.dataset.lang === "Original"));
    renderMd(summaryContent, currentSummaryOriginal);
  }

  async function handleGenerateSummaryClick(forceRefresh = false) {
    if (!currentVideoId) return;
    const cacheKey = `${SUM_CACHE_PREFIX}${currentVideoId}`;

    if (!forceRefresh) {
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]?.summary) {
        showSummaryUi(stored[cacheKey], true);
        return;
      }
    }

    genSumBtn.disabled = true;
    sumCta.classList.add("hidden");
    sumContentWrap.classList.add("hidden");
    sumSkeleton.classList.remove("hidden");
    showBoxStatus(sumStatus, sumSpinner, sumStatusText, "Loading cached transcript…", { loading: true });

    try {
      const transcriptData = await ensureTranscript({
        forceRefresh: false,
        statusCb: (m) => showBoxStatus(sumStatus, sumSpinner, sumStatusText, m, { loading: true })
      });

      showBoxStatus(sumStatus, sumSpinner, sumStatusText, "Generating structured AI summary…", { loading: true });
      const { data: sumRes, hostName } = await callVideoApi(
        "/api/summarize",
        { url: currentVideoId, transcript: transcriptData.full_transcript },
        (nextHost) => showBoxStatus(sumStatus, sumSpinner, sumStatusText, `Switching to ${nextHost}…`, { loading: true })
      );

      const summaryObj = {
        summary: sumRes.summary,
        llm_provider: sumRes.llm_provider || "",
        hostName,
        translations: {}
      };
      await extApi.storage.local.set({ [cacheKey]: summaryObj });
      showSummaryUi(summaryObj, false);
    } catch (err) {
      sumSkeleton.classList.add("hidden");
      sumCta.classList.remove("hidden");
      showBoxStatus(sumStatus, sumSpinner, sumStatusText, err.message || "Summary generation failed.", { isError: true });
    } finally {
      genSumBtn.disabled = false;
    }
  }

  async function handleQuickSummaryTranslate(targetLang) {
    if (!currentSummaryOriginal) return;
    langChips.forEach((c) => c.classList.toggle("active", c.dataset.lang === targetLang));

    if (targetLang === "Original") {
      currentSummaryDisplayed = currentSummaryOriginal;
      renderMd(summaryContent, currentSummaryOriginal);
      return;
    }
    if (summaryTranslations[targetLang]) {
      currentSummaryDisplayed = summaryTranslations[targetLang];
      renderMd(summaryContent, summaryTranslations[targetLang]);
      return;
    }

    showBoxStatus(sumStatus, sumSpinner, sumStatusText, `Translating summary to ${targetLang}…`, { loading: true });
    try {
      const { data, hostName } = await callVideoApi(
        "/api/translate",
        { text: currentSummaryOriginal, target_language: targetLang },
        (host) => showBoxStatus(sumStatus, sumSpinner, sumStatusText, `Switching to ${host}…`, { loading: true })
      );
      hideBoxStatus(sumStatus, sumSpinner);
      summaryTranslations[targetLang] = data.translated_text;
      currentSummaryDisplayed = data.translated_text;
      renderMd(summaryContent, data.translated_text);

      const cacheKey = `${SUM_CACHE_PREFIX}${currentVideoId}`;
      const stored = await extApi.storage.local.get(cacheKey);
      if (stored?.[cacheKey]) {
        stored[cacheKey].translations = summaryTranslations;
        await extApi.storage.local.set({ [cacheKey]: stored[cacheKey] });
      }
      providerPill.textContent = `Via ${hostName}${data.llm_provider ? " • " + data.llm_provider : ""}`;
    } catch (err) {
      showBoxStatus(sumStatus, sumSpinner, sumStatusText, err.message || "Translation failed.", { isError: true });
    }
  }

  async function handleStudioTranslate() {
    const sourceType = trSourceSelect.value;
    const targetLang = trLangSelect.value;

    translateBtn.disabled = true;
    copyTranslatedBtn.classList.add("hidden");
    translateOutput.classList.add("hidden");

    try {
      let sourceText = "";
      if (sourceType === "summary") {
        if (!currentSummaryOriginal) {
          throw new Error("Summary not generated yet. Switch Source to 'Full Transcript' or generate Summary first.");
        }
        sourceText = currentSummaryOriginal;
      } else {
        showBoxStatus(translateStatus, translateSpinner, translateText, "Preparing transcript…", { loading: true });
        const trData = await ensureTranscript({
          statusCb: (m) => showBoxStatus(translateStatus, translateSpinner, translateText, m, { loading: true })
        });
        sourceText = trData.full_transcript;
      }

      showBoxStatus(translateStatus, translateSpinner, translateText, `Translating ${sourceType} into ${targetLang}…`, { loading: true });
      const { data } = await callVideoApi(
        "/api/translate",
        { text: sourceText, target_language: targetLang },
        (host) => showBoxStatus(translateStatus, translateSpinner, translateText, `Switching to ${host}…`, { loading: true })
      );

      hideBoxStatus(translateStatus, translateSpinner);
      lastStudioTranslation = data.translated_text || "";
      renderMd(translateOutput, lastStudioTranslation);
      translateOutput.classList.remove("hidden");
      copyTranslatedBtn.classList.remove("hidden");
    } catch (err) {
      showBoxStatus(translateStatus, translateSpinner, translateText, err.message || "Translation failed.", { isError: true });
    } finally {
      translateBtn.disabled = false;
    }
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.mode;
      modeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      modePanels.comments.classList.toggle("active", mode === "comments");
      modePanels.video.classList.toggle("active", mode === "video");
    });
  });

  vTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.vtab;
      vTabBtns.forEach((b) => b.classList.toggle("active", b === btn));
      Object.entries(vPanels).forEach(([k, p]) => p.classList.toggle("active", k === target));
    });
  });

  fetchTrBtn.addEventListener("click", () => handleFetchTranscriptClick(false));
  trRefreshBtn.addEventListener("click", () => handleFetchTranscriptClick(true));
  copyTranscriptBtn.addEventListener("click", () =>
    copyWithFeedback(currentTranscriptData?.full_transcript || "", copyTranscriptBtn)
  );
  exportTrBtn.addEventListener("click", () => {
    if (!currentTranscriptData?.segments?.length) return;
    const text = currentTranscriptData.segments.map((s) => `[${s.timestamp}] ${s.text}`).join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transcript_${currentVideoId || "video"}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  searchInput.addEventListener("input", () => renderTranscriptSegments(searchInput.value));

  genSumBtn.addEventListener("click", () => handleGenerateSummaryClick(false));
  sumRefreshBtn.addEventListener("click", () => handleGenerateSummaryClick(true));
  copySummaryBtn.addEventListener("click", () => copyWithFeedback(currentSummaryDisplayed, copySummaryBtn));
  langChips.forEach((c) => c.addEventListener("click", () => handleQuickSummaryTranslate(c.dataset.lang)));

  translateBtn.addEventListener("click", handleStudioTranslate);
  copyTranslatedBtn.addEventListener("click", () => copyWithFeedback(lastStudioTranslation, copyTranslatedBtn));

  async function initVideo() {
    try {
      const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
      activeTabId = tabs[0]?.id ?? null;
      currentVideoId = extractVideoId(tabs[0]?.url);
      if (!currentVideoId) return;

      fetchTrBtn.disabled = false;
      genSumBtn.disabled = false;
      translateBtn.disabled = false;

      // PARALLEL STARTUP:
      // 1. Silent Render wake-up ping (kills 35s cold-start wait before user clicks Summary/Translate)
      warmupLlmBackendSilent();

      // 2. Restore local cache + Silent background transcript prefetch (0 AI credits)
      const [trStored, sumStored] = await Promise.all([
        extApi.storage.local.get(`${TR_CACHE_PREFIX}${currentVideoId}`),
        extApi.storage.local.get(`${SUM_CACHE_PREFIX}${currentVideoId}`)
      ]);

      if (sumStored?.[`${SUM_CACHE_PREFIX}${currentVideoId}`]) {
        showSummaryUi(sumStored[`${SUM_CACHE_PREFIX}${currentVideoId}`], true);
      }

      if (trStored?.[`${TR_CACHE_PREFIX}${currentVideoId}`]) {
        showTranscriptUi(trStored[`${TR_CACHE_PREFIX}${currentVideoId}`]);
      } else {
        // Silently prefetch transcript in background while user views Comments
        ensureTranscript({ forceRefresh: false }).catch(() => {
          // Silent fail in background; manual button stays ready if user switches tab
        });
      }
    } catch (_) {}
  }

  initVideo();
})();