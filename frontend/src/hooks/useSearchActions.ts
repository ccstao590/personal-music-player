import { type FormEvent, useCallback, useRef, useState } from 'react'

import api, { resolveSongsBatch } from '../lib/api'
import type { Song } from '../types/music'

interface UseSearchActionsOptions {
  addSearchHistory: (query: string) => Promise<void>
  onActivateSearch: () => void
  onClearSearchView: () => void
}

export function useSearchActions({
  addSearchHistory,
  onActivateSearch,
  onClearSearchView,
}: UseSearchActionsOptions) {
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Song[]>([])
  const [searchOffset, setSearchOffset] = useState(0)
  const [hasMoreSearch, setHasMoreSearch] = useState(true)
  const [isSearching, setIsSearching] = useState(false)
  const latestSearchRequestRef = useRef(0)

  const prewarmSearchResults = useCallback(async (songs: Song[], requestId: number) => {
    const candidates = songs.filter((song) => !song.playUrl).slice(0, 5)
    if (candidates.length === 0 || latestSearchRequestRef.current !== requestId) {
      return
    }

    try {
      await resolveSongsBatch(candidates)
    } catch (error) {
      console.warn('Search prewarm failed (non-critical)', error)
    }
  }, [])

  const runSearch = useCallback(
    async (queryOverride?: string) => {
      const query = (queryOverride ?? searchQuery).trim()
      if (!query) {
        return
      }

      const requestId = latestSearchRequestRef.current + 1
      latestSearchRequestRef.current = requestId

      if (queryOverride) {
        setSearchQuery(query)
      }

      onActivateSearch()
      setIsSearching(true)
      setSearchOffset(0)

      try {
        await addSearchHistory(query)
        const response = await api.get<Song[]>('/search', {
          params: { keywords: query, offset: 0 },
        })
        const results = response.data || []
        setSearchResults(results)
        setHasMoreSearch(results.length >= 30)
        setSearchOffset(results.length)
        void prewarmSearchResults(results, requestId)
      } catch (error) {
        console.error('Search failed', error)
      } finally {
        setIsSearching(false)
      }
    },
    [addSearchHistory, onActivateSearch, prewarmSearchResults, searchQuery],
  )

  const handleSearchSubmit = useCallback(
    async (event?: FormEvent) => {
      if (event) {
        event.preventDefault()
      }
      await runSearch()
    },
    [runSearch],
  )

  const runQuickSearch = useCallback(
    async (query: string) => {
      await runSearch(query)
    },
    [runSearch],
  )

  const loadMoreSearch = useCallback(async () => {
    if (isSearching || !hasMoreSearch || !searchQuery.trim()) {
      return
    }

    setIsSearching(true)
    try {
      const response = await api.get<Song[]>('/search', {
        params: { keywords: searchQuery, offset: searchOffset },
      })
      const newSongs = response.data || []
      setSearchResults((current) => [...current, ...newSongs])
      setHasMoreSearch(newSongs.length >= 30)
      setSearchOffset((current) => current + newSongs.length)
      void prewarmSearchResults(newSongs, latestSearchRequestRef.current)
    } catch (error) {
      console.error('Load more search failed', error)
    } finally {
      setIsSearching(false)
    }
  }, [hasMoreSearch, isSearching, prewarmSearchResults, searchOffset, searchQuery])

  const clearSearch = useCallback(() => {
    setSearchQuery('')
    setSearchResults([])
    setSearchOffset(0)
    setHasMoreSearch(true)
    setIsSearching(false)
    onClearSearchView()
  }, [onClearSearchView])

  return {
    searchQuery,
    setSearchQuery,
    searchResults,
    hasMoreSearch,
    isSearching,
    handleSearchSubmit,
    runQuickSearch,
    loadMoreSearch,
    clearSearch,
  }
}
