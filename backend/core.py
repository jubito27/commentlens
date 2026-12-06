from collections import Counter
from datetime import datetime
import html
import os
import re
import time
from typing import Dict, List

import numpy as np
import requests
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer
from redis_cache import cache_get, cache_set

MODEL_NAME = "cardiffnlp/twitter-xlm-roberta-base-sentiment-multilingual"
CONFIDENCE_THRESHOLD = 0.45

STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "was", "were",
    "have", "has", "had", "not", "but", "all", "can", "from", "they", "them", "their",
    "there", "here", "what", "when", "where", "which", "who", "why", "how", "will",
    "would", "could", "should", "just", "like", "very", "really", "actually", "about",
    "more", "most", "some", "any", "only", "also", "even", "still", "much", "many",
    "been", "being", "into", "over", "than", "then", "now", "out", "get", "got", "one",
    "two", "too", "its", "it's", "dont", "don't", "did", "does", "didn't", "cant",
    "can't", "won't", "you're", "i'm", "ive", "i've", "that's", "there's", "video",
    "videos", "youtube", "channel", "watch", "watching", "watched", "make", "made",
    "know", "think", "want", "need", "people", "time", "good", "great", "best", "nice",
    "well", "thanks", "thank", "please", "bro", "dude", "man", "guys", "sir", "https",
    "http", "www", "com",
    "hai", "hain", "tha", "thi", "the", "aur", "bhi", "nahi", "nhi", "kya", "bhai",
    "yaar", "kar", "karo", "kiya", "karna", "karke", "raha", "rahi", "rahe", "mein",
    "main", "mai", "liye", "bahut", "bohot", "ekdum", "wala", "wali", "wale", "hota",
    "hoti", "hote", "kuch", "sab", "abhi", "yeh", "woh", "tum", "aap", "hum", "mere",
    "mera", "meri", "tera", "teri", "apna", "apne", "uska", "uski", "unke", "iske",
    "baat", "log", "toh", "par", "koi", "sirf", "agar", "jab", "tab", "aise", "waise",
    "jaise", "kaun", "kitna", "itna", "hoga", "hogi", "honge", "gaya", "gayi", "gaye",
    "dekh", "dekha", "dekho", "bola", "bolo", "diya", "liya", "hua", "hui", "hue",
}


def extract_video_id(value: str) -> str:
    value = (value or "").strip()
    if re.fullmatch(r"[a-zA-Z0-9_-]{11}", value):
        return value
    patterns = [
        r"[?&]v=([a-zA-Z0-9_-]{11})",
        r"(?:youtu\.be/|youtube\.com/(?:shorts|embed|live)/)([a-zA-Z0-9_-]{11})",
    ]
    for pattern in patterns:
        match = re.search(pattern, value)
        if match:
            return match.group(1)
    return ""


def clean_text(text: str) -> str:
    text = html.unescape(text)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def fetch_youtube_comments(video_id: str, max_comments: int = 150) -> List[Dict]:
    api_key = os.getenv("YOUTUBE_API_KEY", "")
    if not api_key:
        raise RuntimeError("YOUTUBE_API_KEY secret missing on server.")

    items_out = []
    next_page_token = None
    url = "https://www.googleapis.com/youtube/v3/commentThreads"

    with requests.Session() as session:
        while len(items_out) < max_comments:
            params = {
                "part": "snippet",
                "videoId": video_id,
                "maxResults": min(100, max_comments - len(items_out)),
                "order": "relevance",
                "textFormat": "plainText",
                "key": api_key,
            }
            if next_page_token:
                params["pageToken"] = next_page_token

            resp = session.get(url, params=params, timeout=10)
            if resp.status_code != 200:
                err_msg = resp.json().get("error", {}).get("message", "YouTube API error")
                raise ValueError(f"YouTube API error ({resp.status_code}): {err_msg}")

            data = resp.json()
            for item in data.get("items", []):
                snippet = item["snippet"]["topLevelComment"]["snippet"]
                cleaned = clean_text(snippet.get("textDisplay", ""))
                if cleaned:
                    items_out.append(
                        {
                            "text": cleaned,
                            "published_at": snippet.get("publishedAt", ""),
                            "likes": int(snippet.get("likeCount", 0) or 0),
                        }
                    )

            next_page_token = data.get("nextPageToken")
            if not next_page_token:
                break

    return items_out


