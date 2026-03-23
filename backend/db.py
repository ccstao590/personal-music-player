import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, TypeVar

import httpx
from supabase import AsyncClient, create_async_client

from models import SongMetadata

logger = logging.getLogger(__name__)
T = TypeVar("T")
DEFAULT_USER_TAGS = ["深夜", "工作用", "周杰伦", "纯音乐", "ACG"]
LEGACY_USER_TAG_SONG_ID = "__user_tag_sidebar__"


def _normalize_history_text(value: str) -> str:
    return re.sub(r"\s+", "", value or "").lower()


class DatabaseService:
    def __init__(self, url: str, key: str):
        self.url = url
        self.key = key
        self.supabase: Optional[AsyncClient] = None

    async def ensure_connection(self) -> AsyncClient:
        if self.supabase is None:
            self.supabase = await create_async_client(self.url, self.key)
        return self.supabase

    async def close_connection(self) -> None:
        self.supabase = None

    async def _reset_connection(self) -> AsyncClient:
        self.supabase = None
        return await self.ensure_connection()

    async def _run_with_retry(
        self,
        label: str,
        operation: Callable[[AsyncClient], Awaitable[T]],
        attempts: int = 2,
    ) -> T:
        last_error: Optional[Exception] = None

        for attempt in range(1, attempts + 1):
            client = await self.ensure_connection()
            try:
                return await operation(client)
            except httpx.HTTPError as exc:
                last_error = exc
                logger.warning("%s failed on attempt %s/%s: %s", label, attempt, attempts, exc)
                if attempt == attempts:
                    raise
                await self._reset_connection()
                await asyncio.sleep(0.15 * attempt)

        assert last_error is not None
        raise last_error

    async def get_or_create_profile(self, machine_id: str) -> Dict[str, Any]:
        async def load_profile(client: AsyncClient) -> Optional[Dict[str, Any]]:
            result = await client.table("profiles").select("*").eq("machine_id", machine_id).limit(1).execute()
            if result.data:
                return result.data[0]
            return None

        existing = await self._run_with_retry("get_or_create_profile.lookup", load_profile)
        if existing:
            return existing

        async def create_operation(client: AsyncClient) -> Dict[str, Any]:
            await client.table("profiles").upsert({"machine_id": machine_id}, on_conflict="machine_id").execute()

            profile: Optional[Dict[str, Any]] = None
            for _ in range(3):
                profile = await load_profile(client)
                if profile:
                    break
                await asyncio.sleep(0.1)

            if not profile:
                raise RuntimeError(f"Profile lookup failed after upsert for machine_id={machine_id}")

            try:
                await self._ensure_user_tags_operation(client, profile["id"], DEFAULT_USER_TAGS)
            except Exception as exc:
                logger.warning("initial default tag seeding failed, falling back to legacy storage: %s", exc)
                try:
                    await self._ensure_user_tags_legacy_operation(client, profile["id"], DEFAULT_USER_TAGS)
                except Exception as legacy_exc:
                    logger.warning("legacy default tag seeding failed: %s", legacy_exc)
            return profile

        return await self._run_with_retry("get_or_create_profile.create", create_operation)

    async def _ensure_user_tags_operation(
        self,
        client: AsyncClient,
        user_id: str,
        tags: List[str],
    ) -> List[str]:
        normalized_tags = list(dict.fromkeys([tag.strip() for tag in tags if tag.strip()]))
        if not normalized_tags:
            return []

        existing = await (
            client.table("user_tags")
            .select("tag_name")
            .eq("user_id", user_id)
            .in_("tag_name", normalized_tags)
            .execute()
        )
        existing_tags = {item["tag_name"] for item in existing.data or []}

        for tag in normalized_tags:
            if tag in existing_tags:
                continue
            await client.table("user_tags").insert({"user_id": user_id, "tag_name": tag}).execute()

        return normalized_tags

    async def _ensure_user_tags_legacy_operation(
        self,
        client: AsyncClient,
        user_id: str,
        tags: List[str],
    ) -> List[str]:
        normalized_tags = list(dict.fromkeys([tag.strip() for tag in tags if tag.strip()]))
        if not normalized_tags:
            return []

        existing = await (
            client.table("song_tags")
            .select("tag_name")
            .eq("user_id", user_id)
            .eq("song_id", LEGACY_USER_TAG_SONG_ID)
            .in_("tag_name", normalized_tags)
            .execute()
        )
        existing_tags = {item["tag_name"] for item in existing.data or []}

        for tag in normalized_tags:
            if tag in existing_tags:
                continue
            await client.table("song_tags").insert(
                {
                    "user_id": user_id,
                    "song_id": LEGACY_USER_TAG_SONG_ID,
                    "tag_name": tag,
                }
            ).execute()

        return normalized_tags

    async def get_cached_url(self, song_id: str) -> Optional[str]:
        async def operation(client: AsyncClient) -> Optional[str]:
            now_iso = datetime.now(timezone.utc).isoformat()
            result = await (
                client.table("url_cache")
                .select("play_url")
                .eq("song_id", song_id)
                .gt("expires_at", now_iso)
                .execute()
            )
            if result.data:
                logger.info("DB cache hit: song_id=%s", song_id)
                return result.data[0]["play_url"]
            return None

        try:
            return await self._run_with_retry("get_cached_url", operation)
        except Exception as exc:
            logger.warning("get_cached_url error: %s", exc)
            return None

    async def save_cached_url(self, song_id: str, play_url: str, source: str = "", ttl_hours: int = 24) -> None:
        async def operation(client: AsyncClient) -> None:
            expires_at = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).isoformat()
            data = {
                "song_id": song_id,
                "play_url": play_url,
                "source": source,
                "expires_at": expires_at,
            }
            await client.table("url_cache").upsert(data, on_conflict="song_id").execute()

        try:
            await self._run_with_retry("save_cached_url", operation)
        except Exception as exc:
            logger.warning("save_cached_url error: %s", exc)

    async def delete_cached_url(self, song_id: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("url_cache").delete().eq("song_id", song_id).execute()

        try:
            await self._run_with_retry("delete_cached_url", operation)
        except Exception as exc:
            logger.warning("delete_cached_url error: %s", exc)

    async def add_history(self, user_id: str, song: SongMetadata) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("music_history").delete().eq("user_id", user_id).eq("song_id", song.id).execute()
            await client.table("music_history").insert(
                {
                    "user_id": user_id,
                    "song_id": song.id,
                    "song_metadata": song.model_dump(),
                    "source": song.source,
                }
            ).execute()

        await self._run_with_retry("add_history", operation)

    async def delete_history_song(self, user_id: str, song_id: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("music_history").delete().eq("user_id", user_id).eq("song_id", song_id).execute()

        await self._run_with_retry("delete_history_song", operation)

    async def clear_history(self, user_id: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("music_history").delete().eq("user_id", user_id).execute()

        await self._run_with_retry("clear_history", operation)

    async def get_history(self, user_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        async def operation(client: AsyncClient) -> List[Dict[str, Any]]:
            result = await (
                client.table("music_history")
                .select("*")
                .eq("user_id", user_id)
                .order("played_at", desc=True)
                .limit(limit * 4)
                .execute()
            )

            unique_history: List[Dict[str, Any]] = []
            seen_song_ids: set[str] = set()
            seen_meta_keys: set[str] = set()

            for item in result.data or []:
                metadata = item.get("song_metadata") or {}
                song_id = item.get("song_id") or metadata.get("id") or ""
                name = _normalize_history_text(str(metadata.get("name", "")))
                artist = _normalize_history_text(str(metadata.get("artist", "")))
                meta_key = f"{name}:{artist}"

                if song_id and song_id in seen_song_ids:
                    continue
                if meta_key != ":" and meta_key in seen_meta_keys:
                    continue

                if song_id:
                    seen_song_ids.add(song_id)
                if meta_key != ":":
                    seen_meta_keys.add(meta_key)

                unique_history.append(item)
                if len(unique_history) >= limit:
                    break

            return unique_history

        return await self._run_with_retry("get_history", operation)

    async def get_favorites(
        self,
        user_id: str,
        limit: int = 20,
        offset: int = 0,
        tag: Optional[str] = None,
        query: Optional[str] = None,
    ) -> Dict[str, Any]:
        async def operation(client: AsyncClient) -> Dict[str, Any]:
            base_query = client.table("favorites").select("*", count="exact").eq("user_id", user_id)

            if tag:
                tag_query = await (
                    client.table("song_tags")
                    .select("song_id")
                    .eq("user_id", user_id)
                    .eq("tag_name", tag)
                    .execute()
                )
                tag_song_ids = [item["song_id"] for item in tag_query.data]
                if not tag_song_ids:
                    return {"items": [], "total": 0}
                base_query = base_query.in_("song_id", tag_song_ids)

            if query:
                base_query = base_query.or_(
                    f"song_metadata->>name.ilike.%{query}%,song_metadata->>artist.ilike.%{query}%"
                )

            result = await base_query.range(offset, offset + limit - 1).execute()
            favorites = result.data or []
            total_count = result.count if result.count is not None else len(favorites)

            if favorites:
                song_ids = [item["song_id"] for item in favorites]
                tag_result = await (
                    client.table("song_tags")
                    .select("song_id, tag_name")
                    .eq("user_id", user_id)
                    .in_("song_id", song_ids)
                    .execute()
                )
                tags_map: Dict[str, List[str]] = {}
                for item in tag_result.data or []:
                    tags_map.setdefault(item["song_id"], []).append(item["tag_name"])

                for favorite in favorites:
                    favorite["tags"] = tags_map.get(favorite["song_id"], [])

            return {"items": favorites, "total": total_count}

        return await self._run_with_retry("get_favorites", operation)

    async def toggle_favorite(self, user_id: str, song: SongMetadata) -> Dict[str, str]:
        async def operation(client: AsyncClient) -> Dict[str, str]:
            exists = await (
                client.table("favorites")
                .select("song_id")
                .eq("user_id", user_id)
                .eq("song_id", song.id)
                .limit(1)
                .execute()
            )
            if exists.data:
                await client.table("favorites").delete().eq("user_id", user_id).eq("song_id", song.id).execute()
                return {"status": "removed"}

            await client.table("favorites").insert(
                {
                    "user_id": user_id,
                    "song_id": song.id,
                    "song_metadata": song.model_dump(),
                    "source": song.source,
                }
            ).execute()
            return {"status": "added"}

        return await self._run_with_retry("toggle_favorite", operation)

    async def add_favorite(self, user_id: str, song: SongMetadata) -> Dict[str, str]:
        async def operation(client: AsyncClient) -> Dict[str, str]:
            exists = await (
                client.table("favorites")
                .select("song_id")
                .eq("user_id", user_id)
                .eq("song_id", song.id)
                .limit(1)
                .execute()
            )
            if exists.data:
                await (
                    client.table("favorites")
                    .update(
                        {
                            "song_metadata": song.model_dump(),
                            "source": song.source,
                        }
                    )
                    .eq("user_id", user_id)
                    .eq("song_id", song.id)
                    .execute()
                )
                return {"status": "exists"}

            await client.table("favorites").insert(
                {
                    "user_id": user_id,
                    "song_id": song.id,
                    "song_metadata": song.model_dump(),
                    "source": song.source,
                }
            ).execute()
            return {"status": "added"}

        return await self._run_with_retry("add_favorite", operation)

    async def remove_favorite(self, user_id: str, song_id: str) -> Dict[str, str]:
        async def operation(client: AsyncClient) -> Dict[str, str]:
            await client.table("favorites").delete().eq("user_id", user_id).eq("song_id", song_id).execute()
            return {"status": "removed"}

        return await self._run_with_retry("remove_favorite", operation)

    async def get_daily_recommendations(self, user_id: str, date: str) -> Optional[Dict[str, Any]]:
        return await self.get_daily_recommendation(user_id, date)

    def _normalize_daily_recommendation_row(
        self,
        row: Dict[str, Any],
        fallback_batch: int = 0,
    ) -> Dict[str, Any]:
        return {
            **row,
            "batch_index": int(row.get("batch_index", fallback_batch) or fallback_batch),
            "generated_at": row.get("generated_at") or row.get("created_at"),
            "source_summary": row.get("source_summary") or [],
        }

    async def get_daily_recommendation(
        self,
        user_id: str,
        date: str,
        batch: Optional[int] = None,
    ) -> Optional[Dict[str, Any]]:
        async def operation(client: AsyncClient) -> Optional[Dict[str, Any]]:
            query = client.table("daily_recommendations").select("*").eq("user_id", user_id).eq("date", date)
            if batch is None:
                query = query.order("batch_index", desc=True).limit(1)
            else:
                query = query.eq("batch_index", batch).limit(1)

            result = await query.execute()
            if result.data:
                fallback_batch = batch if batch is not None else 0
                return self._normalize_daily_recommendation_row(result.data[0], fallback_batch=fallback_batch)
            return None

        try:
            return await self._run_with_retry("get_daily_recommendation", operation)
        except Exception as exc:
            logger.warning("get_daily_recommendation fallback to legacy schema: %s", exc)

            async def legacy_operation(client: AsyncClient) -> Optional[Dict[str, Any]]:
                result = await (
                    client.table("daily_recommendations")
                    .select("*")
                    .eq("user_id", user_id)
                    .eq("date", date)
                    .limit(1)
                    .execute()
                )
                if not result.data:
                    return None
                fallback_batch = batch if batch is not None else 0
                return self._normalize_daily_recommendation_row(result.data[0], fallback_batch=fallback_batch)

            return await self._run_with_retry("get_daily_recommendation_legacy", legacy_operation)

    async def get_next_daily_recommendation_batch_index(self, user_id: str, date: str) -> int:
        async def operation(client: AsyncClient) -> int:
            result = await (
                client.table("daily_recommendations")
                .select("batch_index")
                .eq("user_id", user_id)
                .eq("date", date)
                .order("batch_index", desc=True)
                .limit(1)
                .execute()
            )
            if not result.data:
                return 0
            latest = result.data[0].get("batch_index")
            return int(latest or 0) + 1

        try:
            return await self._run_with_retry("get_next_daily_recommendation_batch_index", operation)
        except Exception as exc:
            logger.warning("get_next_daily_recommendation_batch_index fallback to legacy schema: %s", exc)

            async def legacy_operation(client: AsyncClient) -> int:
                result = await (
                    client.table("daily_recommendations")
                    .select("date")
                    .eq("user_id", user_id)
                    .eq("date", date)
                    .limit(1)
                    .execute()
                )
                return 1 if result.data else 0

            return await self._run_with_retry(
                "get_next_daily_recommendation_batch_index_legacy",
                legacy_operation,
            )

    async def save_daily_recommendations(
        self,
        user_id: str,
        date: str,
        song_list: List[Dict[str, Any]],
        batch_index: int = 0,
        source_summary: Optional[List[str]] = None,
    ) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("daily_recommendations").upsert(
                {
                    "user_id": user_id,
                    "date": date,
                    "batch_index": batch_index,
                    "song_list": song_list,
                    "generated_at": datetime.now(timezone.utc).isoformat(),
                    "source_summary": source_summary or [],
                },
                on_conflict="user_id,date,batch_index",
            ).execute()

        try:
            await self._run_with_retry("save_daily_recommendations", operation)
        except Exception as exc:
            logger.warning("save_daily_recommendations fallback to legacy schema: %s", exc)

            async def legacy_operation(client: AsyncClient) -> None:
                await client.table("daily_recommendations").upsert(
                    {
                        "user_id": user_id,
                        "date": date,
                        "song_list": song_list,
                    },
                    on_conflict="user_id,date",
                ).execute()

            await self._run_with_retry("save_daily_recommendations_legacy", legacy_operation)

    async def get_user_tags(self, user_id: str) -> List[str]:
        async def operation(client: AsyncClient) -> List[str]:
            result = (
                await client.table("user_tags")
                .select("tag_name")
                .eq("user_id", user_id)
                .order("created_at")
                .execute()
            )
            tags = [item["tag_name"] for item in result.data or [] if item.get("tag_name")]
            if tags:
                return tags

            legacy_tag_result = (
                await client.table("song_tags")
                .select("tag_name")
                .eq("user_id", user_id)
                .execute()
            )
            legacy_tags = list(
                dict.fromkeys(
                    [
                        item["tag_name"].strip()
                        for item in legacy_tag_result.data or []
                        if item.get("tag_name") and item["tag_name"].strip()
                    ]
                )
            )
            if legacy_tags:
                await self._ensure_user_tags_operation(client, user_id, legacy_tags)
                return legacy_tags

            return []

        try:
            return await self._run_with_retry("get_user_tags", operation)
        except Exception as exc:
            logger.warning("get_user_tags fallback to legacy storage: %s", exc)

            async def legacy_operation(client: AsyncClient) -> List[str]:
                result = (
                    await client.table("song_tags")
                    .select("tag_name")
                    .eq("user_id", user_id)
                    .execute()
                )
                return list(
                    dict.fromkeys(
                        [
                            item["tag_name"].strip()
                            for item in result.data or []
                            if item.get("tag_name") and item["tag_name"].strip()
                        ]
                    )
                )

            return await self._run_with_retry("get_user_tags_legacy", legacy_operation)

    async def create_user_tag(self, user_id: str, tag: str) -> str:
        async def operation(client: AsyncClient) -> str:
            normalized_tag = tag.strip()
            if not normalized_tag:
                return ""

            await self._ensure_user_tags_operation(client, user_id, [normalized_tag])
            return normalized_tag

        try:
            return await self._run_with_retry("create_user_tag", operation)
        except Exception as exc:
            logger.warning("create_user_tag fallback to legacy storage: %s", exc)

            async def legacy_operation(client: AsyncClient) -> str:
                normalized_tag = tag.strip()
                if not normalized_tag:
                    return ""
                await self._ensure_user_tags_legacy_operation(client, user_id, [normalized_tag])
                return normalized_tag

            return await self._run_with_retry("create_user_tag_legacy", legacy_operation)

    async def ensure_user_tags(self, user_id: str, tags: List[str]) -> List[str]:
        async def operation(client: AsyncClient) -> List[str]:
            return await self._ensure_user_tags_operation(client, user_id, tags)

        try:
            return await self._run_with_retry("ensure_user_tags", operation)
        except Exception as exc:
            logger.warning("ensure_user_tags fallback to legacy storage: %s", exc)

            async def legacy_operation(client: AsyncClient) -> List[str]:
                return await self._ensure_user_tags_legacy_operation(client, user_id, tags)

            return await self._run_with_retry("ensure_user_tags_legacy", legacy_operation)

    async def delete_user_tag(self, user_id: str, tag: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("song_tags").delete().eq("user_id", user_id).eq("tag_name", tag).execute()
            await client.table("user_tags").delete().eq("user_id", user_id).eq("tag_name", tag).execute()

        try:
            await self._run_with_retry("delete_user_tag", operation)
        except Exception as exc:
            logger.warning("delete_user_tag fallback to legacy storage: %s", exc)

            async def legacy_operation(client: AsyncClient) -> None:
                await client.table("song_tags").delete().eq("user_id", user_id).eq("tag_name", tag).execute()

            await self._run_with_retry("delete_user_tag_legacy", legacy_operation)

    async def add_tag(self, user_id: str, song_id: str, tag: str) -> None:
        async def operation(client: AsyncClient) -> None:
            try:
                await self._ensure_user_tags_operation(client, user_id, [tag])
            except Exception as exc:
                logger.warning("add_tag fallback to legacy storage: %s", exc)
                await self._ensure_user_tags_legacy_operation(client, user_id, [tag])
            exists = await (
                client.table("song_tags")
                .select("song_id")
                .eq("user_id", user_id)
                .eq("song_id", song_id)
                .eq("tag_name", tag)
                .limit(1)
                .execute()
            )
            if exists.data:
                return

            await client.table("song_tags").insert(
                {
                    "user_id": user_id,
                    "song_id": song_id,
                    "tag_name": tag,
                }
            ).execute()

        await self._run_with_retry("add_tag", operation)

    async def remove_tag(self, user_id: str, song_id: str, tag: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await (
                client.table("song_tags")
                .delete()
                .eq("user_id", user_id)
                .eq("song_id", song_id)
                .eq("tag_name", tag)
                .execute()
            )

        await self._run_with_retry("remove_tag", operation)

    async def delete_tag_for_user(self, user_id: str, tag: str) -> None:
        await self.delete_user_tag(user_id, tag)

    async def sync_tags(self, user_id: str, song_id: str, tags: List[str]) -> List[str]:
        async def operation(client: AsyncClient) -> List[str]:
            normalized_tags = list(dict.fromkeys([tag.strip() for tag in tags if tag.strip()]))
            try:
                await self._ensure_user_tags_operation(client, user_id, normalized_tags)
            except Exception as exc:
                logger.warning("sync_tags fallback to legacy storage: %s", exc)
                await self._ensure_user_tags_legacy_operation(client, user_id, normalized_tags)
            result = await (
                client.table("song_tags")
                .select("tag_name")
                .eq("user_id", user_id)
                .eq("song_id", song_id)
                .execute()
            )
            current_tags = {item["tag_name"] for item in result.data or []}
            next_tags = set(normalized_tags)

            for tag in current_tags - next_tags:
                await (
                    client.table("song_tags")
                    .delete()
                    .eq("user_id", user_id)
                    .eq("song_id", song_id)
                    .eq("tag_name", tag)
                    .execute()
                )

            for tag in next_tags - current_tags:
                await client.table("song_tags").insert(
                    {
                        "user_id": user_id,
                        "song_id": song_id,
                        "tag_name": tag,
                    }
                ).execute()

            return normalized_tags

        return await self._run_with_retry("sync_tags", operation)

    async def add_search_history(self, user_id: str, query: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("search_history").delete().eq("user_id", user_id).eq("query", query).execute()
            await client.table("search_history").insert({"user_id": user_id, "query": query}).execute()

        try:
            await self._run_with_retry("add_search_history", operation)
        except Exception as exc:
            logger.warning("add_search_history error: %s", exc)

    async def get_search_history(self, user_id: str, limit: int = 10) -> List[str]:
        async def operation(client: AsyncClient) -> List[str]:
            result = await (
                client.table("search_history")
                .select("query")
                .eq("user_id", user_id)
                .order("searched_at", desc=True)
                .limit(limit)
                .execute()
            )
            seen: set[str] = set()
            unique_queries: List[str] = []
            for item in result.data or []:
                query = item["query"]
                if query not in seen:
                    unique_queries.append(query)
                    seen.add(query)
            return unique_queries

        return await self._run_with_retry("get_search_history", operation)

    async def clear_search_history(self, user_id: str) -> None:
        async def operation(client: AsyncClient) -> None:
            await client.table("search_history").delete().eq("user_id", user_id).execute()

        await self._run_with_retry("clear_search_history", operation)
