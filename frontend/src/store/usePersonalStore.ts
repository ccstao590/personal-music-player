import FingerprintJS from '@fingerprintjs/fingerprintjs'
import { create } from 'zustand'

import api from '../lib/api'
import type {
  DailyRecommendationPayload,
  FavoriteItem,
  HistoryItem,
  HotSearchItem,
  Song,
} from '../types/music'
import { useToastStore } from './useToastStore'

interface FetchFavoritesParams {
  page?: number
  tag?: string | null
  query?: string
  append?: boolean
}

interface PersonalState {
  favorites: FavoriteItem[]
  history: HistoryItem[]
  dailyRecommendations: Song[]
  recommendationDate: string
  recommendationBatch: number
  recommendationGeneratedAt: string | null
  recommendationSourceSummary: string[]
  isLoadingRecommendations: boolean
  recommendationError: string | null
  tags: string[]
  activeTag: string | null
  machineId: string
  favoritePage: number
  hasMoreFavorites: boolean
  favoriteSearchQuery: string
  totalFavorites: number
  searchHistory: string[]
  hotSearches: HotSearchItem[]

  init: () => Promise<void>
  fetchTags: () => Promise<void>
  fetchRecommendations: (refresh?: boolean) => Promise<void>
  refreshRecommendations: () => Promise<void>
  fetchFavorites: (params?: FetchFavoritesParams) => Promise<void>
  fetchAllFavoriteSongs: () => Promise<Song[]>
  fetchHistory: () => Promise<void>
  addFavorite: (song: Song) => Promise<boolean>
  removeFavorite: (songId: string) => Promise<boolean>
  syncFavoriteTags: (songId: string, tags: string[]) => Promise<boolean>
  addHistory: (song: Song) => Promise<void>
  deleteHistorySong: (songId: string) => Promise<void>
  clearHistory: () => Promise<void>
  setActiveTag: (tag: string | null) => void
  setFavoriteSearchQuery: (query: string) => void
  addGlobalTag: (tag: string) => Promise<boolean>
  deleteTag: (tag: string) => Promise<void>
  clearActiveTag: () => void
  fetchSearchHistory: () => Promise<void>
  addSearchHistory: (query: string) => Promise<void>
  clearSearchHistory: () => Promise<void>
  fetchHotSearches: () => Promise<void>
}

function matchesSongQuery(song: Song, query: string): boolean {
  if (!query.trim()) {
    return true
  }

  const normalizedQuery = query.toLowerCase()
  return (
    song.name.toLowerCase().includes(normalizedQuery) ||
    song.artist.toLowerCase().includes(normalizedQuery)
  )
}

async function getDeviceFingerprint(): Promise<string> {
  try {
    const fp = await FingerprintJS.load()
    const result = await fp.get()
    return `fp-${result.visitorId}`
  } catch (error) {
    console.warn('FingerprintJS failed, falling back to stored ID', error)
    let fallbackId = localStorage.getItem('music_player_machine_id')
    if (!fallbackId) {
      fallbackId = `m-${Math.random().toString(36).slice(2, 11)}`
      localStorage.setItem('music_player_machine_id', fallbackId)
    }
    return fallbackId
  }
}

function buildOptimisticHistoryItem(song: Song): HistoryItem {
  return {
    id: `local-${song.id}-${Date.now()}`,
    song_id: song.id,
    song_metadata: song,
    source: song.source,
    played_at: new Date().toISOString(),
  }
}

function normalizeTags(tags: string[]) {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)))
}

let initPromise: Promise<void> | null = null
let hasInitialized = false

