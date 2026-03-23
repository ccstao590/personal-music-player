import asyncio
import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional
from urllib.parse import quote_plus

import httpx

from models import SongMetadata

logger = logging.getLogger(__name__)

db_service = None


def _new_resolution_stats() -> Dict[str, Any]:
    return {
        "success": 0,
        "fail": 0,
        "latency_total_ms": 0.0,
        "samples": 0,
        "last_error": "",
    }


def set_db_service(db: Any) -> None:
    global db_service
    db_service = db


def _split_env_list(value: str) -> List[str]:
    return [item.strip().rstrip("/") for item in value.split(",") if item.strip()]


def _normalize_text(value: Any) -> str:
    if isinstance(value, list):
        value = " ".join(str(item) for item in value)
    normalized = re.sub(r"\([^)]*\)|（[^）]*）|\[[^\]]*\]", "", value or "")
    normalized = re.sub(r"[-_/]", " ", normalized)
    normalized = re.sub(r"\s+", " ", normalized)
    return normalized.strip().lower()


def _strip_song_suffixes(name: str) -> str:
    cleaned = re.sub(
        r"\s*(?:-?\s*(live|伴奏|dj版|dj|remix|cover|demo|instrumental|acoustic|版|新版|完整版|纯享版))$",
        "",
        name or "",
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s*\((?:live|demo|remix|cover|伴奏|新版|纯享版).*\)$", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*（(?:live|demo|remix|cover|伴奏|新版|纯享版).*）$", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def _primary_artist(artist: str) -> str:
    if not artist:
        return ""
    parts = re.split(r"/|&|,| feat\. | feat |、", artist, flags=re.IGNORECASE)
    return parts[0].strip()


class MusicService:
    def __init__(self) -> None:
        default_netease_mirrors = [
            "https://netease-cloud-music-api-psi-three.vercel.app",
        ]
        self.netease_apis = _split_env_list(
            os.getenv("NETEASE_API_MIRRORS", ",".join(default_netease_mirrors))
        ) or default_netease_mirrors
        self.gdmusic_api = os.getenv("GDMUSIC_API_BASE_URL", "https://music-api.gdstudio.xyz/api.php").strip()
        self.gdmusic_sources = _split_env_list(os.getenv("GDMUSIC_SOURCES", "joox,tidal,netease"))

        self.client_fast: Optional[httpx.AsyncClient] = None
        self.client_slow: Optional[httpx.AsyncClient] = None
        self.url_cache: Dict[str, Dict[str, Any]] = {}
        self.source_stats: Dict[str, Dict[str, Any]] = {
            "kuwo": _new_resolution_stats(),
            "gdmusic": _new_resolution_stats(),
            "migu": _new_resolution_stats(),
            "kugou": _new_resolution_stats(),
            "bilibili": _new_resolution_stats(),
        }
        self.mirror_stats: Dict[str, Dict[str, Any]] = {
            mirror: _new_resolution_stats() for mirror in self.netease_apis
        }

    def startup(self) -> None:
        self._ensure_clients()

    async def shutdown(self) -> None:
        if self.client_fast is not None:
            await self.client_fast.aclose()
            self.client_fast = None
        if self.client_slow is not None:
            await self.client_slow.aclose()
            self.client_slow = None

    def _ensure_clients(self) -> None:
        if self.client_fast is None:
            self.client_fast = httpx.AsyncClient(timeout=5.0, follow_redirects=True)
        if self.client_slow is None:
            self.client_slow = httpx.AsyncClient(timeout=8.0, follow_redirects=True)

    def _get_fast_client(self) -> httpx.AsyncClient:
        self._ensure_clients()
        assert self.client_fast is not None
        return self.client_fast

    def _get_slow_client(self) -> httpx.AsyncClient:
        self._ensure_clients()
        assert self.client_slow is not None
        return self.client_slow

    def _record_source_result(
        self,
        source: str,
        success: bool,
        latency_ms: Optional[float] = None,
        error: str = "",
    ) -> None:
        if source not in self.source_stats:
            self.source_stats[source] = _new_resolution_stats()
        bucket = self.source_stats[source]
        bucket["success" if success else "fail"] += 1
        if latency_ms is not None:
            bucket["latency_total_ms"] += latency_ms
            bucket["samples"] += 1
        if error:
            bucket["last_error"] = error

    def _record_mirror_result(
        self,
        mirror: str,
        success: bool,
        latency_ms: Optional[float] = None,
        error: str = "",
    ) -> None:
        if mirror not in self.mirror_stats:
            self.mirror_stats[mirror] = _new_resolution_stats()
        bucket = self.mirror_stats[mirror]
        bucket["success" if success else "fail"] += 1
        if latency_ms is not None:
            bucket["latency_total_ms"] += latency_ms
            bucket["samples"] += 1
        if error:
            bucket["last_error"] = error

    def _stats_score(self, stats: Dict[str, Any]) -> float:
        total = stats["success"] + stats["fail"]
        success_rate = 0.5 if total == 0 else stats["success"] / total
        if stats["samples"] > 0:
            avg_latency_ms = stats["latency_total_ms"] / stats["samples"]
        else:
            avg_latency_ms = 1800.0
        latency_score = max(0.0, 1.0 - min(avg_latency_ms, 4000.0) / 4000.0)
        return success_rate * 0.8 + latency_score * 0.2

    def _ordered_netease_mirrors(self) -> List[str]:
        return sorted(
            self.netease_apis,
            key=lambda mirror: self._stats_score(self.mirror_stats.get(mirror, _new_resolution_stats())),
            reverse=True,
        )

    def _get_source_priority(self) -> List[str]:
        return sorted(
            self.source_stats.keys(),
            key=lambda name: self._stats_score(self.source_stats.get(name, _new_resolution_stats())),
            reverse=True,
        )

    async def _request_netease_json(self, path: str, timeout: float = 3.0) -> Optional[Dict[str, Any]]:
        last_error: Optional[Exception] = None
        for mirror in self._ordered_netease_mirrors():
            started_at = time.perf_counter()
            try:
                response = await self._get_fast_client().get(f"{mirror}{path}", timeout=timeout)
                response.raise_for_status()
                latency_ms = (time.perf_counter() - started_at) * 1000
                self._record_mirror_result(mirror, True, latency_ms=latency_ms)
                return response.json()
            except Exception as exc:
                last_error = exc
                latency_ms = (time.perf_counter() - started_at) * 1000
                self._record_mirror_result(mirror, False, latency_ms=latency_ms, error=str(exc))
                logger.warning("Netease mirror failed: %s (%s)", mirror, exc)

        if last_error:
            logger.error("All Netease mirrors failed for %s: %s", path, last_error)
        return None

    async def _get_url_from_memory_cache(self, song_id: str) -> Optional[str]:
        cache = self.url_cache.get(song_id)
        if cache and cache["expire"] > asyncio.get_event_loop().time():
            logger.info("Memory cache hit: %s", song_id)
            return cache["url"]
        return None

    async def _save_url_to_memory_cache(self, song_id: str, url: str, ttl: int = 1200) -> None:
        if not url:
            return
        self.url_cache[song_id] = {
            "url": url,
            "expire": asyncio.get_event_loop().time() + ttl,
        }

    async def _delete_cached_url(self, song_id: str) -> None:
        self.url_cache.pop(song_id, None)
        if db_service:
            await db_service.delete_cached_url(song_id)

    async def _get_cached_url(self, song_id: str, validate_playable: bool = False) -> Optional[str]:
        cached = await self._get_url_from_memory_cache(song_id)
        if cached:
            if not validate_playable or await self._is_playable_url(cached):
                return cached
            logger.info("Discarding stale memory-cached URL: %s", song_id)
            await self._delete_cached_url(song_id)

        if db_service:
            db_url = await db_service.get_cached_url(song_id)
            if db_url:
                if validate_playable and not await self._is_playable_url(db_url):
                    logger.info("Discarding stale DB-cached URL: %s", song_id)
                    await self._delete_cached_url(song_id)
                    return None
                await self._save_url_to_memory_cache(song_id, db_url)
                return db_url

        return None

    async def invalidate_source_cache(self, song_id: str, source: str) -> None:
        cache_key = f"kuwo:{song_id}" if (source or "").lower() == "kuwo" else song_id
        await self._delete_cached_url(cache_key)

    def _finish_source_attempt(
        self,
        source: str,
        started_at: float,
        success: bool,
        error: str = "",
    ) -> None:
        latency_ms = (time.perf_counter() - started_at) * 1000
        self._record_source_result(source, success, latency_ms=latency_ms, error=error)

    async def _save_cached_url(self, song_id: str, url: str, source: str = "") -> None:
        await self._save_url_to_memory_cache(song_id, url)
        if db_service:
            await db_service.save_cached_url(song_id, url, source=source)

    def _build_keyword_candidates(self, name: str, artist: str, album: str = "") -> List[str]:
        candidates: List[str] = []
        stripped_name = _strip_song_suffixes(name)
        artist_main = _primary_artist(artist)

        for candidate in [
            f"{name} {artist}".strip(),
            f"{stripped_name} {artist}".strip(),
            f"{stripped_name} {artist_main}".strip(),
            f"{name} {artist_main}".strip(),
            stripped_name,
            name,
            f"{stripped_name} {album}".strip(),
        ]:
            normalized = " ".join(candidate.split())
            if normalized and normalized not in candidates:
                candidates.append(normalized)

        return candidates

    def _match_score(
        self,
        candidate_name: Any,
        candidate_artist: Any,
        expected_name: Any,
        expected_artist: Any,
    ) -> int:
        score = 0
        normalized_name = _normalize_text(candidate_name)
        normalized_artist = _normalize_text(candidate_artist)
        expected_name_norm = _normalize_text(expected_name)
        expected_artist_norm = _normalize_text(expected_artist)

        if expected_name_norm == normalized_name:
            score += 120
        elif expected_name_norm and expected_name_norm in normalized_name:
            score += 80

        if expected_artist_norm == normalized_artist:
            score += 100
        elif expected_artist_norm and expected_artist_norm in normalized_artist:
            score += 60

        if _primary_artist(expected_artist_norm) == _primary_artist(normalized_artist):
            score += 30

        return score

    def _build_resolution_result(
        self,
        url: Optional[str],
        *,
        cache_hit: bool = False,
        resolved_by: Optional[str] = None,
        fallback_used: bool = False,
    ) -> Dict[str, Any]:
        return {
            "url": url,
            "cache_hit": cache_hit,
            "resolved_by": resolved_by,
            "fallback_used": fallback_used,
        }

    async def _is_playable_url(self, url: str) -> bool:
        if not url:
            return False

        try:
            response = await self._get_fast_client().get(
                url,
                timeout=4.0,
                headers={
                    "Range": "bytes=0-0",
                    "User-Agent": "Mozilla/5.0",
                    "Referer": "https://music.163.com/",
                },
            )
            if response.status_code not in (200, 206):
                return False
            content_type = response.headers.get("content-type", "").lower()
            return "audio" in content_type or "octet-stream" in content_type or "mpegurl" in content_type
        except Exception:
            return False

    def _rerank_search_results(self, songs: List[SongMetadata], keywords: str) -> List[SongMetadata]:
        query = _normalize_text(keywords)
        tokens = [token for token in query.split(" ") if token]

        def relevance(song: SongMetadata) -> int:
            score = self._match_score(song.name, song.artist, keywords, keywords)
            name = _normalize_text(song.name)
            artist = _normalize_text(song.artist)

            for token in tokens:
                if token == name:
                    score += 100
                elif token in name:
                    score += 40

                if token == artist:
                    score += 80
                elif token in artist:
                    score += 25

            if any(separator in song.artist.lower() for separator in ["/", "&", "feat.", " feat "]):
                score -= 10

            return score

        return sorted(songs, key=relevance, reverse=True)

    async def search_netease(self, keywords: str, limit: int = 30, offset: int = 0) -> List[SongMetadata]:
        encoded_keywords = quote_plus(keywords)
        data = await self._request_netease_json(
            f"/cloudsearch?keywords={encoded_keywords}&limit={limit}&offset={offset}&type=1"
        )
        if not data or data.get("code") != 200:
            data = await self._request_netease_json(
                f"/search?keywords={encoded_keywords}&limit={limit}&offset={offset}&type=1"
            )

        if not data:
            return []

        songs: List[SongMetadata] = []
        items: List[Dict[str, Any]] = []
        if "result" in data and "songs" in data["result"]:
            items = data["result"]["songs"]
        elif "songs" in data:
            items = data["songs"]
        elif "data" in data and isinstance(data["data"], list):
            items = data["data"]

        for item in items:
            album_info = item.get("album") or item.get("al") or {}
            pic_url = album_info.get("picUrl") or ""
            if pic_url and ("netease" in pic_url or "music.126" in pic_url):
                pic_url = f"{pic_url}?param=300y300"

            songs.append(
                SongMetadata(
                    id=str(item["id"]),
                    name=item["name"],
                    artist="/".join([artist["name"] for artist in item.get("artists", item.get("ar", []))]),
                    album=album_info.get("name"),
                    picUrl=pic_url,
                    source="netease",
                    duration=item.get("duration") or item.get("dt"),
                )
            )

        return self._rerank_search_results(songs, keywords)

    async def _fetch_netease_url_candidate(
        self,
        song_id: str,
        path: str,
        source_name: str,
    ) -> Optional[Dict[str, str]]:
        data = await self._request_netease_json(path, timeout=2.5)
        if not data or data.get("code") != 200 or not data.get("data"):
            return None

        item = data["data"][0]
        url = item.get("url")
        if url and not item.get("freeTrialInfo"):
            return {"url": url, "resolved_by": source_name}
        return None

    async def get_netease_url_details(self, song_id: str, force_refresh: bool = False) -> Dict[str, Any]:
        cached = None if force_refresh else await self._get_cached_url(song_id)
        if cached:
            return self._build_resolution_result(cached, cache_hit=True, resolved_by="cache")

        tasks = [
            asyncio.create_task(
                self._fetch_netease_url_candidate(song_id, f"/song/url/v1?id={song_id}&level=higher", "netease_v1")
            ),
            asyncio.create_task(
                self._fetch_netease_url_candidate(song_id, f"/song/url?id={song_id}&br=128000", "netease")
            ),
        ]

        try:
            for task in asyncio.as_completed(tasks):
                try:
                    result = await task
                except Exception as exc:
                    logger.warning("Netease URL candidate failed for %s: %s", song_id, exc)
                    continue
                if result and result.get("url"):
                    for pending in tasks:
                        if not pending.done():
                            pending.cancel()
                    await self._save_cached_url(song_id, result["url"], source=result["resolved_by"])
                    return self._build_resolution_result(
                        result["url"],
                        cache_hit=False,
                        resolved_by=result["resolved_by"],
                    )
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

        return self._build_resolution_result(None, cache_hit=False, resolved_by="netease_unavailable")

    async def get_netease_url(self, song_id: str, force_refresh: bool = False) -> Optional[str]:
        return (await self.get_netease_url_details(song_id, force_refresh=force_refresh)).get("url")

    async def get_kuwo_url_details(self, song_id: str, force_refresh: bool = False) -> Dict[str, Any]:
        cached = None if force_refresh else await self._get_cached_url(f"kuwo:{song_id}")
        if cached:
            return self._build_resolution_result(cached, cache_hit=True, resolved_by="cache")

        url_api = (
            "https://antiserver.kuwo.cn/anti.s"
            f"?format=mp3&rid=MUSIC_{song_id}&type=convert_url&response=res"
        )
        try:
            response = await self._get_fast_client().get(url_api, timeout=3.0)
            candidate = response.text.strip()
            if candidate.startswith("http") and await self._is_playable_url(candidate):
                await self._save_cached_url(f"kuwo:{song_id}", candidate, source="kuwo_direct")
                return self._build_resolution_result(candidate, cache_hit=False, resolved_by="kuwo_direct")
        except Exception as exc:
            logger.warning("Kuwo direct URL error: %s", exc)
        return self._build_resolution_result(None, cache_hit=False, resolved_by="kuwo_direct")

    async def get_kuwo_url(self, song_id: str, force_refresh: bool = False) -> Optional[str]:
        return (await self.get_kuwo_url_details(song_id, force_refresh=force_refresh)).get("url")

    async def resolve_source_url_details(
        self,
        song_id: str,
        source: str,
        name: str,
        artist: str,
        album: str = "",
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        normalized_source = (source or "").lower()

        if normalized_source == "netease":
            return await self.get_netease_url_details(song_id, force_refresh=force_refresh)

        if normalized_source == "kuwo":
            direct_result = await self.get_kuwo_url_details(song_id, force_refresh=force_refresh)
            if direct_result.get("url"):
                return direct_result

        if name and artist:
            keywords = self._build_keyword_candidates(name, artist, album)
            if normalized_source == "kuwo":
                for keyword in keywords:
                    fallback_url = await self.search_kuwo(keyword, name, artist)
                    if fallback_url:
                        return self._build_resolution_result(
                            fallback_url,
                            cache_hit=False,
                            resolved_by="kuwo_search",
                        )

        return self._build_resolution_result(None, cache_hit=False, resolved_by=normalized_source or None)

    async def resolve_source_url(
        self,
        song_id: str,
        source: str,
        name: str,
        artist: str,
        album: str = "",
        force_refresh: bool = False,
    ) -> Optional[str]:
        return (
            await self.resolve_source_url_details(
                song_id=song_id,
                source=source,
                name=name,
                artist=artist,
                album=album,
                force_refresh=force_refresh,
            )
        ).get("url")

    async def search_gdmusic(self, name: str, artist: str, album: str = "") -> Optional[str]:
        started_at = time.perf_counter()
        last_error = ""
        for keyword in self._build_keyword_candidates(name, artist, album):
            for source in self.gdmusic_sources:
                try:
                    search_url = (
                        f"{self.gdmusic_api}?types=search&source={source}"
                        f"&name={quote_plus(keyword)}&count=5&pages=1"
                    )
                    response = await self._get_fast_client().get(search_url)
                    if response.status_code != 200:
                        continue

                    results = response.json()
                    if not results or not isinstance(results, list):
                        continue

                    ranked_results = sorted(
                        results,
                        key=lambda item: self._match_score(
                            item.get("name", ""),
                            item.get("artist", ""),
                            name,
                            artist,
                        ),
                        reverse=True,
                    )

                    for item in ranked_results[:3]:
                        track_id = item.get("id")
                        track_source = item.get("source", source)
                        if not track_id:
                            continue
                        url_call = (
                            f"{self.gdmusic_api}?types=url&source={track_source}"
                            f"&id={track_id}&br=999"
                        )
                        url_response = await self._get_fast_client().get(url_call)
                        candidate = (url_response.json().get("url") or "").replace("\\", "")
                        if candidate and await self._is_playable_url(candidate):
                            self._finish_source_attempt("gdmusic", started_at, True)
                            return candidate
                except Exception as exc:
                    last_error = str(exc)
                    logger.warning("GDMusic search error: %s", exc)

        self._finish_source_attempt("gdmusic", started_at, False, error=last_error)
        return None

    async def search_migu(self, name: str, artist: str, album: str = "") -> Optional[str]:
        started_at = time.perf_counter()
        last_error = ""
        for keyword in self._build_keyword_candidates(name, artist, album):
            try:
                url = (
                    "https://m.music.migu.cn/migu/remoting/scr_search_tag"
                    f"?rows=5&type=2&keyword={quote_plus(keyword)}"
                )
                response = await self._get_slow_client().get(
                    url,
                    headers={"Referer": "https://m.music.migu.cn/"},
                )
                if response.status_code >= 400:
                    raise RuntimeError(f"Migu returned HTTP {response.status_code}")
                data = response.json()
                musics = data.get("musics") or []
                ranked_results = sorted(
                    musics,
                    key=lambda item: self._match_score(
                        item.get("songName", item.get("name", "")),
                        item.get("singerName", item.get("artist", "")),
                        name,
                        artist,
                    ),
                    reverse=True,
                )
                for music in ranked_results[:3]:
                    candidate = music.get("mp3") or music.get("listenUrl")
                    if candidate and await self._is_playable_url(candidate):
                        self._finish_source_attempt("migu", started_at, True)
                        return candidate
            except Exception as exc:
                last_error = str(exc)
                logger.warning("Migu search error: %s", exc)

        self._finish_source_attempt("migu", started_at, False, error=last_error)
        return None

    async def search_kugou(self, name: str, artist: str, album: str = "") -> Optional[str]:
        started_at = time.perf_counter()
        last_error = ""
        for keyword in self._build_keyword_candidates(name, artist, album):
            try:
                search_url = (
                    "http://mobilecdn.kugou.com/api/v3/search/song"
                    f"?keyword={quote_plus(keyword)}&page=1&pagesize=5"
                )
                response = await self._get_fast_client().get(search_url)
                if response.status_code >= 400:
                    raise RuntimeError(f"Kugou returned HTTP {response.status_code}")
                data = response.json()
                items = ((data.get("data") or {}).get("info")) or []
                ranked_items = sorted(
                    items,
                    key=lambda item: self._match_score(
                        item.get("songname", ""),
                        item.get("singername", ""),
                        name,
                        artist,
                    ),
                    reverse=True,
                )
                for item in ranked_items[:3]:
                    hash_value = item.get("hash")
                    if not hash_value:
                        continue
                    detail_url = f"http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash={hash_value}"
                    detail_response = await self._get_fast_client().get(detail_url)
                    candidate = detail_response.json().get("url")
                    if candidate and await self._is_playable_url(candidate):
                        self._finish_source_attempt("kugou", started_at, True)
                        return candidate
            except Exception as exc:
                last_error = str(exc)
                logger.warning("Kugou search error: %s", exc)

        self._finish_source_attempt("kugou", started_at, False, error=last_error)
        return None

    async def search_bilibili(self, name: str, artist: str, album: str = "") -> Optional[str]:
        started_at = time.perf_counter()
        last_error = ""
        queries = self._build_keyword_candidates(name, artist, album)
        for keyword in queries:
            try:
                url = (
                    "https://api.bilibili.com/x/web-interface/search/type"
                    f"?search_type=audio&keyword={quote_plus(keyword)}"
                )
                response = await self._get_slow_client().get(url, headers={"User-Agent": "Mozilla/5.0"})
                if response.status_code >= 400:
                    raise RuntimeError(f"Bilibili returned HTTP {response.status_code}")
                data = response.json()
                results = ((data.get("data") or {}).get("result")) or []
                if not results:
                    continue
                sid = results[0].get("id")
                candidate = f"https://api.vience.cn/api/music/bilibili?id={sid}"
                if sid and await self._is_playable_url(candidate):
                    self._finish_source_attempt("bilibili", started_at, True)
                    return candidate
            except Exception as exc:
                last_error = str(exc)
                logger.warning("Bilibili search error: %s", exc)

        self._finish_source_attempt("bilibili", started_at, False, error=last_error)
        return None

    async def search_kuwo(self, keywords: str, expected_name: str = "", expected_artist: str = "") -> Optional[str]:
        started_at = time.perf_counter()
        last_error = ""
        try:
            search_url = (
                "https://search.kuwo.cn/r.s"
                f"?client=kt&all={quote_plus(keywords)}&pn=0&rn=5&content=1&ft=music&vipver=1"
            )
            response = await self._get_fast_client().get(search_url, timeout=3.0)
            rid_matches = re.findall(r"MUSIC_(\d+)", response.text)
            if not rid_matches:
                self._finish_source_attempt("kuwo", started_at, False)
                return None

            for rid in rid_matches[:3]:
                candidate = await self.get_kuwo_url(rid)
                if candidate:
                    self._finish_source_attempt("kuwo", started_at, True)
                    return candidate
        except Exception as exc:
            last_error = str(exc)
            logger.warning("Kuwo URL search error: %s", exc)

        self._finish_source_attempt("kuwo", started_at, False, error=last_error)
        return None

    async def unblock_netease_details(
        self,
        name: str,
        artist: str,
        song_id: str = "0",
        album: str = "",
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        if song_id != "0" and not force_refresh:
            cached = await self._get_cached_url(song_id)
            if cached:
                return self._build_resolution_result(
                    cached,
                    cache_hit=True,
                    resolved_by="cache",
                    fallback_used=True,
                )

        logger.info("Resolving fallback playback for: %s - %s", name, artist)

        try:
            gdmusic_url = await asyncio.wait_for(self.search_gdmusic(name, artist, album), timeout=2.5)
            if gdmusic_url:
                if song_id != "0":
                    await self._save_cached_url(song_id, gdmusic_url, source="gdmusic")
                return self._build_resolution_result(
                    gdmusic_url,
                    cache_hit=False,
                    resolved_by="gdmusic",
                    fallback_used=True,
                )
        except Exception as exc:
            logger.warning("GDMusic fast path error: %s", exc)

        source_fn_map = {
            "kuwo": lambda: self.search_kuwo(f"{name} {artist}".strip(), name, artist),
            "migu": lambda: self.search_migu(name, artist, album),
            "kugou": lambda: self.search_kugou(name, artist, album),
            "bilibili": lambda: self.search_bilibili(name, artist, album),
        }

        ordered_sources = [source for source in self._get_source_priority() if source in source_fn_map]
        tasks = [asyncio.create_task(source_fn_map[source](), name=source) for source in ordered_sources]
        pending = set(tasks)

        try:
            while pending:
                done, pending = await asyncio.wait(list(pending), return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    try:
                        url = task.result()
                        if url:
                            source_name = task.get_name() or "fallback"
                            for pending_task in pending:
                                pending_task.cancel()
                            if song_id != "0":
                                await self._save_cached_url(song_id, url, source=source_name)
                            return self._build_resolution_result(
                                url,
                                cache_hit=False,
                                resolved_by=source_name,
                                fallback_used=True,
                            )
                    except Exception as exc:
                        logger.warning("Fallback source task failed: %s", exc)
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

        return self._build_resolution_result(None, cache_hit=False, resolved_by=None, fallback_used=True)

    async def unblock_netease(
        self,
        name: str,
        artist: str,
        song_id: str = "0",
        album: str = "",
        force_refresh: bool = False,
    ) -> Optional[str]:
        return (
            await self.unblock_netease_details(
                name,
                artist,
                song_id=song_id,
                album=album,
                force_refresh=force_refresh,
            )
        ).get("url")

    async def get_lyric(self, song_id: str) -> Optional[str]:
        data = await self._request_netease_json(f"/lyric?id={song_id}", timeout=3.0)
        if data and data.get("code") == 200:
            return data.get("lrc", {}).get("lyric")
        return None

    async def search_kuwo_metadata(self, query: str, offset: int = 0) -> List[SongMetadata]:
        try:
            limit = 30
            page_index = offset // limit
            url = (
                "http://search.kuwo.cn/r.s"
                f"?client=kt&all={quote_plus(query)}&pn={page_index}&rn={limit}&vipver=1&ft=music&encoding=utf8"
                "&rformat=json&mobi=1"
            )
            response = await self._get_fast_client().get(url, timeout=3.0)
            data = json.loads(response.text.replace("'", '"'))
            songs: List[SongMetadata] = []

            def clean_html(raw_html: str) -> str:
                clean_text = re.sub(re.compile("<.*?>"), "", raw_html)
                return clean_text.replace("&nbsp;", " ").replace("&amp;", "&")

            for item in data.get("abslist", []):
                songs.append(
                    SongMetadata(
                        id=item.get("MUSICRID", "").replace("MUSIC_", ""),
                        name=clean_html(item.get("SONGNAME", "")),
                        artist=clean_html(item.get("ARTIST", "")),
                        album=clean_html(item.get("ALBUM", "")),
                        source="kuwo",
                        duration=int(item.get("duration", 0)) * 1000 if item.get("duration") else 0,
                    )
                )
            return self._rerank_search_results(songs, query)
        except Exception as exc:
            logger.error("Kuwo search metadata error: %s", exc)
            return []

    async def search_multi_source(self, query: str, offset: int = 0) -> List[SongMetadata]:
        results = await self.search_netease(query, offset=offset)
        if results:
            return results

        logger.info("Netease search unavailable, falling back to Kuwo metadata search.")
        return await self.search_kuwo_metadata(query, offset=offset)

    async def get_hot_search(self) -> List[Dict[str, Any]]:
        fallback_data = [
            {"id": 1, "searchWord": "周杰伦", "score": 9999999, "iconUrl": None},
            {"id": 2, "searchWord": "林俊杰", "score": 8888888, "iconUrl": None},
            {"id": 3, "searchWord": "陈奕迅", "score": 7777777, "iconUrl": None},
            {"id": 4, "searchWord": "五月天", "score": 6666666, "iconUrl": None},
            {"id": 5, "searchWord": "告五人", "score": 5555555, "iconUrl": None},
        ]

        data = await self._request_netease_json("/search/hot/detail", timeout=3.0)
        if data and data.get("code") == 200 and data.get("data"):
            return [
                {
                    "id": index + 1,
                    "searchWord": item.get("searchWord"),
                    "score": item.get("score"),
                    "iconUrl": item.get("iconUrl"),
                }
                for index, item in enumerate(data.get("data", []))
            ]

        return fallback_data


music_service = MusicService()