def extract_top_keywords(scored_items: List[Dict], limit: int = 24) -> List[Dict]:
    word_counts = Counter()
    word_sentiments = {}

    for item in scored_items:
        text_no_urls = re.sub(r"https?://\S+|www\.\S+", " ", item["comment"].lower())
        tokens = re.findall(r"[a-zA-Z]{3,}", text_no_urls)
        unique_words = {w for w in tokens if w not in STOPWORDS}
        sentiment = item["sentiment"]

        for w in unique_words:
            word_counts[w] += 1
            if w not in word_sentiments:
                word_sentiments[w] = {"Positive": 0, "Neutral": 0, "Negative": 0}
            word_sentiments[w][sentiment] += 1

    keywords = []
    for word, count in word_counts.most_common(limit):
        if count < 2 and len(scored_items) >= 15:
            continue
        breakdown = word_sentiments[word]
        dominant = max(breakdown, key=breakdown.get)
        keywords.append(
            {
                "word": word,
                "count": count,
                "sentiment": dominant,
                "breakdown": breakdown,
            }
        )
    return keywords


def build_timeline(scored_items: List[Dict]) -> List[Dict]:
    dated = []
    for item in scored_items:
        raw_ts = item.get("published_at", "")
        if not raw_ts:
            continue
        try:
            dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
            dated.append((dt, item["sentiment"]))
        except ValueError:
            continue

    if not dated:
        return []

    dated.sort(key=lambda x: x[0])
    min_dt, max_dt = dated[0][0], dated[-1][0]
    span_seconds = (max_dt - min_dt).total_seconds()
    unique_days = sorted({dt.date() for dt, _ in dated})
    unique_months = sorted({(dt.year, dt.month) for dt, _ in dated})

    buckets = {}
    if span_seconds < 86400:
        for dt, sent in dated:
            key = dt.strftime("%Y-%m-%d %H")
            buckets.setdefault(key, {"label": dt.strftime("%H:00"), "Positive": 0, "Neutral": 0, "Negative": 0})
            buckets[key][sent] += 1
        ordered_keys = sorted(buckets.keys())[-8:]
    elif len(unique_days) <= 7:
        for dt, sent in dated:
            key = dt.strftime("%Y-%m-%d")
            buckets.setdefault(key, {"label": dt.strftime("%d %b"), "Positive": 0, "Neutral": 0, "Negative": 0})
            buckets[key][sent] += 1
        ordered_keys = sorted(buckets.keys())
    elif 2 <= len(unique_months) <= 8:
        for dt, sent in dated:
            key = dt.strftime("%Y-%m")
            buckets.setdefault(key, {"label": dt.strftime("%b '%y"), "Positive": 0, "Neutral": 0, "Negative": 0})
            buckets[key][sent] += 1
        ordered_keys = sorted(buckets.keys())
    else:
        num_bins = 6
        bin_width = max(1.0, span_seconds / num_bins)
        same_year = min_dt.year == max_dt.year
        for dt, sent in dated:
            idx = min(num_bins - 1, int((dt - min_dt).total_seconds() / bin_width))
            bin_start = datetime.fromtimestamp(min_dt.timestamp() + idx * bin_width, tz=min_dt.tzinfo)
            label = bin_start.strftime("%d %b") if same_year else bin_start.strftime("%b '%y")
            buckets.setdefault(idx, {"label": label, "Positive": 0, "Neutral": 0, "Negative": 0})
            buckets[idx][sent] += 1
        ordered_keys = sorted(buckets.keys())

    timeline = []
    for key in ordered_keys:
        b = buckets[key]
        total = b["Positive"] + b["Neutral"] + b["Negative"]
        if total == 0:
            continue
        timeline.append(
            {
                "label": b["label"],
                "total": total,
                "Positive": b["Positive"],
                "Neutral": b["Neutral"],
                "Negative": b["Negative"],
                "pos_pct": round((b["Positive"] / total) * 100, 1),
                "neu_pct": round((b["Neutral"] / total) * 100, 1),
                "neg_pct": round((b["Negative"] / total) * 100, 1),
            }
        )
    return timeline


