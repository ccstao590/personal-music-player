import asyncio
import logging
import re
from collections import Counter
from contextlib import asynccontextmanager
from datetime import datetime
from hashlib import sha256
from time import perf_counter
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic_settings import BaseSettings, SettingsConfigDict

from db import DatabaseService
from models import (
    BatchResolveItem,
    BatchResolveRequest,
    BatchResolveResponse,
    DailyRecommendationResponse,
    FavoriteDeleteRequest,
    FavoriteToggleRequest,
    HistoryDeleteRequest,
    HistoryRequest,
    MachineRequest,
    SearchHistoryRequest,
    SongMetadata,
    SongUrlResponse,
    TagDeleteRequest,
    TagRequest,
    TagSyncRequest,
    UserTagRequest,
)
from music_service import music_service, set_db_service

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger(__name__)

RECOMMENDATION_TARGET_COUNT = 10
RECOMMENDATION_HISTORY_LIMIT = 30
RECOMMENDATION_FAVORITES_LIMIT = 60
RECOMMENDATION_SEARCH_HISTORY_LIMIT = 8
RECOMMENDATION_MAX_KEYWORDS = 6
RECOMMENDATION_RESULTS_PER_KEYWORD = 12
RECOMMENDATION_MAX_SONGS_PER_ARTIST = 2
RECOMMENDATION_MAX_SONGS_PER_ALBUM = 1


class Settings(BaseSettings):
    supabase_url: str = ""
    supabase_key: str = ""
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(env_file=".env")

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
db = DatabaseService(settings.supabase_url, settings.supabase_key)


def _normalize_recommendation_text(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip().lower())


def _normalize_song_identity(name: str, artist: str) -> str:
    return f"{_normalize_recommendation_text(name)}::{_normalize_recommendation_text(artist)}"


def _primary_artist(artist: str) -> str:
    parts = re.split(r"/|&|,| feat\. | feat |、", artist or "", flags=re.IGNORECASE)
    return _normalize_recommendation_text(parts[0] if parts else "")


def _unique_preserve_order(values: List[str]) -> List[str]:
    seen: Set[str] = set()
    unique_values: List[str] = []
    for value in values:
        normalized = value.strip()
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        unique_values.append(normalized)
    return unique_values


async def _build_recommendation_signals(profile_id: str) -> Dict[str, Any]:
    history = await db.get_history(profile_id, limit=RECOMMENDATION_HISTORY_LIMIT)
    favorites_payload = await db.get_favorites(profile_id, limit=RECOMMENDATION_FAVORITES_LIMIT, offset=0)
    search_history = await db.get_search_history(profile_id, limit=RECOMMENDATION_SEARCH_HISTORY_LIMIT)

    favorites = favorites_payload.get("items", [])
    recent_song_ids = {
        str(item.get("song_id") or (item.get("song_metadata") or {}).get("id") or "")
        for item in history[:RECOMMENDATION_HISTORY_LIMIT]
    }
    recent_song_ids = {song_id for song_id in recent_song_ids if song_id}

    excluded_song_ids = set(recent_song_ids)
    excluded_song_keys: Set[str] = set()
    artist_counter: Counter[str] = Counter()
    tag_counter: Counter[str] = Counter()

    for record in history:
        metadata = record.get("song_metadata") or {}
        excluded_song_keys.add(
            _normalize_song_identity(str(metadata.get("name", "")), str(metadata.get("artist", "")))
        )
        artist = _primary_artist(str(metadata.get("artist", "")))
        if artist:
            artist_counter[artist] += 1

    for favorite in favorites:
        metadata = favorite.get("song_metadata") or {}
        song_id = str(favorite.get("song_id") or metadata.get("id") or "")
        if song_id:
            excluded_song_ids.add(song_id)
        excluded_song_keys.add(
            _normalize_song_identity(str(metadata.get("name", "")), str(metadata.get("artist", "")))
        )
        artist = _primary_artist(str(metadata.get("artist", "")))
        if artist:
            artist_counter[artist] += 2
        for tag in favorite.get("tags") or []:
            normalized_tag = tag.strip()
            if normalized_tag:
                tag_counter[normalized_tag] += 1

    keyword_candidates: List[str] = []
    keyword_candidates.extend(search_history[:3])
    keyword_candidates.extend([artist for artist, _ in artist_counter.most_common(3)])
    keyword_candidates.extend([tag for tag, _ in tag_counter.most_common(2)])

    if len(keyword_candidates) < RECOMMENDATION_MAX_KEYWORDS:
        hot_searches = await music_service.get_hot_search()
        keyword_candidates.extend(
            [str(item.get("searchWord", "")).strip() for item in hot_searches[:4] if item.get("searchWord")]
        )

    keywords = _unique_preserve_order(keyword_candidates)[:RECOMMENDATION_MAX_KEYWORDS]
    if not keywords:
        keywords = ["华语流行", "热歌", "新歌"]

    return {
        "keywords": keywords,
        "excluded_song_ids": excluded_song_ids,
        "excluded_song_keys": excluded_song_keys,
    }


