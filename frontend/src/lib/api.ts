import axios from 'axios'

import type { Song } from '../types/music'

export interface SongResolvePayload {
  url: string | null
  cache_hit: boolean
  resolved_by: string | null
  fallback_used: boolean
  latency_ms: number | null
}

export interface BatchResolveItemPayload extends SongResolvePayload {
  song_id: string
  source: string
}

interface BatchResolvePayload {
  items: BatchResolveItemPayload[]
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000',
  timeout: 15000,
})

function buildSongResolveParams(song: Song, forceFallback = false) {
  return {
    id: song.id,
    source: song.source,
    name: song.name,
    artist: song.artist,
    album: song.album || '',
    force_fallback: forceFallback || undefined,
  }
}

function buildSongResolvePayload(song: Song) {
  return {
    id: song.id,
    name: song.name,
    artist: song.artist,
    album: song.album,
    picUrl: song.picUrl,
    source: song.source,
    duration: song.duration,
    playUrl: song.playUrl,
    lyricUrl: song.lyricUrl,
  }
}

export async function resolveSong(song: Song, forceFallback = false): Promise<SongResolvePayload> {
  const response = await api.get<SongResolvePayload>('/song/url', {
    params: buildSongResolveParams(song, forceFallback),
  })
  return response.data
}

export async function resolveSongsBatch(
  songs: Song[],
  forceFallback = false,
): Promise<BatchResolveItemPayload[]> {
  if (songs.length === 0) {
    return []
  }

  const response = await api.post<BatchResolvePayload>('/songs/resolve', {
    songs: songs.map(buildSongResolvePayload),
    force_fallback: forceFallback,
  })
  return response.data.items || []
}

export default api
