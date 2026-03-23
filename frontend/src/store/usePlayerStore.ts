import { Howl } from 'howler'
import { create } from 'zustand'

import api, {
  resolveSong,
  resolveSongsBatch,
  type BatchResolveItemPayload,
  type SongResolvePayload,
} from '../lib/api'
import type { Song } from '../types/music'
import { usePersonalStore } from './usePersonalStore'
import { useToastStore } from './useToastStore'

export type { Song } from '../types/music'

type PlaybackSource = 'direct' | 'next' | 'prev'

interface PlaySongOptions {
  source?: PlaybackSource
  queue?: Song[]
  startTime?: number
  preserveHistoryState?: boolean
}

interface PersistedPlaybackSession {
  version: 1
  currentSong: Song | null
  playlist: Song[]
  currentIndex: number
  currentTime: number
  playbackHistory: Song[]
  forwardHistory: Song[]
  savedAt: string
}

interface PlayerState {
  currentSong: Song | null
  isPlaying: boolean
  volume: number
  playlist: Song[]
  currentIndex: number
  playbackHistory: Song[]
  forwardHistory: Song[]
  howl: Howl | null
  lyrics: string
  currentTime: number
  isLoadingUrl: boolean
  isPrefetching: boolean
  retryCount: number
  playbackSessionId: number
  _rafId: number | null

  playSong: (song: Song, options?: PlaySongOptions) => Promise<void>
  togglePlay: () => void
  nextSong: () => void
  prevSong: () => void
  insertNext: (song: Song) => void
  appendToPlaylist: (songs: Song[]) => void
  updatePlaylist: (songs: Song[]) => void
  clearQueue: () => void
  moveQueueItem: (fromIndex: number, toIndex: number) => void
  pinQueueItem: (index: number) => void
  fetchLyrics: (id: string) => Promise<void>
  setCurrentTime: (time: number) => void
  setVolume: (volume: number) => void
  prefetchNextSong: () => Promise<void>
  restoreSession: () => boolean
}

const PREFETCH_THRESHOLD = 0.8
const MAX_RETRY_COUNT = 1
const PLAYER_VOLUME_STORAGE_KEY = 'music_player_volume'
const PLAYER_SESSION_STORAGE_KEY = 'music_player_playback_session_v1'

type ResolvedSongPayload = SongResolvePayload | BatchResolveItemPayload

function applyResolvedSong(song: Song, payload?: ResolvedSongPayload | null): Song {
  if (!payload?.url) {
    return song
  }

  return {
    ...song,
    playUrl: payload.url,
    cacheHit: payload.cache_hit,
    resolvedBy: payload.resolved_by || undefined,
    fallbackUsed: payload.fallback_used,
    latencyMs: payload.latency_ms ?? undefined,
  }
}

function dedupeSongs(songs: Song[]) {
  const seen = new Set<string>()
  return songs.filter((song) => {
    if (!song?.id || seen.has(song.id)) {
      return false
    }
    seen.add(song.id)
    return true
  })
}

function sanitizeSong(song: Song): Song {
  const safeSong = { ...song }
  delete safeSong.playUrl
  delete safeSong.cacheHit
  delete safeSong.resolvedBy
  delete safeSong.fallbackUsed
  delete safeSong.latencyMs
  return safeSong
}

function sanitizeSongs(songs: Song[]) {
  return dedupeSongs(songs.filter((song) => song?.id).map(sanitizeSong))
}

function buildCurrentFirstQueue(
  targetSong: Song,
  candidateQueue: Song[],
  previousCurrentSong: Song | null,
) {
  const upcomingSongs = dedupeSongs(
    candidateQueue.filter(
      (song) => song.id !== targetSong.id && song.id !== previousCurrentSong?.id,
    ),
  )

  return [targetSong, ...upcomingSongs]
}

function reorderSongs(list: Song[], fromIndex: number, toIndex: number) {
  if (fromIndex === toIndex) {
    return list
  }

  const nextList = [...list]
  const [movedSong] = nextList.splice(fromIndex, 1)
  nextList.splice(toIndex, 0, movedSong)
  return nextList
}