async def _generate_daily_recommendations(
    profile_id: str,
    date: str,
    batch_index: int,
) -> tuple[List[SongMetadata], List[str]]:
    signals = await _build_recommendation_signals(profile_id)
    keywords: List[str] = signals["keywords"]
    excluded_song_ids: Set[str] = signals["excluded_song_ids"]
    excluded_song_keys: Set[str] = signals["excluded_song_keys"]

    search_tasks = [music_service.search_multi_source(keyword) for keyword in keywords]
    raw_results = await asyncio.gather(*search_tasks, return_exceptions=True)

    candidate_pool: List[SongMetadata] = []
    for result in raw_results:
        if isinstance(result, Exception):
            logger.warning("Recommendation search task failed: %s", result)
            continue
        candidate_pool.extend(result[:RECOMMENDATION_RESULTS_PER_KEYWORD])

    unique_candidates: List[SongMetadata] = []
    seen_song_ids: Set[str] = set()
    seen_song_keys: Set[str] = set()
    for song in candidate_pool:
        song_key = _normalize_song_identity(song.name, song.artist)
        if song.id in excluded_song_ids or song_key in excluded_song_keys:
            continue
        if song.id in seen_song_ids or song_key in seen_song_keys:
            continue
        seen_song_ids.add(song.id)
        seen_song_keys.add(song_key)
        unique_candidates.append(song)

    seed_prefix = f"{profile_id}:{date}:{batch_index}"
    ranked_candidates = sorted(
        unique_candidates,
        key=lambda song: sha256(
            f"{seed_prefix}:{song.id}:{song.name}:{song.artist}:{song.album or ''}".encode("utf-8")
        ).hexdigest(),
    )

    selected: List[SongMetadata] = []
    artist_counts: Counter[str] = Counter()
    album_counts: Counter[str] = Counter()
    deferred: List[SongMetadata] = []

    for song in ranked_candidates:
        primary_artist = _primary_artist(song.artist)
        album_key = _normalize_recommendation_text(song.album or "")
        artist_limit_hit = primary_artist and artist_counts[primary_artist] >= RECOMMENDATION_MAX_SONGS_PER_ARTIST
        album_limit_hit = album_key and album_counts[album_key] >= RECOMMENDATION_MAX_SONGS_PER_ALBUM

        if artist_limit_hit or album_limit_hit:
            deferred.append(song)
            continue

        selected.append(song)
        if primary_artist:
            artist_counts[primary_artist] += 1
        if album_key:
            album_counts[album_key] += 1
        if len(selected) >= RECOMMENDATION_TARGET_COUNT:
            return selected, keywords

    for song in deferred:
        if len(selected) >= RECOMMENDATION_TARGET_COUNT:
            break
        selected.append(song)

    return selected[:RECOMMENDATION_TARGET_COUNT], keywords


def _daily_recommendation_response(payload: Dict[str, Any]) -> DailyRecommendationResponse:
    songs = [SongMetadata.model_validate(song) for song in payload.get("song_list") or []]
    generated_at = payload.get("generated_at")
    if isinstance(generated_at, str):
        generated_at = datetime.fromisoformat(generated_at.replace("Z", "+00:00"))

    return DailyRecommendationResponse(
        songs=songs,
        date=payload.get("date", ""),
        batch=int(payload.get("batch_index", 0) or 0),
        generated_at=generated_at,
        source_summary=payload.get("source_summary") or [],
    )