export const usePersonalStore = create<PersonalState>((set, get) => ({
  favorites: [],
  history: [],
  dailyRecommendations: [],
  recommendationDate: '',
  recommendationBatch: 0,
  recommendationGeneratedAt: null,
  recommendationSourceSummary: [],
  isLoadingRecommendations: false,
  recommendationError: null,
  tags: [],
  activeTag: null,
  machineId: '',
  favoritePage: 1,
  hasMoreFavorites: true,
  favoriteSearchQuery: '',
  totalFavorites: 0,
  searchHistory: [],
  hotSearches: [],

  init: async () => {
    if (hasInitialized) {
      return
    }

    if (initPromise) {
      return initPromise
    }

    initPromise = (async () => {
      const machineId = await getDeviceFingerprint()
      localStorage.setItem('music_player_machine_id', machineId)
      set({ machineId })

      await Promise.all([
        get().fetchHistory(),
        get().fetchFavorites({ page: 1, append: false }),
        get().fetchTags(),
        get().fetchRecommendations(),
        get().fetchSearchHistory(),
        get().fetchHotSearches(),
      ])

      hasInitialized = true
    })()

    try {
      await initPromise
    } finally {
      initPromise = null
    }
  },

  fetchTags: async () => {
    const { machineId } = get()
    try {
      const response = await api.get<{ tags: string[] }>('/tags/list', {
        params: { machine_id: machineId },
      })
      set({ tags: response.data.tags || [] })
    } catch (error) {
      console.error('Failed to fetch tags', error)
    }
  },

  fetchFavorites: async ({
    page = 1,
    tag = get().activeTag,
    query = get().favoriteSearchQuery,
    append = false,
  } = {}) => {
    const { machineId, favorites } = get()
    const pageSize = 20

    try {
      const response = await api.get<{ items: FavoriteItem[]; total: number }>('/favorites/list', {
        params: {
          machine_id: machineId,
          page,
          page_size: pageSize,
          tag: tag || undefined,
          query: query || undefined,
        },
      })

      const newItems = (response.data.items || []).map((item) => ({
        ...item,
        tags: item.tags || [],
      }))
      const total = response.data.total || 0
      const mergedFavorites = append ? [...favorites, ...newItems] : newItems

      set({
        favorites: mergedFavorites,
        totalFavorites: total,
        hasMoreFavorites: mergedFavorites.length < total,
        favoritePage: page,
      })
    } catch (error) {
      console.error('Failed to fetch favorites', error)
    }
  },

  fetchAllFavoriteSongs: async () => {
    const { machineId } = get()
    const pageSize = 100
    const collectedSongs: Song[] = []
    let page = 1
    let total = Number.POSITIVE_INFINITY

    try {
      while (collectedSongs.length < total) {
        const response = await api.get<{ items: FavoriteItem[]; total: number }>('/favorites/list', {
          params: {
            machine_id: machineId,
            page,
            page_size: pageSize,
          },
        })

        const items = response.data.items || []
        total = response.data.total || 0

        for (const item of items) {
          if (item.song_metadata?.id) {
            collectedSongs.push(item.song_metadata)
          }
        }

        if (items.length === 0 || collectedSongs.length >= total) {
          break
        }

        page += 1
      }

      return Array.from(new Map(collectedSongs.map((song) => [song.id, song])).values())
    } catch (error) {
      console.error('Failed to fetch all favorite songs', error)
      throw error
    }
  },

  fetchRecommendations: async (refresh = false) => {
    const { machineId } = get()
    set({
      isLoadingRecommendations: true,
      recommendationError: null,
    })
    try {
      const response = await api.get<DailyRecommendationPayload>('/recommendations/daily', {
        params: {
          machine_id: machineId,
          refresh: refresh || undefined,
        },
      })
      set({
        dailyRecommendations: response.data.songs || [],
        recommendationDate: response.data.date || '',
        recommendationBatch: response.data.batch || 0,
        recommendationGeneratedAt: response.data.generated_at || null,
        recommendationSourceSummary: response.data.source_summary || [],
        isLoadingRecommendations: false,
        recommendationError: null,
      })
      if (refresh) {
        useToastStore.getState().showToast('已换一批今日推荐')
      }
    } catch (error) {
      set({
        isLoadingRecommendations: false,
        recommendationError: '每日推荐加载失败，请稍后重试',
      })
      console.error('Failed to fetch recommendations', error)
    }
  },

  refreshRecommendations: async () => {
    await get().fetchRecommendations(true)
  },

  fetchHistory: async () => {
    const { machineId } = get()
    try {
      const { data } = await api.get<HistoryItem[]>('/history/list', {
        params: { machine_id: machineId },
      })
      set({ history: data || [] })
    } catch (error) {
      console.error('Failed to fetch history', error)
    }
  },

  addFavorite: async (song) => {
    const { machineId, favorites, totalFavorites, activeTag, favoriteSearchQuery } = get()
    const alreadyFavorite = favorites.some((favorite) => favorite.song_metadata.id === song.id)
    if (alreadyFavorite) {
      return true
    }

    const optimisticFavorite: FavoriteItem = {
      song_id: song.id,
      song_metadata: song,
      source: song.source,
      tags: [],
    }

    const previousState = {
      favorites,
      totalFavorites,
      hasMoreFavorites: get().hasMoreFavorites,
    }

    const nextFavorites =
      !activeTag && matchesSongQuery(song, favoriteSearchQuery)
        ? [optimisticFavorite, ...favorites]
        : favorites
    const nextTotal = totalFavorites + 1

    set({
      favorites: nextFavorites,
      totalFavorites: nextTotal,
      hasMoreFavorites: nextFavorites.length < nextTotal,
    })

    try {
      await api.post('/favorites/add', { machine_id: machineId, song })
      await get().fetchFavorites({ page: 1, append: false })
      return true
    } catch (error) {
      set(previousState)
      useToastStore.getState().showToast('收藏失败，请重试', 'error')
      console.error('Add favorite failed', error)
      return false
    }
  },

  removeFavorite: async (songId) => {
    const { machineId, favorites, totalFavorites } = get()
    const previousState = {
      favorites,
      totalFavorites,
      hasMoreFavorites: get().hasMoreFavorites,
    }
    const nextFavorites = favorites.filter((favorite) => favorite.song_metadata.id !== songId)
    const nextTotal = Math.max(0, totalFavorites - 1)

    set({
      favorites: nextFavorites,
      totalFavorites: nextTotal,
      hasMoreFavorites: nextFavorites.length < nextTotal,
    })

    try {
      await api.post('/favorites/remove', { machine_id: machineId, song_id: songId })
      await get().fetchFavorites({ page: 1, append: false })
      useToastStore.getState().showToast('已取消收藏')
      return true
    } catch (error) {
      set(previousState)
      useToastStore.getState().showToast('取消收藏失败，请重试', 'error')
      console.error('Remove favorite failed', error)
      return false
    }
  },

  syncFavoriteTags: async (songId, tags) => {
    const { machineId, favorites } = get()
    const normalizedTags = normalizeTags(tags)
    const previousFavorites = favorites

    set({
      favorites: favorites.map((favorite) => {
        if (favorite.song_metadata.id !== songId) {
          return favorite
        }
        return {
          ...favorite,
          tags: normalizedTags,
        }
      }),
    })

    try {
      const response = await api.post<{ tags: string[] }>('/tags/sync', {
        machine_id: machineId,
        song_id: songId,
        tags: normalizedTags,
      })
      const syncedTags = normalizeTags(response.data.tags || normalizedTags)
      set({
        favorites: get().favorites.map((favorite) => {
          if (favorite.song_metadata.id !== songId) {
            return favorite
          }
          return { ...favorite, tags: syncedTags }
        }),
      })
      await get().fetchTags()
      await get().fetchFavorites({ page: 1, append: false })
      return true
    } catch (error) {
      set({ favorites: previousFavorites })
      useToastStore.getState().showToast('保存标签失败，请重试', 'error')
      console.error('Sync favorite tags failed', error)
      return false
    }
  },

  addHistory: async (song) => {
    const { machineId, history } = get()
    const optimisticHistory = [
      buildOptimisticHistoryItem(song),
      ...history.filter((item) => item.song_id !== song.id && item.song_metadata.id !== song.id),
    ].slice(0, 50)

    set({ history: optimisticHistory })

    try {
      await api.post('/history/add', { machine_id: machineId, song })
      await get().fetchHistory()
    } catch (error) {
      console.error('Add history failed', error)
    }
  },

  deleteHistorySong: async (songId) => {
    const { machineId, history } = get()
    const previousHistory = history
    const nextHistory = history.filter((item) => item.song_id !== songId && item.song_metadata.id !== songId)

    set({ history: nextHistory })

    try {
      await api.post('/history/delete', { machine_id: machineId, song_id: songId })
      useToastStore.getState().showToast('已从最近播放移除')
    } catch (error) {
      set({ history: previousHistory })
      useToastStore.getState().showToast('删除失败，请重试', 'error')
      console.error('Delete history failed', error)
    }
  },

  clearHistory: async () => {
    const { machineId, history } = get()
    if (history.length === 0) {
      return
    }

    const previousHistory = history
    set({ history: [] })

    try {
      await api.post('/history/clear', { machine_id: machineId })
      useToastStore.getState().showToast('最近播放已清空')
    } catch (error) {
      set({ history: previousHistory })
      useToastStore.getState().showToast('清空失败，请重试', 'error')
      console.error('Clear history failed', error)
    }
  },

  setActiveTag: (tag) => {
    set({ activeTag: tag, favoritePage: 1 })
    void get().fetchFavorites({ page: 1, tag, append: false })
  },

  setFavoriteSearchQuery: (query) => {
    set({ favoriteSearchQuery: query, favoritePage: 1 })
    void get().fetchFavorites({ page: 1, query, append: false })
  },

  addGlobalTag: async (tag) => {
    const normalizedTag = tag.trim()
    if (!normalizedTag) {
      return false
    }

    const { machineId, tags } = get()
    if (tags.includes(normalizedTag)) {
      return true
    }

    try {
      await api.post<{ status: string; tag: string }>('/tags/create', {
        machine_id: machineId,
        tag: normalizedTag,
      })
      await get().fetchTags()
      useToastStore.getState().showToast('标签已创建')
      return true
    } catch (error) {
      useToastStore.getState().showToast('创建标签失败，请重试', 'error')
      console.error('Create tag failed', error)
      return false
    }
  },

  deleteTag: async (tag) => {
    const { machineId, tags, favorites, activeTag, favoriteSearchQuery } = get()
    const previousState = {
      tags,
      favorites,
      activeTag,
    }
    const wasActive = activeTag === tag

    set({
      tags: tags.filter((item) => item !== tag),
      favorites: favorites.map((favorite) => ({
        ...favorite,
        tags: (favorite.tags || []).filter((item) => item !== tag),
      })),
      activeTag: wasActive ? null : activeTag,
    })

    try {
      await api.post('/tags/delete', { machine_id: machineId, tag })
      await get().fetchTags()
      useToastStore.getState().showToast('标签已删除')
      if (wasActive) {
        await get().fetchFavorites({ page: 1, tag: null, query: favoriteSearchQuery, append: false })
      } else {
        await get().fetchFavorites({ page: 1, append: false })
      }
    } catch (error) {
      set(previousState)
      useToastStore.getState().showToast('删除标签失败，请重试', 'error')
      console.error('Delete tag failed', error)
    }
  },

  clearActiveTag: () => set({ activeTag: null }),

  fetchSearchHistory: async () => {
    const { machineId } = get()
    try {
      const response = await api.get<string[]>('/search/history/list', {
        params: { machine_id: machineId },
      })
      set({ searchHistory: response.data || [] })
    } catch (error) {
      console.error('Failed to fetch search history', error)
    }
  },

  addSearchHistory: async (query) => {
    const { machineId, searchHistory } = get()
    if (!query.trim()) {
      return
    }

    try {
      await api.post('/search/history/add', { machine_id: machineId, query })
      const nextHistory = [query, ...searchHistory.filter((item) => item !== query)].slice(0, 20)
      set({ searchHistory: nextHistory })
    } catch (error) {
      console.error('Failed to add search history', error)
    }
  },

  clearSearchHistory: async () => {
    const { machineId, searchHistory } = get()
    try {
      await api.post('/search/history/clear', { machine_id: machineId })
      set({ searchHistory: [] })
      if (searchHistory.length > 0) {
        useToastStore.getState().showToast('搜索历史已清空')
      }
    } catch (error) {
      useToastStore.getState().showToast('清空搜索历史失败，请重试', 'error')
      console.error('Failed to clear search history', error)
    }
  },

  fetchHotSearches: async () => {
    try {
      const response = await api.get<HotSearchItem[]>('/search/hot')
      set({ hotSearches: response.data || [] })
    } catch (error) {
      console.error('Failed to fetch hot searches', error)
    }
  },
}))