class CommentLensAnalyzer:
    def __init__(self):
        self.id2label = {0: "Neutral", 1: "Positive", 2: "Negative"}
        self.use_onnx = False
        self.cache = {}
        

        onnx_dir = os.getenv("ONNX_MODEL_DIR", "")
        onnx_file = os.path.join(onnx_dir, "model_int8.onnx") if onnx_dir else ""

        if onnx_file and os.path.isfile(onnx_file):
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = int(os.getenv("ORT_NUM_THREADS", "4"))
            opts.inter_op_num_threads = 1
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

            self.tokenizer = AutoTokenizer.from_pretrained(onnx_dir)
            self.ort_session = ort.InferenceSession(
                onnx_file, sess_options=opts, providers=["CPUExecutionProvider"]
            )
            self.use_onnx = True
            return

        # Fallback: PyTorch (HF Space ZeroGPU ya local run ke liye)
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        if self.device.type == "cpu":
            torch.set_num_threads(int(os.getenv("TORCH_THREADS", "4")))
            try:
                torch.set_num_interop_threads(1)
            except RuntimeError:
                pass

        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME)
        self.model = AutoModelForSequenceClassification.from_pretrained(MODEL_NAME)

        with torch.no_grad():
            reorder = [1, 2, 0]
            self.model.classifier.out_proj.weight.copy_(self.model.classifier.out_proj.weight[reorder])
            self.model.classifier.out_proj.bias.copy_(self.model.classifier.out_proj.bias[reorder])

        self.model.config.id2label = self.id2label
        self.model.eval()
        if self.device.type != "cpu":
            self.model = self.model.to(self.device)

    def _softmax_np(self, logits: np.ndarray) -> np.ndarray:
        shifted = logits - np.max(logits, axis=-1, keepdims=True)
        exps = np.exp(shifted)
        return exps / np.sum(exps, axis=-1, keepdims=True)

    def score_texts(self, texts: List[str]) -> List[Dict]:
        unique_texts = list(dict.fromkeys(texts))
        order = np.argsort([len(c) for c in unique_texts])
        scored_map = {}

        if self.use_onnx:
            batch_size = 32
            for start in range(0, len(unique_texts), batch_size):
                batch_idx = order[start : start + batch_size]
                batch_texts = [unique_texts[i] for i in batch_idx]
                enc = self.tokenizer(
                    batch_texts,
                    padding=True,
                    truncation=True,
                    max_length=96,
                    return_tensors="np",
                )
                logits = self.ort_session.run(
                    ["logits"],
                    {
                        "input_ids": enc["input_ids"].astype(np.int64),
                        "attention_mask": enc["attention_mask"].astype(np.int64),
                    },
                )[0]
                probs = self._softmax_np(logits)

                for txt, p in zip(batch_texts, probs):
                    pred_id = int(np.argmax(p))
                    conf = float(p[pred_id])
                    sentiment = "Neutral" if conf < CONFIDENCE_THRESHOLD else self.id2label[pred_id]
                    scored_map[txt] = {"sentiment": sentiment, "confidence": round(conf, 4)}
            return [scored_map[t] for t in texts]

        # PyTorch path (GPU / local CPU)
        batch_size = 64 if self.device.type == "cuda" else 32
        with torch.inference_mode():
            for start in range(0, len(unique_texts), batch_size):
                batch_idx = order[start : start + batch_size]
                batch_texts = [unique_texts[i] for i in batch_idx]
                inputs = self.tokenizer(
                    batch_texts,
                    padding=True,
                    truncation=True,
                    max_length=96,
                    return_tensors="pt",
                ).to(self.device)

                if self.device.type == "cuda":
                    with torch.amp.autocast("cuda", dtype=torch.float16):
                        logits = self.model(**inputs).logits
                else:
                    logits = self.model(**inputs).logits

                probs = torch.softmax(logits.float(), dim=-1).cpu().numpy()
                for txt, p in zip(batch_texts, probs):
                    pred_id = int(np.argmax(p))
                    conf = float(p[pred_id])
                    sentiment = "Neutral" if conf < CONFIDENCE_THRESHOLD else self.id2label[pred_id]
                    scored_map[txt] = {"sentiment": sentiment, "confidence": round(conf, 4)}

        return [scored_map[t] for t in texts]

    def analyze(self, video_id: str, max_comments: int = 150) -> Dict:
        t0 = time.perf_counter()
        vid = extract_video_id(video_id)
        if not vid:
            return {"error": "Please provide a valid YouTube video URL or 11-character video ID."}

        max_comments = max(10, min(int(max_comments), 200))
        cache_key = f"v3:{vid}:{max_comments}"
        if cache_key in self.cache:
            return self.cache[cache_key]
        redis_key = f"cl:sent:{vid}:{max_comments}"
        cached = cache_get(redis_key)
        if cached:
            self.cache[cache_key] = cached
            return {**cached, "cache_hit": "upstash-redis"}
        try:
            raw_items = fetch_youtube_comments(vid, max_comments)
        except Exception as exc:
            return {"error": str(exc)}

        if not raw_items:
            return {"error": "No comments found for this video."}

        t_yt = time.perf_counter()
        preds = self.score_texts([item["text"] for item in raw_items])
        t_inf = time.perf_counter()

        scored = []
        counts = {"Positive": 0, "Negative": 0, "Neutral": 0}
        total_chars = 0
        total_words = 0
        total_likes = 0

        for item, pred in zip(raw_items, preds):
            txt = item["text"]
            sent = pred["sentiment"]
            counts[sent] += 1
            total_chars += len(txt)
            total_words += len(txt.split())
            total_likes += item["likes"]

            scored.append(
                {
                    "comment": txt,
                    "sentiment": sent,
                    "confidence": pred["confidence"],
                    "published_at": item["published_at"],
                    "likes": item["likes"],
                }
            )

        total = len(scored)
        percentages = {k: round((v / total) * 100, 2) for k, v in counts.items()}
        overall_mood = max(counts, key=counts.get)

        top_positive = sorted(
            [x for x in scored if x["sentiment"] == "Positive"],
            key=lambda x: x["confidence"],
            reverse=True,
        )[:3]
        top_negative = sorted(
            [x for x in scored if x["sentiment"] == "Negative"],
            key=lambda x: x["confidence"],
            reverse=True,
        )[:3]

        response = {
            "video_id": vid,
            "total_comments": total,
            "overall_mood": overall_mood,
            "counts": counts,
            "percentages": percentages,
            "avg_comment_length": round(total_chars / total, 1),
            "avg_word_count": round(total_words / total, 1),
            "avg_likes": round(total_likes / total, 1),
            "total_likes": total_likes,
            "top_positive": top_positive,
            "top_negative": top_negative,
            "all_comments": scored,
            "top_keywords": extract_top_keywords(scored, limit=24),
            "timeline": build_timeline(scored),
            "timing_ms": {
                "youtube_ms": round((t_yt - t0) * 1000, 1),
                "inference_ms": round((t_inf - t_yt) * 1000, 1),
                "total_ms": round((t_inf - t0) * 1000, 1),
            },
        }

        self.cache[cache_key] = response
        cache_set(redis_key, response, ttl_seconds=43200)
        return response