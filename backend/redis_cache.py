import json
import os
import requests


def cache_get(key: str):
    url = (os.getenv("UPSTASH_REDIS_REST_URL") or "").rstrip("/")
    token = (os.getenv("UPSTASH_REDIS_REST_TOKEN") or "").strip()
    if not url or not token:
        return None
    try:
        resp = requests.post(
            url,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json=["GET", key],
            timeout=2,
        )
        if resp.status_code != 200:
            return None
        raw = resp.json().get("result")
        return json.loads(raw) if isinstance(raw, str) else None
    except Exception:
        return None


def cache_set(key: str, value, ttl_seconds: int = 43200) -> bool:
    url = (os.getenv("UPSTASH_REDIS_REST_URL") or "").rstrip("/")
    token = (os.getenv("UPSTASH_REDIS_REST_TOKEN") or "").strip()
    if not url or not token:
        return False
    try:
        resp = requests.post(
            url,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json=["SET", key, json.dumps(value), "EX", int(ttl_seconds)],
            timeout=2,
        )
        return resp.status_code == 200
    except Exception:
        return False