function getStoredVolume() {
  const value = parseFloat(localStorage.getItem(PLAYER_VOLUME_STORAGE_KEY) || '0.5')
  return Number.isFinite(value) ? value : 0.5
}

function readPersistedSession(): PersistedPlaybackSession | null {
  const raw = localStorage.getItem(PLAYER_SESSION_STORAGE_KEY)
  if (!raw) {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PersistedPlaybackSession>
    if (!parsed || parsed.version !== 1) {
      return null
    }

    return {
      version: 1,
      currentSong: parsed.currentSong && parsed.currentSong.id ? sanitizeSong(parsed.currentSong) : null,
      playlist: sanitizeSongs(Array.isArray(parsed.playlist) ? parsed.playlist : []),
      currentIndex: typeof parsed.currentIndex === 'number' ? parsed.currentIndex : -1,
      currentTime: typeof parsed.currentTime === 'number' ? parsed.currentTime : 0,
      playbackHistory: sanitizeSongs(Array.isArray(parsed.playbackHistory) ? parsed.playbackHistory : []),
      forwardHistory: sanitizeSongs(Array.isArray(parsed.forwardHistory) ? parsed.forwardHistory : []),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    }
  } catch (error) {
    console.warn('Failed to parse persisted playback session', error)
    localStorage.removeItem(PLAYER_SESSION_STORAGE_KEY)
    return null
  }
}

