<div align="center">

# CommentLens

**See the real mood behind YouTube comments — with a browser extension, full-stack web dashboard, ONNX INT8 sentiment inference, and 5-cloud failover.**

[![CI/CD](https://github.com/jubito27/commentlens/actions/workflows/deploy.yml/badge.svg)](https://github.com/jubito27/commentlens/actions/workflows/deploy.yml)
[![Firefox Add-on](https://img.shields.io/badge/Firefox-Add--on-FF7139?logo=firefox&logoColor=white)](https://addons.mozilla.org/firefox/addon/commentlens/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.11-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[**Web Dashboard**](https://commentlens-web.vercel.app) · [**Compare Videos**](https://commentlens-web.vercel.app/compare) · [**Live Cloud Status**](https://YOUR-COMMENTLENS-WEB.vercel.app/status) · [**Install for Firefox**](https://addons.mozilla.org/firefox/addon/commentlens/) · [**Privacy Policy**](https://YOUR-COMMENTLENS-WEB.vercel.app/privacy)

</div>

---

## Overview

**CommentLens** turns any YouTube video or Short into an instant audience analytics and AI study workspace—requiring **zero user login, zero API keys, and zero paid subscriptions**.

It combines a **Manifest V3 browser extension** (YouTube-native collapsible side panel + popup) with a **Next.js + Supabase companion web app**, backed by a **quantized XLM-RoBERTa ONNX INT8** inference engine, a **shared Upstash Redis global cache**, and a **5-cloud, 4-LLM automatic failover chain**.

> **Preview:** Add screenshots or a 20-second demo GIF in `docs/assets/` and embed them here:
> `![CommentLens Side Panel & Dashboard](docs/assets/demo.gif)`

---

## Key Features

### Browser Extension (Firefox & Chrome Manifest V3)
* **YouTube In-Page Collapsible Side Panel:** Stays docked alongside the video player so you can inspect sentiment charts and transcripts without closing the video.
* **Multilingual Sentiment Dashboard:** Real-time Positive, Neutral, and Negative classification across English, Hindi, Hinglish, and global languages with a 0–100 **Audience Vibe Meter**, toggleable **Donut/Pie charts**, **Vertical Bar comparisons**, **Sentiment Over Time** trend lines, and **Top Trending Keywords**.
* **Video AI Workspace:** Generates structured video summaries, extracts captions directly inside the browser tab (bypassing datacenter IP blocks), renders **clickable `[mm:ss]` timestamp transcripts** that seek the YouTube player, and translates into Hindi, Hinglish, and 10+ languages.
* **1-Click Shareable Web Reports:** Publishes any analysed video to a permanent `/report/[id]` URL straight from YouTube.

### Full-Stack Web Dashboard (`web/`)
* **Shareable Reports (`/report/[id]`):** Permanent public sentiment reports stored in Supabase PostgreSQL with OpenGraph metadata and PDF export.
* **Video-vs-Video Comparison (`/compare`):** Benchmarks 2–3 YouTube videos in parallel, highlighting top Vibe Scores, lowest complaint rates, keyword diffs, and cross-video AI audience gap insights.
* **Live Multi-Cloud Telemetry (`/status`):** Real-time health checks, round-trip latency bars, Redis `PING` checks, Supabase record counts, and an on-demand **Deep LLM Probe** across all 4 LLM providers.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        EXT["Firefox / Chrome Extension<br/>(Docked Side Panel + Content Script)"]
        WEB["Next.js 16 Web Dashboard<br/>(/, /report, /compare, /status)"]
    end

    subgraph Data["Shared Data & Cache Layer"]
        REDIS[("Upstash Redis<br/>Global Cache · <100ms hits")]
        SUPA[("Supabase PostgreSQL<br/>Reports & Comparisons")]
    end

    subgraph ML["2-Cloud ML Sentiment Failover"]
        MODAL_ML["1. Modal Serverless<br/>XLM-RoBERTa ONNX INT8<br/>(Memory Snapshot)"]
        HF_ML["2. Hugging Face Space<br/>ZeroGPU PyTorch Fallback"]
    end

    subgraph LLM["5-Cloud LLM API Failover"]
        HOSTS["1. Vercel → 2. Netlify → 3. Render<br/>→ 4. Modal Video API → 5. AWS Lambda"]
        CHAIN["4-LLM Provider Chain<br/>Gemini → OpenRouter → Groq → Cohere"]
    end

    EXT -->|"Browser Captions / Video ID"| WEB
    EXT -->|"Sentiment"| MODAL_ML
    EXT -->|"Summarize / Translate"| HOSTS
    WEB --> REDIS
    WEB --> SUPA
    WEB --> MODAL_ML
    WEB --> HOSTS

    MODAL_ML -.->|"Circuit Breaker / Fallback"| HF_ML
    MODAL_ML <--> REDIS
    HF_ML <--> REDIS
    HOSTS <--> REDIS
    HOSTS --> CHAIN

ML Evolution & Engineering Benchmarks1. Sentiment Model ProgressionStageModel / PipelineEvaluation ResultKey Takeawayv0.1 BaselineCountVectorizer (1,500 unigrams) + LightGBM82.57% Acc · 0.80 Macro F1Fast CPU baseline; missed negation and phrase polarityv0.2 Tuned ClassicalCountVectorizer (6,000 bigrams) + Balanced LightGBM87.30% Acc · 0.86 Macro F1Strong English baseline, but failed on sarcasm and non-English commentsv1.0 Productioncardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual (reordered head + confidence guardrail)Handles multilingual praise, tech sarcasm, and emojis out of the boxZero-shot handles English + global languages reliably; Romanized Hinglish fine-tuning scheduled in Roadmap2. Latency & Cold-Start Optimisation (100–150 Comments)Optimization StepTypical LatencyEngineering ImpactStandard PyTorch FP32 on Serverless CPU~6–10s cold / ~4–6s warmHigh memory footprint (~2 GB RAM)Modal Memory Snapshot + ONNX Runtime INT8~1.2–1.8s warm~2.5–3x faster CPU inference, ~60% lower RAM, duplicate comment deduplicationUpstash Redis Shared Global Cache<100 msZero ML compute & zero YouTube API quota across extension + web dashboardTech StackLayerTechnologiesBrowser ExtensionManifest V3, Vanilla JS, SVG/CSS Charts (zero CSP issues), Firefox AMO & Chrome Web Store dual packagingWeb DashboardNext.js 16 (App Router, Turbopack), React, Tailwind CSS, Supabase PostgreSQLML & Backend APIsPython 3.11, FastAPI, ONNX Runtime (INT8), PyTorch, Hugging Face Transformers, Node.js 22 (Netlify/AWS)Cloud & DevOpsModal, Hugging Face Spaces, Vercel, Netlify, Render, AWS Lambda, Upstash Redis, GitHub Actions CI/CDRepository StructurePlaintextcommentlens/
├── .github/workflows/
│   └── deploy.yml              # CI (pytest, py_compile, manifest/secret checks) + CD (Modal, HF, AWS)
├── backend/
│   ├── core.py                 # Single source of truth: YouTube fetch, ONNX/PyTorch XLM-R, keywords, timeline
│   ├── video_core.py           # 4-LLM fallback chain (Gemini -> OpenRouter -> Groq -> Cohere)
│   ├── video_server.py         # FastAPI app for Vercel, Render, and Modal Video API
│   ├── modal_app.py            # Modal ONNX INT8 sentiment + lightweight Video API containers
│   ├── app.py                  # Hugging Face Space ZeroGPU wrapper
│   ├── redis_cache.py          # Zero-dependency Upstash Redis REST client
│   └── tests/test_api.py       # Automated FastAPI & utility pytest suite
├── extension/
│   ├── manifest.json           # Manifest V3 config (Firefox & Chrome compatible)
│   ├── content.js              # YouTube docked side panel, caption extraction, timestamp seeking
│   ├── popup.html / styles.css # Interactive SVG charts & workspace UI
│   ├── popup.js / video.js     # Multi-cloud failover + circuit-breaker client
│   └── icons/                  # 16px, 48px, 128px PNG store icons
├── netlify-api/                # Zero-dependency Node.js Netlify Functions v2 mirror
├── scripts/
│   ├── generate_icons.py       # SVG -> 16/48/128 PNG generator
│   └── build-extension.sh      # Builds clean Firefox & Chrome store .zip bundles
└── web/                        # Next.js 16 SaaS dashboard (/, /report/[id], /compare, /status, /privacy)
Local Development & Testing1. Run Backend TestsBashpip install -r backend/requirements-video.txt pytest httpx
pytest backend/tests -v
2. Run the Next.js Web DashboardBashcd web
cp .env.local.example .env.local   # Fill Supabase, Upstash, Modal, HF & LLM_BACKEND_URLS
npm install
npm run dev
# Open http://localhost:3000, /compare, and /status
3. Build Store-Ready Extension Bundles (Firefox & Chrome)Bash./scripts/build-extension.sh
# Outputs:
#   dist/commentlens-firefox-v2.1.0.zip
#   dist/commentlens-chrome-v2.1.0.zip
Load locally in Firefox via about:debugging#/runtime/this-firefox → Load Temporary Add-on, or in Chrome via chrome://extensions → Developer mode → Load unpacked.CI/CD PipelineEvery push to main runs GitHub Actions (.github/workflows/deploy.yml):ci-backend: Syntax-checks all Python modules and runs pytest backend/tests -v.ci-extension: Validates manifest.json, verifies referenced files exist, enforces secret hygiene (blocks commits containing extension/secrets.js), and syntax-checks all extension/serverless JS.Automated Multi-Cloud CD: On green CI, automatically deploys Modal, syncs Hugging Face Space, and updates AWS Lambda (while Vercel, Netlify, and Render auto-deploy directly from GitHub).Roadmap[x] YouTube-native collapsible side panel & interactive SVG analytics[x] 5-cloud LLM failover + 2-cloud ONNX INT8 ML failover[x] Next.js + Supabase companion web dashboard (/report/[id], /compare)[x] Shared Upstash Redis global cache, GitHub Actions CI/CD & live /status telemetry[x] Public Firefox Add-ons (AMO) submission & Chrome Web Store packaging[ ] Ask AI (Video + Comments Q&A): Chat across transcript and audience comments with clickable timestamp citations[ ] Fine-Tuned Hinglish Model: Fine-tune XLM-RoBERTa on SemEval-2020 SentiMix Hinglish and publish to Hugging Face Hub[ ] Aspect-Based Sentiment & Smart Spam Filter: Auto-bucket feedback (Audio, Content, Pacing, Pricing) and filter promo/bot spam