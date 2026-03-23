from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel


class SongMetadata(BaseModel):
    id: str
    name: str
    artist: str
    album: Optional[str] = None
    picUrl: Optional[str] = None
    source: str
    duration: Optional[int] = None
    playUrl: Optional[str] = None
    lyricUrl: Optional[str] = None


class Profile(BaseModel):
    machine_id: str
    username: Optional[str] = None
    avatar_url: Optional[str] = None


class MusicHistory(BaseModel):
    user_id: str
    song_id: str
    song_metadata: SongMetadata
    source: str
    played_at: Optional[datetime] = None


class Favorite(BaseModel):
    user_id: str
    song_id: str
    song_metadata: SongMetadata
    source: str


class SongTag(BaseModel):
    user_id: str
    song_id: str
    tag_name: str


class DailyRecommendation(BaseModel):
    user_id: str
    date: str
    batch_index: int = 0
    song_list: List[SongMetadata]
    generated_at: Optional[datetime] = None
    source_summary: List[str] = []


class DailyRecommendationResponse(BaseModel):
    songs: List[SongMetadata]
    date: str
    batch: int
    generated_at: Optional[datetime] = None
    source_summary: List[str] = []


class UrlCache(BaseModel):
    song_id: str
    play_url: str
    source: Optional[str] = None
    expires_at: Optional[datetime] = None


class SongUrlResponse(BaseModel):
    url: Optional[str] = None
    cache_hit: bool = False
    resolved_by: Optional[str] = None
    fallback_used: bool = False
    latency_ms: Optional[int] = None


class BatchResolveRequest(BaseModel):
    songs: List[SongMetadata]
    force_fallback: bool = False


class BatchResolveItem(BaseModel):
    song_id: str
    source: str
    url: Optional[str] = None
    cache_hit: bool = False
    resolved_by: Optional[str] = None
    fallback_used: bool = False
    latency_ms: Optional[int] = None


class BatchResolveResponse(BaseModel):
    items: List[BatchResolveItem]


class SearchHistoryRequest(BaseModel):
    machine_id: str
    query: str


class MachineRequest(BaseModel):
    machine_id: str


class HistoryRequest(BaseModel):
    machine_id: str
    song: SongMetadata


class HistoryDeleteRequest(BaseModel):
    machine_id: str
    song_id: str


class FavoriteToggleRequest(BaseModel):
    machine_id: str
    song: SongMetadata


class FavoriteDeleteRequest(BaseModel):
    machine_id: str
    song_id: str


class TagRequest(BaseModel):
    machine_id: str
    song_id: str
    tag: str


class TagDeleteRequest(BaseModel):
    machine_id: str
    tag: str


class UserTagRequest(BaseModel):
    machine_id: str
    tag: str


class TagSyncRequest(BaseModel):
    machine_id: str
    song_id: str
    tags: List[str]