export const usePlayerStore = create<PlayerState>((set, get) => {
  let lastPersistedSecond = -1

  const stopCurrentPlayback = () => {
    const { howl, _rafId } = get()
    if (_rafId !== null) {
      cancelAnimationFrame(_rafId)
      set({ _rafId: null })
    }
    if (howl) {
      howl.stop()
      howl.unload()
    }
  }

  const persistSession = (timeOverride?: number) => {
    const { currentSong, playlist, currentIndex, currentTime, playbackHistory, forwardHistory } = get()

    if (!currentSong && playlist.length === 0) {
      localStorage.removeItem(PLAYER_SESSION_STORAGE_KEY)
      lastPersistedSecond = -1
      return
    }

    const snapshot: PersistedPlaybackSession = {
      version: 1,
      currentSong: currentSong ? sanitizeSong(currentSong) : null,
      playlist: sanitizeSongs(playlist),
      currentIndex,
      currentTime: Math.max(0, timeOverride ?? currentTime),
      playbackHistory: sanitizeSongs(playbackHistory),
      forwardHistory: sanitizeSongs(forwardHistory),
      savedAt: new Date().toISOString(),
    }

    localStorage.setItem(PLAYER_SESSION_STORAGE_KEY, JSON.stringify(snapshot))
  }

  const setQueueState = (playlist: Song[]) => {
    set({
      playlist,
      currentIndex: playlist.length > 0 ? 0 : -1,
    })
  }

  const skipAfterFailure = () => {
    const { playlist } = get()
    if (playlist.length <= 1) {
      set({ isPlaying: false, howl: null, currentTime: 0, isLoadingUrl: false })
      persistSession(0)
      return
    }

    void get().playSong(playlist[1], { source: 'next' })
  }

  const startPlayback = async (
    song: Song,
    sessionId: number,
    retryCount: number,
    startTime = 0,
  ) => {
    stopCurrentPlayback()
    set({ retryCount, isLoadingUrl: !song.playUrl })

    let resolvedSong = song
    let url = song.playUrl
    if (!url) {
      try {
        const response = await resolveSong(song)
        if (get().playbackSessionId !== sessionId) {
          return
        }
        resolvedSong = applyResolvedSong(song, response)
        url = response.url || undefined
      } catch (error) {
        console.error('Failed to fetch play URL', error)
      } finally {
        if (get().playbackSessionId === sessionId) {
          set({ isLoadingUrl: false })
        }
      }
    } else {
      set({ isLoadingUrl: false })
    }

    if (get().playbackSessionId !== sessionId) {
      return
    }

    if (!url) {
      useToastStore.getState().showToast(`播放失败：${song.name}（无法获取播放链接）`, 'error')
      skipAfterFailure()
      return
    }

    let prefetchTriggered = false
    let startTimeApplied = false

    const howl = new Howl({
      src: [url],
      html5: true,
      volume: get().volume,
      onplay: () => {
        if (get().playbackSessionId !== sessionId) {
          return
        }

        if (!startTimeApplied && startTime > 0) {
          howl.seek(startTime)
          startTimeApplied = true
        }

        set({ isPlaying: true })
        persistSession(startTimeApplied ? startTime : 0)

        const updateTime = () => {
          const state = get()
          if (state.playbackSessionId !== sessionId || !state.howl || !state.isPlaying) {
            set({ _rafId: null })
            return
          }

          const nextCurrentTime = state.howl.seek() as number
          const duration = state.howl.duration() || 0
          set({ currentTime: nextCurrentTime })

          const nextPersistedSecond = Math.floor(nextCurrentTime)
          if (nextPersistedSecond !== lastPersistedSecond) {
            lastPersistedSecond = nextPersistedSecond
            persistSession(nextCurrentTime)
          }

          if (
            duration > 0 &&
            nextCurrentTime > duration * PREFETCH_THRESHOLD &&
            !state.isPrefetching &&
            !prefetchTriggered
          ) {
            prefetchTriggered = true
            void get().prefetchNextSong()
          }

          const rafId = requestAnimationFrame(updateTime)
          set({ _rafId: rafId })
        }

        const rafId = requestAnimationFrame(updateTime)
        set({ _rafId: rafId })
      },
      onpause: () => {
        const { _rafId } = get()
        if (_rafId !== null) {
          cancelAnimationFrame(_rafId)
          set({ _rafId: null })
        }
        set({ isPlaying: false })
        persistSession()
      },
      onstop: () => {
        const { _rafId } = get()
        if (_rafId !== null) {
          cancelAnimationFrame(_rafId)
          set({ _rafId: null })
        }
        set({ isPlaying: false })
        persistSession()
      },
      onend: () => {
        if (get().playbackSessionId === sessionId) {
          persistSession(0)
          get().nextSong()
        }
      },
      onloaderror: async () => {
        if (get().playbackSessionId !== sessionId) {
          return
        }

        if (retryCount >= MAX_RETRY_COUNT) {
          useToastStore.getState().showToast(`播放失败：${song.name}（多源解析均失败）`, 'error')
          skipAfterFailure()
          return
        }

        set({ retryCount: retryCount + 1, isLoadingUrl: true })

        try {
          const response = await resolveSong(resolvedSong, true)
          if (get().playbackSessionId !== sessionId) {
            return
          }

          const fallbackSong = applyResolvedSong(resolvedSong, response)
          if (fallbackSong.playUrl) {
            await startPlayback(fallbackSong, sessionId, retryCount + 1, startTime)
            return
          }

          useToastStore.getState().showToast(`播放失败：${song.name}（多源解析均失败）`, 'error')
          skipAfterFailure()
        } catch (error) {
          console.error('Fallback failed', error)
          useToastStore.getState().showToast(`播放失败：${song.name}（多源解析均失败）`, 'error')
          skipAfterFailure()
        } finally {
          if (get().playbackSessionId === sessionId) {
            set({ isLoadingUrl: false })
          }
        }
      },
    })

    howl.play()
    void usePersonalStore.getState().addHistory(resolvedSong)

    const nextPlaylist = [...get().playlist]
    if (nextPlaylist[0]?.id === resolvedSong.id) {
      nextPlaylist[0] = resolvedSong
    }

    set({
      currentSong: resolvedSong,
      howl,
      isPlaying: true,
      lyrics: '',
      currentTime: startTime,
      playlist: nextPlaylist,
      currentIndex: nextPlaylist.length > 0 ? 0 : -1,
      isPrefetching: false,
      retryCount,
    })

    persistSession(startTime)
    void get().fetchLyrics(resolvedSong.id)
  }

  return {
    currentSong: null,
    isPlaying: false,
    volume: getStoredVolume(),
    playlist: [],
    currentIndex: -1,
    playbackHistory: [],
    forwardHistory: [],
    howl: null,
    lyrics: '',
    currentTime: 0,
    isLoadingUrl: false,
    isPrefetching: false,
    retryCount: 0,
    playbackSessionId: 0,
    _rafId: null,

    playSong: async (song, options = {}) => {
      const source = options.source || 'direct'
      const { currentSong, playbackHistory, forwardHistory, playlist } = get()
      const baseQueue = options.queue || playlist
      const nextQueue = buildCurrentFirstQueue(song, baseQueue, options.queue ? null : currentSong)

      if (!options.preserveHistoryState && source !== 'prev') {
        set({
          playbackHistory:
            currentSong && currentSong.id !== song.id
              ? [...playbackHistory, currentSong]
              : playbackHistory,
          forwardHistory: source === 'direct' ? [] : forwardHistory,
        })
      }

      setQueueState(nextQueue)

      const sessionId = get().playbackSessionId + 1
      set({ playbackSessionId: sessionId, retryCount: 0 })
      await startPlayback(song, sessionId, 0, options.startTime ?? 0)
    },

    togglePlay: () => {
      const { howl, isPlaying, currentSong, currentTime, playlist } = get()

      if (!howl && currentSong) {
        void get().playSong(currentSong, {
          queue: playlist.length > 0 ? playlist : [currentSong],
          startTime: currentTime,
          preserveHistoryState: true,
        })
        return
      }

      if (!howl) {
        return
      }

      if (isPlaying) {
        howl.pause()
      } else {
        howl.play()
      }
    },

    nextSong: () => {
      const { currentSong, forwardHistory, playlist } = get()

      if (forwardHistory.length > 0) {
        const restoredSong = forwardHistory[forwardHistory.length - 1]
        set({
          forwardHistory: forwardHistory.slice(0, -1),
        })
        void get().playSong(restoredSong, { source: 'next' })
        return
      }

      if (playlist.length <= 1 || !currentSong) {
        return
      }

      const [, nextSong, ...remainingSongs] = playlist
      void get().playSong(nextSong, {
        source: 'next',
        queue: [nextSong, ...remainingSongs],
      })
    },

    prevSong: () => {
      const { currentSong, playbackHistory, forwardHistory, howl } = get()

      if (playbackHistory.length > 0) {
        const previousSong = playbackHistory[playbackHistory.length - 1]
        set({
          playbackHistory: playbackHistory.slice(0, -1),
          forwardHistory: currentSong ? [...forwardHistory, currentSong] : forwardHistory,
        })
        void get().playSong(previousSong, { source: 'prev' })
        return
      }

      if (!currentSong || !howl) {
        return
      }

      howl.seek(0)
      set({ currentTime: 0 })
      persistSession(0)
    },

    insertNext: (song) => {
      const { currentSong, playlist } = get()

      if (!currentSong) {
        setQueueState(buildCurrentFirstQueue(song, [], null))
        persistSession()
        useToastStore.getState().showToast(`已加入播放列表：${song.name}`)
        return
      }

      const upcomingSongs = dedupeSongs(playlist.slice(1).filter((item) => item.id !== song.id))
      const nextQueue = [currentSong, song, ...upcomingSongs]
      setQueueState(nextQueue)
      persistSession()
      useToastStore.getState().showToast(`已移动到下一首：${song.name}`)
    },

    appendToPlaylist: (songs) => {
      const dedupedSongs = dedupeSongs(songs)
      if (dedupedSongs.length === 0) {
        return
      }

      const { currentSong, playlist } = get()
      const baseQueue = currentSong
        ? [currentSong, ...playlist.filter((item) => item.id !== currentSong.id)]
        : playlist
      const nextQueue = dedupeSongs([...baseQueue, ...dedupedSongs])

      setQueueState(nextQueue)
      persistSession()
      useToastStore.getState().showToast(`已加入播放列表：${dedupedSongs.length} 首`)
    },

    updatePlaylist: (songs) => {
      const nextQueue = dedupeSongs(songs)
      setQueueState(nextQueue)
      persistSession()
      useToastStore.getState().showToast('已更新播放列表')
    },

    clearQueue: () => {
      const { currentSong } = get()
      const nextQueue = currentSong ? [currentSong] : []

      set({
        playlist: nextQueue,
        currentIndex: nextQueue.length > 0 ? 0 : -1,
        forwardHistory: [],
      })
      persistSession()
      useToastStore.getState().showToast(currentSong ? '已清空待播放列表' : '播放列表已清空')
    },

    moveQueueItem: (fromIndex, toIndex) => {
      const { playlist } = get()
      if (
        playlist.length <= 1 ||
        fromIndex <= 0 ||
        toIndex <= 0 ||
        fromIndex >= playlist.length ||
        toIndex >= playlist.length
      ) {
        return
      }

      setQueueState(reorderSongs(playlist, fromIndex, toIndex))
      persistSession()
    },

    pinQueueItem: (index) => {
      const { playlist } = get()
      if (playlist.length <= 1 || index <= 1 || index >= playlist.length) {
        return
      }

      const songToPin = playlist[index]
      setQueueState(reorderSongs(playlist, index, 1))
      persistSession()
      useToastStore.getState().showToast(`已移动到下一首：${songToPin.name}`)
    },

    fetchLyrics: async (id) => {
      try {
        const response = await api.get<{ lyric: string | null }>('/song/lyric', {
          params: { id },
        })
        set({ lyrics: response.data.lyric || '' })
      } catch (error) {
        console.error('Failed to fetch lyrics', error)
      }
    },

    setCurrentTime: (time) => {
      const { howl } = get()
      if (howl) {
        howl.seek(time)
      }
      set({ currentTime: time })
      persistSession(time)
    },

    setVolume: (volume) => {
      const { howl } = get()
      if (howl) {
        howl.volume(volume)
      }
      localStorage.setItem(PLAYER_VOLUME_STORAGE_KEY, String(volume))
      set({ volume })
    },

    prefetchNextSong: async () => {
      const { playlist, isPrefetching, forwardHistory } = get()
      if (isPrefetching || playlist.length <= 1 || forwardHistory.length > 0) {
        return
      }

      const nextSong = playlist[1]
      if (!nextSong || nextSong.playUrl) {
        return
      }

      set({ isPrefetching: true })

      try {
        const [resolvedItem] = await resolveSongsBatch([nextSong])
        if (!resolvedItem?.url) {
          return
        }

        const updatedPlaylist = [...get().playlist]
        if (updatedPlaylist[1]) {
          updatedPlaylist[1] = applyResolvedSong(updatedPlaylist[1], resolvedItem)
          set({ playlist: updatedPlaylist })
        }
      } catch (error) {
        console.warn('Prefetch failed (non-critical)', error)
      } finally {
        set({ isPrefetching: false })
      }
    },

    restoreSession: () => {
      const snapshot = readPersistedSession()
      if (!snapshot || !snapshot.currentSong) {
        return false
      }

      const normalizedPlaylist = buildCurrentFirstQueue(snapshot.currentSong, snapshot.playlist, null)
      if (normalizedPlaylist.length === 0) {
        return false
      }

      set({
        currentSong: snapshot.currentSong,
        isPlaying: false,
        playlist: normalizedPlaylist,
        currentIndex: 0,
        playbackHistory: snapshot.playbackHistory,
        forwardHistory: snapshot.forwardHistory,
        howl: null,
        lyrics: '',
        currentTime: snapshot.currentTime,
        isLoadingUrl: false,
        isPrefetching: false,
        retryCount: 0,
        playbackSessionId: 0,
        _rafId: null,
      })
      persistSession(snapshot.currentTime)
      return true
    },
  }
})
