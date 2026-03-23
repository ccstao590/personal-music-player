export interface Song {
  id: string
  name: string
  artist: string
  album?: string
  picUrl?: string
  source: string
  duration?: number
  playUrl?: string
  lyricUrl?: string
  cacheHit?: boolean
  resolvedBy?: string
  fallbackUsed?: boolean
  latencyMs?: number
}

export interface FavoriteItem {
  id?: number | string
  song_id: string
  song_metadata: Song
  source?: string
  created_at?: string
  tags: string[]
}

export interface HistoryItem {
  id: number | string
  song_id: string
  song_metadata: Song
  source: string
  played_at?: string
}

export interface HotSearchItem {
  id: number
  searchWord: string
  score: number
  iconUrl: string | null
}

export interface DailyRecommendationPayload {
  songs: Song[]
  date: string
  batch: number
  generated_at: string | null
  source_summary: string[]
}

export type AppView = 'home' | 'history' | 'favorites' | 'search'