async def _resolve_song_url_payload(
    song_id: str,
    source: str = "netease",
    name: Optional[str] = None,
    artist: Optional[str] = None,
    album: Optional[str] = None,
    force_fallback: bool = False,
) -> SongUrlResponse:
    started_at = perf_counter()

    if force_fallback:
        await music_service.invalidate_source_cache(song_id, source)

    if not force_fallback:
        direct_result = await music_service.resolve_source_url_details(
            song_id=song_id,
            source=source,
            name=name or "",
            artist=artist or "",
            album=album or "",
            force_refresh=False,
        )
        if direct_result.get("url"):
            return SongUrlResponse(
                url=direct_result.get("url"),
                cache_hit=bool(direct_result.get("cache_hit", False)),
                resolved_by=direct_result.get("resolved_by"),
                fallback_used=bool(direct_result.get("fallback_used", False)),
                latency_ms=int((perf_counter() - started_at) * 1000),
            )

    if name and artist:
        logger.info("Fallback resolving for %s - %s (source=%s)", name, artist, source)
        fallback_result = await music_service.unblock_netease_details(
            name,
            artist,
            song_id=song_id,
            album=album or "",
            force_refresh=force_fallback,
        )
        return SongUrlResponse(
            url=fallback_result.get("url"),
            cache_hit=bool(fallback_result.get("cache_hit", False)),
            resolved_by=fallback_result.get("resolved_by"),
            fallback_used=bool(fallback_result.get("fallback_used", True)),
            latency_ms=int((perf_counter() - started_at) * 1000),
        )

    return SongUrlResponse(
        url=None,
        cache_hit=False,
        resolved_by=None,
        fallback_used=force_fallback,
        latency_ms=int((perf_counter() - started_at) * 1000),
    )


@asynccontextmanager
async def lifespan(_: FastAPI):
    set_db_service(db)
    music_service.startup()
    try:
        yield
    finally:
        await music_service.shutdown()
        await db.close_connection()


