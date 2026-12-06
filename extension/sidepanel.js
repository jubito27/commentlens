(() => {
  const rawBrowser = typeof window.browser !== "undefined" ? window.browser : null;
  const rawChrome = typeof window.chrome !== "undefined" ? window.chrome : null;
  const baseApi = rawBrowser || rawChrome;

  const appRoot = document.getElementById("sp-app-root");
  const widthBtn = document.getElementById("sp-width-btn");
  const reloadBtn = document.getElementById("sp-reload-btn");
  const closeBtn = document.getElementById("sp-close-btn");

  const params = new URLSearchParams(window.location.search);
  const activeVideoId = params.get("v") || "";
  const activePageUrl =
    params.get("url") ||
    (activeVideoId ? `https://www.youtube.com/watch?v=${activeVideoId}` : "");

  // Hard-lock full height inline as an extra safeguard against any CSS cap
  document.body.style.setProperty("height", "auto", "important");
  document.body.style.setProperty("min-height", "100%", "important");
  document.body.style.setProperty("height", "100%", "important");
  document.body.style.setProperty("max-height", "none", "important");

  let reqSeq = 0;
  const pendingRequests = new Map();

  function sendBridgeRequest(message) {
    return new Promise((resolve, reject) => {
      const requestId = `cl_req_${++reqSeq}_${Date.now()}`;
      const timer = setTimeout(() => {
        pendingRequests.delete(requestId);
        reject(new Error("YouTube page did not respond in time."));
      }, 20000);

      pendingRequests.set(requestId, { resolve, reject, timer });
      window.parent.postMessage(
        { source: "commentlens-panel", action: "BRIDGE_REQUEST", requestId, message },
        "*"
      );
    });
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.source !== "commentlens-host") return;

    if (data.action === "BRIDGE_RESPONSE" && data.requestId) {
      const entry = pendingRequests.get(data.requestId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingRequests.delete(data.requestId);
        entry.resolve(data.payload);
      }
      return;
    }

    if (data.action === "VIDEO_CHANGED") {
      const nextUrl = `${baseApi.runtime.getURL("sidepanel.html")}?v=${encodeURIComponent(
        data.videoId || ""
      )}&url=${encodeURIComponent(data.url || "")}`;
      window.location.replace(nextUrl);
    }
  });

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

  // Virtual tabs & scripting shim so untouched popup.js and video.js work seamlessly
  const tabsShim = {
    query(_queryInfo, callback) {
      const result = [
        {
          id: 1,
          active: true,
          currentWindow: true,
          url: activePageUrl
        }
      ];
      if (typeof callback === "function") {
        callback(result);
        return;
      }
      return Promise.resolve(result);
    },
    sendMessage(_tabId, message, callback) {
      const p = sendBridgeRequest(message);
      if (typeof callback === "function") {
        p.then((res) => callback(res)).catch(() => callback(undefined));
        return;
      }
      return p;
    }
  };

  const scriptingShim = {
    executeScript() {
      return Promise.resolve([]);
    }
  };

  function installApiShim(globalName, origApi) {
    if (!origApi) return;
    const proxied = new Proxy(origApi, {
      get(target, prop) {
        if (prop === "tabs") return tabsShim;
        if (prop === "scripting") return scriptingShim;
        const val = target[prop];
        return typeof val === "function" ? val.bind(target) : val;
      }
    });

    try {
      Object.defineProperty(window, globalName, {
        value: proxied,
        writable: true,
        configurable: true
      });
    } catch (_) {
      try {
        origApi.tabs = tabsShim;
        origApi.scripting = scriptingShim;
      } catch (__) {}
    }
  }

  installApiShim("browser", rawBrowser);
  installApiShim("chrome", rawChrome);

  widthBtn.addEventListener("click", () => {
    window.parent.postMessage(
      { source: "commentlens-panel", action: "TOGGLE_WIDTH" },
      "*"
    );
  });

  reloadBtn.addEventListener("click", () => {
    window.location.reload();
  });

  closeBtn.addEventListener("click", () => {
    window.parent.postMessage(
      { source: "commentlens-panel", action: "CLOSE_PANEL" },
      "*"
    );
  });

  window.addEventListener("wheel", (e) => {
    const inner = e.target.closest("#vid-transcript-list");
    if (inner && inner.scrollHeight > inner.clientHeight) {
      const innerCanScroll =
        (e.deltaY < 0 && inner.scrollTop > 0) ||
        (e.deltaY > 0 && inner.scrollTop + inner.clientHeight < inner.scrollHeight - 1);
      if (innerCanScroll) return;
    }

    const root = document.scrollingElement || document.documentElement;
    const rootCanScroll =
      (e.deltaY < 0 && root.scrollTop > 0) ||
      (e.deltaY > 0 && root.scrollTop + root.clientHeight < root.scrollHeight - 1);
    if (!rootCanScroll) {
      e.preventDefault();
    }
  }, { passive: false });

  function loadScriptSequentially(src) {
    return new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => resolve();
      document.body.appendChild(s);
    });
  }

  async function bootstrapPopup() {
    try {
      const resp = await fetch(baseApi.runtime.getURL("popup.html"));
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const themeCss = document.getElementById("sp-theme-css");

      // Load any extra stylesheets from popup.html before sidepanel.css (never duplicate styles.css)
      for (const link of Array.from(doc.head.querySelectorAll('link[rel="stylesheet"]'))) {
        const href = (link.getAttribute("href") || "").trim();
        if (!href || href.toLowerCase().endsWith("styles.css")) continue;
        const el = document.createElement("link");
        el.rel = "stylesheet";
        el.href = href;
        document.head.insertBefore(el, themeCss);
      }

      // Keep sidepanel.css strictly last in <head> so its full-height & modern rules always win
      if (themeCss) document.head.appendChild(themeCss);

      const scripts = [];
      for (const node of Array.from(doc.body.childNodes)) {
        if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "SCRIPT") {
          const src = node.getAttribute("src");
          if (src) scripts.push(src);
        } else {
          appRoot.appendChild(document.importNode(node, true));
        }
      }

      for (const src of scripts) {
        await loadScriptSequentially(src);
      }
    } catch (err) {
      appRoot.textContent = `Could not initialize panel: ${err.message}`;
    }
  }

  bootstrapPopup();
})();