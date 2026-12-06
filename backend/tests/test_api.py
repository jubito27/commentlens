import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import redis_cache
import video_core
import video_server

client = TestClient(video_server.app)


def test_extract_video_id_variants():
    cases = {
        "Dc654YcgN4E": "Dc654YcgN4E",
        "https://www.youtube.com/watch?v=Dc654YcgN4E": "Dc654YcgN4E",
        "https://youtu.be/Dc654YcgN4E?si=abc123": "Dc654YcgN4E",
        "https://youtube.com/shorts/Dc654YcgN4E?feature=share": "Dc654YcgN4E",
        "https://www.youtube.com/live/Dc654YcgN4E": "Dc654YcgN4E",
        "not-a-valid-video": "",
        "": "",
    }
    for raw, expected in cases.items():
        result = video_core.extract_video_id(raw) or ""
        assert result == expected, f"Failed for input: {raw}"


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body.get("status") == "ok"


def test_summarize_comments_rejects_empty_list():
    res = video_core.summarize_comments([])
    assert res.get("success") is False
    assert "error" in res


def test_redis_cache_fails_safely_without_env(monkeypatch):
    monkeypatch.delenv("UPSTASH_REDIS_REST_URL", raising=False)
    monkeypatch.delenv("UPSTASH_REDIS_REST_TOKEN", raising=False)
    assert redis_cache.cache_get("cl:test:missing") is None
    assert redis_cache.cache_set("cl:test:missing", {"ok": True}, ttl_seconds=60) is False