app = FastAPI(title="Personal Music Player API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root() -> Dict[str, str]:
    return {"message": "Welcome to Personal Music Player API"}


@app.get("/search")
async def search(keywords: str, offset: int = 0) -> List[SongMetadata]:
    return await music_service.search_multi_source(keywords, offset=offset)


@app.get("/search/hot")
async def get_hot_search() -> List[Dict[str, Any]]:
    return await music_service.get_hot_search()


@app.get("/search/history/list")
async def list_search_history(machine_id: str) -> List[str]:
    profile = await db.get_or_create_profile(machine_id)
    return await db.get_search_history(profile["id"])


@app.post("/search/history/add")
async def add_search_history(req: SearchHistoryRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.add_search_history(profile["id"], req.query)
    return {"status": "ok"}


@app.post("/search/history/clear")
async def clear_search_history(req: MachineRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.clear_search_history(profile["id"])
    return {"status": "ok"}


@app.get("/song/url", response_model=SongUrlResponse)
async def get_song_url(
    id: str,
    source: str = "netease",
    name: Optional[str] = None,
    artist: Optional[str] = None,
    album: Optional[str] = None,
    force_fallback: bool = False,
) -> SongUrlResponse:
    return await _resolve_song_url_payload(
        song_id=id,
        source=source,
        name=name,
        artist=artist,
        album=album,
        force_fallback=force_fallback,
    )


@app.post("/songs/resolve", response_model=BatchResolveResponse)
async def resolve_song_batch(req: BatchResolveRequest) -> BatchResolveResponse:
    semaphore = asyncio.Semaphore(4)

    async def resolve_item(song: SongMetadata) -> BatchResolveItem:
        async with semaphore:
            payload = await _resolve_song_url_payload(
                song_id=song.id,
                source=song.source,
                name=song.name,
                artist=song.artist,
                album=song.album,
                force_fallback=req.force_fallback,
            )
            return BatchResolveItem(
                song_id=song.id,
                source=song.source,
                url=payload.url,
                cache_hit=payload.cache_hit,
                resolved_by=payload.resolved_by,
                fallback_used=payload.fallback_used,
                latency_ms=payload.latency_ms,
            )

    results = await asyncio.gather(*(resolve_item(song) for song in req.songs), return_exceptions=True)
    items: List[BatchResolveItem] = []
    for song, result in zip(req.songs, results):
        if isinstance(result, Exception):
            logger.warning("Batch song resolve failed for %s: %s", song.id, result)
            items.append(
                BatchResolveItem(
                    song_id=song.id,
                    source=song.source,
                    url=None,
                    cache_hit=False,
                    resolved_by=None,
                    fallback_used=req.force_fallback,
                    latency_ms=None,
                )
            )
            continue
        items.append(result)

    return BatchResolveResponse(items=items)


@app.get("/song/lyric")
async def get_lyric(id: str) -> Dict[str, Optional[str]]:
    return {"lyric": await music_service.get_lyric(id)}


@app.get("/recommendations/daily", response_model=DailyRecommendationResponse)
async def get_daily_recommendations(
    machine_id: str,
    refresh: bool = False,
    batch: Optional[int] = None,
) -> DailyRecommendationResponse:
    try:
        today = datetime.now().astimezone().date().isoformat()
        profile = await db.get_or_create_profile(machine_id)
        profile_id = profile["id"]

        if not refresh:
            cached = await db.get_daily_recommendation(profile_id, today, batch=batch)
            if cached:
                return _daily_recommendation_response(cached)

        if batch is not None:
            batch_index = batch
        elif refresh:
            batch_index = await db.get_next_daily_recommendation_batch_index(profile_id, today)
        else:
            batch_index = 0

        recommendations, source_summary = await _generate_daily_recommendations(
            profile_id=profile_id,
            date=today,
            batch_index=batch_index,
        )
        await db.save_daily_recommendations(
            profile_id,
            today,
            [song.model_dump() for song in recommendations],
            batch_index=batch_index,
            source_summary=source_summary,
        )
        return DailyRecommendationResponse(
            songs=recommendations,
            date=today,
            batch=batch_index,
            generated_at=datetime.now().astimezone(),
            source_summary=source_summary,
        )
    except Exception as exc:
        logger.error("Daily recommendations error: %s", exc)
        return DailyRecommendationResponse(
            songs=[],
            date=datetime.now().astimezone().date().isoformat(),
            batch=batch or 0,
            generated_at=None,
            source_summary=[],
        )


@app.post("/history/add")
async def add_history(req: HistoryRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.add_history(profile["id"], req.song)
    return {"status": "ok"}


@app.post("/history/delete")
async def delete_history(req: HistoryDeleteRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.delete_history_song(profile["id"], req.song_id)
    return {"status": "ok"}


@app.post("/history/clear")
async def clear_history(req: MachineRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.clear_history(profile["id"])
    return {"status": "ok"}


@app.get("/history/list")
async def list_history(machine_id: str) -> List[Dict[str, Any]]:
    profile = await db.get_or_create_profile(machine_id)
    return await db.get_history(profile["id"])


@app.post("/favorites/toggle")
async def toggle_favorite(req: FavoriteToggleRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    return await db.toggle_favorite(profile["id"], req.song)


@app.post("/favorites/add")
async def add_favorite(req: FavoriteToggleRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    return await db.add_favorite(profile["id"], req.song)


@app.post("/favorites/remove")
async def remove_favorite(req: FavoriteDeleteRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    return await db.remove_favorite(profile["id"], req.song_id)


@app.get("/favorites/list")
async def list_favorites(
    machine_id: str,
    page: int = 1,
    page_size: int = 20,
    tag: Optional[str] = None,
    query: Optional[str] = None,
) -> Dict[str, Any]:
    profile = await db.get_or_create_profile(machine_id)
    offset = (page - 1) * page_size
    return await db.get_favorites(profile["id"], limit=page_size, offset=offset, tag=tag, query=query)


@app.post("/tags/add")
async def add_tag(req: TagRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.add_tag(profile["id"], req.song_id, req.tag)
    return {"status": "ok"}


@app.post("/tags/remove")
async def remove_tag(req: TagRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.remove_tag(profile["id"], req.song_id, req.tag)
    return {"status": "ok"}


@app.get("/tags/list")
async def list_tags(machine_id: str) -> Dict[str, List[str]]:
    profile = await db.get_or_create_profile(machine_id)
    tags = await db.get_user_tags(profile["id"])
    return {"tags": tags}


@app.post("/tags/create")
async def create_tag(req: UserTagRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    tag = await db.create_user_tag(profile["id"], req.tag)
    return {"status": "ok", "tag": tag}


@app.post("/tags/delete")
async def delete_tag(req: TagDeleteRequest) -> Dict[str, str]:
    profile = await db.get_or_create_profile(req.machine_id)
    await db.delete_user_tag(profile["id"], req.tag)
    return {"status": "ok"}


@app.post("/tags/sync")
async def sync_tags(req: TagSyncRequest) -> Dict[str, List[str]]:
    profile = await db.get_or_create_profile(req.machine_id)
    tags = await db.sync_tags(profile["id"], req.song_id, req.tags)
    return {"tags": tags}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
