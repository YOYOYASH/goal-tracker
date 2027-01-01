from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
import uuid
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, TypeVar

import httpx
from fastapi import Response
from pydantic import TypeAdapter
from redis import Redis
from redis.exceptions import RedisError

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)
T = TypeVar("T")

_NS_TTL_SECONDS = 7 * 24 * 60 * 60  # 7 days


class _MemoryBackend:
    """Thread-safe in-memory cache and rate-limit store for local dev / fallback."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._kv: Dict[str, Tuple[str, Optional[float]]] = {}
        self._counters: Dict[str, Tuple[int, Optional[float]]] = {}

    def _prune_expired(self, now: float) -> None:
        expired_kv = [k for k, (_, exp) in self._kv.items() if exp is not None and exp <= now]
        for k in expired_kv:
            self._kv.pop(k, None)
        expired_cnt = [k for k, (_, exp) in self._counters.items() if exp is not None and exp <= now]
        for k in expired_cnt:
            self._counters.pop(k, None)

    def get(self, key: str) -> Optional[str]:
        now = time.monotonic()
        with self._lock:
            item = self._kv.get(key)
            if not item:
                return None
            val, exp = item
            if exp is not None and exp <= now:
                self._kv.pop(key, None)
                return None
            return val

    def mget(self, keys: Sequence[str]) -> List[Optional[str]]:
        return [self.get(k) for k in keys]

    def setex(self, key: str, ttl_seconds: int, value: str) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._kv) > 4096:
                self._prune_expired(now)
            self._kv[key] = (value, now + max(1, ttl_seconds))

    def delete(self, *keys: str) -> None:
        with self._lock:
            for key in keys:
                self._kv.pop(key, None)
                self._counters.pop(key, None)

    def incr_many_with_ttl(self, keys: Sequence[str], ttl_seconds: int) -> None:
        now = time.monotonic()
        exp = now + max(1, ttl_seconds)
        with self._lock:
            for key in keys:
                cur = self._kv.get(key)
                if cur and (cur[1] is None or cur[1] > now):
                    try:
                        next_val = int(cur[0]) + 1
                    except ValueError:
                        next_val = 1
                else:
                    next_val = 1
                self._kv[key] = (str(next_val), exp)

    def incr_window(self, key: str, window_seconds: int) -> Tuple[int, int]:
        wall_now = time.time()
        window_id = int(wall_now // window_seconds)
        bucket_key = f"{key}:{window_id}"
        reset_at = (window_id + 1) * window_seconds
        mono_now = time.monotonic()
        with self._lock:
            if len(self._counters) > 8192:
                self._prune_expired(mono_now)
            cur = self._counters.get(bucket_key)
            if cur and (cur[1] is None or cur[1] > mono_now):
                count = cur[0] + 1
                exp = cur[1]
            else:
                count = 1
                exp = mono_now + window_seconds + 2
            self._counters[bucket_key] = (count, exp)
            return count, reset_at

    def ping(self) -> str:
        return "PONG"

    def clear(self) -> None:
        with self._lock:
            self._kv.clear()
            self._counters.clear()


class _RedisBackend:
    """Standard Redis / Upstash TLS (`rediss://`) backend via redis-py."""

    def __init__(self, redis_url: str) -> None:
        self._client = Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_connect_timeout=2.0,
            socket_timeout=2.0,
            retry_on_timeout=True,
            health_check_interval=30,
        )

    def get(self, key: str) -> Optional[str]:
        val = self._client.get(key)
        return str(val) if val is not None else None

    def mget(self, keys: Sequence[str]) -> List[Optional[str]]:
        if not keys:
            return []
        vals = self._client.mget(list(keys))
        return [str(v) if v is not None else None for v in vals]

    def setex(self, key: str, ttl_seconds: int, value: str) -> None:
        self._client.setex(key, max(1, ttl_seconds), value)

    def delete(self, *keys: str) -> None:
        if keys:
            self._client.delete(*keys)

    def incr_many_with_ttl(self, keys: Sequence[str], ttl_seconds: int) -> None:
        if not keys:
            return
        pipe = self._client.pipeline(transaction=False)
        for key in keys:
            pipe.incr(key)
            pipe.expire(key, max(1, ttl_seconds))
        pipe.execute()

    def incr_window(self, key: str, window_seconds: int) -> Tuple[int, int]:
        window_id = int(time.time() // window_seconds)
        bucket_key = f"{key}:{window_id}"
        reset_at = (window_id + 1) * window_seconds
        pipe = self._client.pipeline(transaction=False)
        pipe.incr(bucket_key)
        pipe.expire(bucket_key, window_seconds + 2)
        count, _ = pipe.execute()
        return int(count), reset_at

    def ping(self) -> str:
        return "PONG" if self._client.ping() else "ERR"


class _UpstashRestBackend:
    """Upstash Redis REST API backend (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`)."""

    def __init__(self, rest_url: str, rest_token: str) -> None:
        self._client = httpx.Client(
            base_url=rest_url.rstrip("/"),
            headers={"Authorization": f"Bearer {rest_token}"},
            timeout=2.0,
        )

    def _cmd(self, *args: Any) -> Any:
        resp = self._client.post("/", json=list(args))
        resp.raise_for_status()
        body = resp.json()
        if isinstance(body, dict) and body.get("error"):
            raise RuntimeError(str(body["error"]))
        return body.get("result") if isinstance(body, dict) else body

    def _pipeline(self, commands: Sequence[Sequence[Any]]) -> List[Any]:
        resp = self._client.post("/pipeline", json=[list(c) for c in commands])
        resp.raise_for_status()
        items = resp.json()
        results: List[Any] = []
        for item in items:
            if isinstance(item, dict) and item.get("error"):
                raise RuntimeError(str(item["error"]))
            results.append(item.get("result") if isinstance(item, dict) else item)
        return results

    def get(self, key: str) -> Optional[str]:
        res = self._cmd("GET", key)
        return str(res) if res is not None else None

    def mget(self, keys: Sequence[str]) -> List[Optional[str]]:
        if not keys:
            return []
        res = self._cmd("MGET", *keys) or []
        return [str(v) if v is not None else None for v in res]

    def setex(self, key: str, ttl_seconds: int, value: str) -> None:
        self._cmd("SET", key, value, "EX", max(1, ttl_seconds))

    def delete(self, *keys: str) -> None:
        if keys:
            self._cmd("DEL", *keys)

    def incr_many_with_ttl(self, keys: Sequence[str], ttl_seconds: int) -> None:
        if not keys:
            return
        cmds: List[List[Any]] = []
        ttl = max(1, ttl_seconds)
        for key in keys:
            cmds.append(["INCR", key])
            cmds.append(["EXPIRE", key, ttl])
        self._pipeline(cmds)

    def incr_window(self, key: str, window_seconds: int) -> Tuple[int, int]:
        window_id = int(time.time() // window_seconds)
        bucket_key = f"{key}:{window_id}"
        reset_at = (window_id + 1) * window_seconds
        count, _ = self._pipeline(
            [["INCR", bucket_key], ["EXPIRE", bucket_key, window_seconds + 2]]
        )
        return int(count), reset_at

    def ping(self) -> str:
        res = self._cmd("PING")
        return str(res or "PONG")


class CacheService:
    """Resilient cache & rate-limit wrapper using Upstash Redis with in-memory fallback."""

    def __init__(self, settings: Settings) -> None:
        self._memory = _MemoryBackend()
        self._primary: Optional[_RedisBackend | _UpstashRestBackend] = None
        self.backend_name = "memory"

        redis_url = settings.resolved_redis_url
        if redis_url:
            self._primary = _RedisBackend(redis_url)
            self.backend_name = "upstash-redis" if "upstash" in redis_url.lower() else "redis"
        elif settings.upstash_redis_rest_url and settings.upstash_redis_rest_token:
            self._primary = _UpstashRestBackend(
                settings.upstash_redis_rest_url, settings.upstash_redis_rest_token
            )
            self.backend_name = "upstash-rest"

    def _call(self, op_name: str, fn: Callable[[Any], T], fallback_fn: Callable[[], T]) -> T:
        if self._primary is None:
            return fallback_fn()
        try:
            return fn(self._primary)
        except (RedisError, httpx.HTTPError, OSError, RuntimeError, ValueError) as exc:
            logger.warning("Redis operation '%s' failed; using memory fallback: %s", op_name, exc)
            return fallback_fn()

    def get(self, key: str) -> Optional[str]:
        return self._call("get", lambda b: b.get(key), lambda: self._memory.get(key))

    def mget(self, keys: Sequence[str]) -> List[Optional[str]]:
        return self._call("mget", lambda b: b.mget(keys), lambda: self._memory.mget(keys))

    def setex(self, key: str, ttl_seconds: int, value: str) -> None:
        self._call(
            "setex",
            lambda b: b.setex(key, ttl_seconds, value),
            lambda: self._memory.setex(key, ttl_seconds, value),
        )

    def delete(self, *keys: str) -> None:
        self._call(
            "delete",
            lambda b: b.delete(*keys),
            lambda: self._memory.delete(*keys),
        )

    def incr_many_with_ttl(self, keys: Sequence[str], ttl_seconds: int) -> None:
        self._call(
            "incr_many",
            lambda b: b.incr_many_with_ttl(keys, ttl_seconds),
            lambda: self._memory.incr_many_with_ttl(keys, ttl_seconds),
        )

    def incr_window(self, key: str, window_seconds: int) -> Tuple[int, int]:
        return self._call(
            "incr_window",
            lambda b: b.incr_window(key, window_seconds),
            lambda: self._memory.incr_window(key, window_seconds),
        )

    def health_status(self) -> Dict[str, str]:
        if self._primary is None:
            return {"backend": "memory", "status": "memory-fallback"}
        try:
            pong = self._primary.ping()
            return {"backend": self.backend_name, "status": "ok" if pong else "degraded"}
        except Exception:
            return {"backend": self.backend_name, "status": "degraded"}

    def clear_memory(self) -> None:
        self._memory.clear()


_STORE_LOCK = threading.Lock()
_STORE_INSTANCE: Optional[CacheService] = None
_STORE_CONFIG_SIG: Optional[Tuple[Optional[str], Optional[str], Optional[str]]] = None


def get_cache_store() -> CacheService:
    global _STORE_INSTANCE, _STORE_CONFIG_SIG
    settings = get_settings()
    sig = (
        settings.resolved_redis_url,
        settings.upstash_redis_rest_url,
        settings.upstash_redis_rest_token,
    )
    with _STORE_LOCK:
        if _STORE_INSTANCE is None or _STORE_CONFIG_SIG != sig:
            _STORE_INSTANCE = CacheService(settings)
            _STORE_CONFIG_SIG = sig
        return _STORE_INSTANCE


def reset_cache_store() -> None:
    global _STORE_INSTANCE, _STORE_CONFIG_SIG
    with _STORE_LOCK:
        if _STORE_INSTANCE is not None:
            _STORE_INSTANCE.clear_memory()
        _STORE_INSTANCE = None
        _STORE_CONFIG_SIG = None


def _mark_cache_header(response: Optional[Response], state: str) -> None:
    if response is not None:
        response.headers["X-Cache"] = state


def _ns_key(user_id: uuid.UUID | str, domain: str) -> str:
    return f"spark:ns:{domain}:{user_id}"


def bump_user_namespace(user_id: uuid.UUID | str, *domains: str) -> None:
    """Invalidate domain-scoped cache entries for a user in O(1) Redis commands."""
    settings = get_settings()
    if not settings.cache_enabled or not domains:
        return
    keys = [_ns_key(user_id, d) for d in dict.fromkeys(domains)]
    get_cache_store().incr_many_with_ttl(keys, _NS_TTL_SECONDS)


def _serialize_payload(data: Any, schema: Any = None) -> Any:
    if schema is not None:
        return TypeAdapter(schema).dump_python(data, mode="json")
    return TypeAdapter(type(data)).dump_python(data, mode="json")


def cached_user_fetch(
    user_id: uuid.UUID | str,
    domains: Sequence[str],
    subkey: str,
    ttl_seconds: int,
    loader: Callable[[], Any],
    schema: Any = None,
    response: Optional[Response] = None,
) -> Any:
    """Read-through user cache with versioned namespaces; falls through on cache miss."""
    settings = get_settings()
    if not settings.cache_enabled:
        _mark_cache_header(response, "BYPASS")
        return loader()

    store = get_cache_store()
    ns_keys = [_ns_key(user_id, d) for d in domains]
    versions = store.mget(ns_keys) if ns_keys else []
    ver_tag = ".".join(v if v is not None else "0" for v in versions) or "0"
    hashed_subkey = hashlib.sha256(subkey.encode("utf-8")).hexdigest()[:24]
    cache_key = f"spark:c:{user_id}:v{ver_tag}:{hashed_subkey}"

    raw = store.get(cache_key)
    if raw is not None:
        try:
            _mark_cache_header(response, "HIT")
            return json.loads(raw)
        except json.JSONDecodeError:
            pass

    data = loader()
    serialized = _serialize_payload(data, schema=schema)
    try:
        store.setex(cache_key, ttl_seconds, json.dumps(serialized))
    except TypeError:
        return data
    _mark_cache_header(response, "MISS")
    return serialized


def _user_profile_key(user_id: uuid.UUID | str) -> str:
    return f"spark:user:{user_id}"


def get_cached_user_profile(user_id: uuid.UUID | str) -> Optional[Dict[str, Any]]:
    settings = get_settings()
    if not settings.cache_enabled:
        return None
    raw = get_cache_store().get(_user_profile_key(user_id))
    if not raw:
        return None
    try:
        data = json.loads(raw)
        if isinstance(data, dict) and data.get("created_at"):
            data["created_at"] = datetime.fromisoformat(str(data["created_at"]))
        return data
    except (json.JSONDecodeError, ValueError):
        return None


def set_cached_user_profile(user: Any) -> None:
    settings = get_settings()
    if not settings.cache_enabled:
        return
    payload = {
        "id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "timezone": user.timezone,
        "is_demo": bool(user.is_demo),
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }
    get_cache_store().setex(
        _user_profile_key(user.id),
        settings.cache_user_ttl_seconds,
        json.dumps(payload),
    )


def invalidate_user_profile(user_id: uuid.UUID | str) -> None:
    get_cache_store().delete(_user_profile_key(user_id))


def _share_key(share_token: str) -> str:
    return f"spark:share:{share_token}"


def get_cached_share(share_token: str) -> Optional[Dict[str, Any]]:
    settings = get_settings()
    if not settings.cache_enabled:
        return None
    raw = get_cache_store().get(_share_key(share_token))
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return None


def set_cached_share(share_token: str, data: Any, schema: Any = None) -> Dict[str, Any]:
    settings = get_settings()
    serialized = _serialize_payload(data, schema=schema)
    if settings.cache_enabled:
        get_cache_store().setex(
            _share_key(share_token),
            settings.cache_share_ttl_seconds,
            json.dumps(serialized),
        )
    return serialized


def invalidate_share(share_token: Optional[str]) -> None:
    if share_token:
        get_cache_store().delete(_share_key(share_token))
