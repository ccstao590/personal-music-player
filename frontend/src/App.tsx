import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Search, X } from 'lucide-react'

import { DesktopLyrics } from './components/DesktopLyrics'
import { LibraryView } from './components/app/LibraryView'
import { PlayerBar } from './components/app/PlayerBar'
import { QueueDrawer } from './components/app/QueueDrawer'
import { SearchView } from './components/app/SearchView'
import { Sidebar } from './components/app/Sidebar'
import { FavoriteDialog } from './components/music/FavoriteDialog'
import { LyricsOverlay } from './components/LyricsOverlay'
import { useSearchActions } from './hooks/useSearchActions'
import { usePersonalStore } from './store/usePersonalStore'
import { usePlayerStore } from './store/usePlayerStore'
import { useToastStore } from './store/useToastStore'
import type { AppView, Song } from './types/music'

const EMPTY_TAGS: string[] = []

interface QueueDrawerContainerProps {
  open: boolean
  onClose: () => void
}

function QueueDrawerContainer({ open, onClose }: QueueDrawerContainerProps) {
  const playlist = usePlayerStore((state) => state.playlist)
  const currentSong = usePlayerStore((state) => state.currentSong)
  const currentIndex = usePlayerStore((state) => state.currentIndex)
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const playSong = usePlayerStore((state) => state.playSong)
  const clearQueue = usePlayerStore((state) => state.clearQueue)
  const moveQueueItem = usePlayerStore((state) => state.moveQueueItem)
  const pinQueueItem = usePlayerStore((state) => state.pinQueueItem)

  return (
    <QueueDrawer
      open={open}
      playlist={playlist}
      currentSong={currentSong}
      currentIndex={currentIndex}
      isPlaying={isPlaying}
      onClose={onClose}
      onClearQueue={clearQueue}
      onPlaySong={(song) => void playSong(song)}
      onMoveQueueItem={moveQueueItem}
      onPinQueueItem={pinQueueItem}
    />
  )
}

function LoadingOverlay() {
  const isLoadingUrl = usePlayerStore((state) => state.isLoadingUrl)

  return (
    <AnimatePresence>
      {isLoadingUrl ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/10 backdrop-blur-sm"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-white/60 bg-white/80 px-6 py-4 shadow-2xl backdrop-blur-xl">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            <p className="text-sm font-medium text-brand">解析中...</p>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

interface PlayerChromeProps {
  showLyrics: boolean
  showDesktopLyrics: boolean
  showQueue: boolean
  onToggleLyrics: () => void
  onToggleDesktopLyrics: () => void
  onToggleQueue: () => void
  onCloseLyrics: () => void
  onCloseDesktopLyrics: () => void
}

function PlayerChrome({
  showLyrics,
  showDesktopLyrics,
  showQueue,
  onToggleLyrics,
  onToggleDesktopLyrics,
  onToggleQueue,
  onCloseLyrics,
  onCloseDesktopLyrics,
}: PlayerChromeProps) {
  const currentSong = usePlayerStore((state) => state.currentSong)
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const currentTime = usePlayerStore((state) => state.currentTime)
  const volume = usePlayerStore((state) => state.volume)
  const howl = usePlayerStore((state) => state.howl)
  const lyrics = usePlayerStore((state) => state.lyrics)
  const prevSong = usePlayerStore((state) => state.prevSong)
  const togglePlay = usePlayerStore((state) => state.togglePlay)
  const nextSong = usePlayerStore((state) => state.nextSong)
  const setCurrentTime = usePlayerStore((state) => state.setCurrentTime)
  const setVolume = usePlayerStore((state) => state.setVolume)

  const duration = howl?.duration() || 0

  return (
    <>
      <PlayerBar
        currentSong={currentSong}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        showLyrics={showLyrics}
        showDesktopLyrics={showDesktopLyrics}
        showQueue={showQueue}
        onPrevSong={prevSong}
        onTogglePlay={togglePlay}
        onNextSong={nextSong}
        onSetCurrentTime={setCurrentTime}
        onSetVolume={setVolume}
        onToggleLyrics={onToggleLyrics}
        onToggleDesktopLyrics={onToggleDesktopLyrics}
        onToggleQueue={onToggleQueue}
        onOpenLyrics={onToggleLyrics}
      />

      <AnimatePresence>
        {showLyrics && currentSong ? (
          <LyricsOverlay lyricStr={lyrics} currentTime={currentTime} onClose={onCloseLyrics} />
        ) : null}
      </AnimatePresence>

      {showDesktopLyrics && currentSong ? (
        <DesktopLyrics
          lyricStr={lyrics}
          currentTime={currentTime}
          onClose={onCloseDesktopLyrics}
        />
      ) : null}
    </>
  )
}

function App() {
  const playSong = usePlayerStore((state) => state.playSong)
  const restoreSession = usePlayerStore((state) => state.restoreSession)
  const togglePlay = usePlayerStore((state) => state.togglePlay)
  const nextSong = usePlayerStore((state) => state.nextSong)
  const prevSong = usePlayerStore((state) => state.prevSong)
  const updatePlaylist = usePlayerStore((state) => state.updatePlaylist)
  const appendToPlaylist = usePlayerStore((state) => state.appendToPlaylist)
  const volume = usePlayerStore((state) => state.volume)
  const setVolume = usePlayerStore((state) => state.setVolume)

  const dailyRecommendations = usePersonalStore((state) => state.dailyRecommendations)
  const recommendationDate = usePersonalStore((state) => state.recommendationDate)
  const recommendationBatch = usePersonalStore((state) => state.recommendationBatch)
  const recommendationGeneratedAt = usePersonalStore((state) => state.recommendationGeneratedAt)
  const isLoadingRecommendations = usePersonalStore((state) => state.isLoadingRecommendations)
  const recommendationError = usePersonalStore((state) => state.recommendationError)
  const history = usePersonalStore((state) => state.history)
  const favorites = usePersonalStore((state) => state.favorites)
  const totalFavorites = usePersonalStore((state) => state.totalFavorites)
  const tags = usePersonalStore((state) => state.tags)
  const activeTag = usePersonalStore((state) => state.activeTag)
  const setActiveTag = usePersonalStore((state) => state.setActiveTag)
  const machineId = usePersonalStore((state) => state.machineId)
  const init = usePersonalStore((state) => state.init)
  const addGlobalTag = usePersonalStore((state) => state.addGlobalTag)
  const deleteTag = usePersonalStore((state) => state.deleteTag)
  const clearActiveTag = usePersonalStore((state) => state.clearActiveTag)
  const favoritePage = usePersonalStore((state) => state.favoritePage)
  const hasMoreFavorites = usePersonalStore((state) => state.hasMoreFavorites)
  const favoriteSearchQuery = usePersonalStore((state) => state.favoriteSearchQuery)
  const setFavoriteSearchQuery = usePersonalStore((state) => state.setFavoriteSearchQuery)
  const fetchFavorites = usePersonalStore((state) => state.fetchFavorites)
  const fetchAllFavoriteSongs = usePersonalStore((state) => state.fetchAllFavoriteSongs)
  const addSearchHistory = usePersonalStore((state) => state.addSearchHistory)
  const hotSearches = usePersonalStore((state) => state.hotSearches)
  const searchHistory = usePersonalStore((state) => state.searchHistory)
  const clearSearchHistory = usePersonalStore((state) => state.clearSearchHistory)
  const refreshRecommendations = usePersonalStore((state) => state.refreshRecommendations)
  const deleteHistorySong = usePersonalStore((state) => state.deleteHistorySong)
  const clearHistory = usePersonalStore((state) => state.clearHistory)
  const addFavorite = usePersonalStore((state) => state.addFavorite)
  const removeFavorite = usePersonalStore((state) => state.removeFavorite)
  const syncFavoriteTags = usePersonalStore((state) => state.syncFavoriteTags)
  const { toasts } = useToastStore()

  const [showLyrics, setShowLyrics] = useState(false)
  const [showQueue, setShowQueue] = useState(false)
  const [activeView, setActiveView] = useState<AppView>('home')
  const [localFavSearch, setLocalFavSearch] = useState('')
  const [showDesktopLyrics, setShowDesktopLyrics] = useState(false)
  const [favoriteDialogSong, setFavoriteDialogSong] = useState<Song | null>(null)
  const [isLoadingAllFavorites, setIsLoadingAllFavorites] = useState(false)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const favoriteRecord = favoriteDialogSong
    ? favorites.find((favorite) => favorite.song_metadata.id === favoriteDialogSong.id)
    : null

  const {
    searchQuery,
    setSearchQuery,
    searchResults,
    hasMoreSearch,
    isSearching,
    handleSearchSubmit,
    runQuickSearch,
    loadMoreSearch,
    clearSearch,
  } = useSearchActions({
    addSearchHistory,
    onActivateSearch: () => setActiveView('search'),
    onClearSearchView: () => setActiveView((current) => (current === 'search' ? 'home' : current)),
  })

  const handleFavSearchChange = useCallback(
    (value: string) => {
      setLocalFavSearch(value)
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
      debounceTimerRef.current = setTimeout(() => {
        setFavoriteSearchQuery(value)
      }, 300)
    },
    [setFavoriteSearchQuery],
  )

  useEffect(() => {
    let mounted = true

    void (async () => {
      await init()
      if (!mounted) {
        return
      }

      if (restoreSession()) {
        useToastStore.getState().showToast('已恢复上次播放会话')
      }
    })()

    return () => {
      mounted = false
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [init, restoreSession])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      const tagName = target?.tagName
      if (tagName === 'INPUT' || tagName === 'TEXTAREA') {
        return
      }

      switch (event.code) {
        case 'Space':
          event.preventDefault()
          togglePlay()
          break
        case 'ArrowRight':
          event.preventDefault()
          nextSong()
          break
        case 'ArrowLeft':
          event.preventDefault()
          prevSong()
          break
        case 'ArrowUp':
          event.preventDefault()
          setVolume(Math.min(1, volume + 0.05))
          break
        case 'ArrowDown':
          event.preventDefault()
          setVolume(Math.max(0, volume - 0.05))
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [togglePlay, nextSong, prevSong, volume, setVolume])

  const switchView = useCallback(
    (view: Exclude<AppView, 'search'>) => {
      clearSearch()
      setActiveView(view)
    },
    [clearSearch],
  )

  const handleSelectTag = useCallback(
    (tag: string | null) => {
      setActiveTag(tag)
      switchView('favorites')
    },
    [setActiveTag, switchView],
  )

  const handlePlayAll = useCallback(
    (songs: Song[]) => {
      updatePlaylist(songs)
      if (songs.length > 0) {
        void playSong(songs[0], { queue: songs })
      }
    },
    [playSong, updatePlaylist],
  )

  const loadAllFavoriteSongs = useCallback(async () => {
    setIsLoadingAllFavorites(true)
    try {
      return await fetchAllFavoriteSongs()
    } finally {
      setIsLoadingAllFavorites(false)
    }
  }, [fetchAllFavoriteSongs])

  const handlePlayFavoriteSong = useCallback(
    async (song: Song) => {
      try {
        const favoriteSongs = await loadAllFavoriteSongs()
        const queue = favoriteSongs.length > 0 ? favoriteSongs : [song]
        await playSong(song, { queue })
      } catch (error) {
        console.error('Failed to build favorite playback queue', error)
        useToastStore.getState().showToast('加载收藏播放列表失败，请重试', 'error')
      }
    },
    [loadAllFavoriteSongs, playSong],
  )

  const handlePlayAllFavorites = useCallback(async () => {
    try {
      const favoriteSongs = await loadAllFavoriteSongs()
      if (favoriteSongs.length === 0) {
        return
      }

      updatePlaylist(favoriteSongs)
      await playSong(favoriteSongs[0], { queue: favoriteSongs })
    } catch (error) {
      console.error('Failed to play all favorites', error)
      useToastStore.getState().showToast('播放全部收藏失败，请重试', 'error')
    }
  }, [loadAllFavoriteSongs, playSong, updatePlaylist])

  const handleAppendFavoritesToQueue = useCallback(async () => {
    try {
      const favoriteSongs = await loadAllFavoriteSongs()
      appendToPlaylist(favoriteSongs)
    } catch (error) {
      console.error('Failed to append favorite songs to queue', error)
      useToastStore.getState().showToast('加入播放列表失败，请重试', 'error')
    }
  }, [appendToPlaylist, loadAllFavoriteSongs])

  const handleOpenFavoriteDialog = useCallback((song: Song) => {
    setFavoriteDialogSong(song)
  }, [])

  const handleCloseFavoriteDialog = useCallback(() => {
    setFavoriteDialogSong(null)
  }, [])

  const handleConfirmFavorite = useCallback(
    async (selectedTags: string[]) => {
      if (!favoriteDialogSong) {
        return false
      }

      const isFavorite = favorites.some(
        (favorite) => favorite.song_metadata.id === favoriteDialogSong.id,
      )
      let success = true

      if (!isFavorite) {
        success = await addFavorite(favoriteDialogSong)
      }

      if (!success) {
        return false
      }

      const tagSaved = await syncFavoriteTags(favoriteDialogSong.id, selectedTags)
      if (tagSaved) {
        useToastStore
          .getState()
          .showToast(isFavorite ? '收藏标签已更新' : '已加入收藏')
      }
      return tagSaved
    },
    [addFavorite, favoriteDialogSong, favorites, syncFavoriteTags],
  )

  const handleRemoveFavorite = useCallback(async () => {
    if (!favoriteDialogSong) {
      return false
    }
    return await removeFavorite(favoriteDialogSong.id)
  }, [favoriteDialogSong, removeFavorite])

  return (
    <div className="ambient-bg flex h-screen select-none overflow-hidden font-sans text-slate-800">
      <div className="pointer-events-none fixed left-1/2 top-4 z-[100] flex -translate-x-1/2 flex-col gap-2">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -20, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="flex items-center gap-2 rounded-full border border-white/60 bg-white/90 px-4 py-2 text-sm font-medium text-slate-800 shadow-glass backdrop-blur-md"
            >
              <span className="text-brand">
                <Check size={16} />
              </span>
              {toast.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <Sidebar
        activeView={activeView}
        activeTag={activeTag}
        tags={tags}
        machineId={machineId}
        onSwitchView={(view) => {
          clearActiveTag()
          if (view === 'favorites') {
            void fetchFavorites({ page: 1, tag: null, query: favoriteSearchQuery, append: false })
          }
          switchView(view)
        }}
        onSelectTag={handleSelectTag}
        addGlobalTag={addGlobalTag}
        deleteTag={deleteTag}
      />

      <main className="glass-panel-dark m-4 relative flex flex-1 flex-col overflow-hidden rounded-2xl">
        <header className="z-10 flex h-20 items-center justify-between border-b border-black/5 bg-white/40 px-8 backdrop-blur-md">
          <form className="max-w-xl flex-1" onSubmit={(event) => void handleSearchSubmit(event)}>
            <div className="group relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-brand"
                size={18}
              />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onFocus={() => setActiveView('search')}
                type="text"
                placeholder="搜索歌曲、歌手、专辑..."
                className="w-full rounded-full border border-white/60 bg-white/50 py-2 pl-10 pr-4 text-sm text-slate-800 placeholder:text-slate-400 transition-all focus:border-brand/40 focus:bg-white/80 focus:shadow-sm focus:outline-none"
                data-testid="search-input"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  data-testid="clear-search-input"
                >
                  <X size={16} />
                </button>
              ) : null}
            </div>
          </form>
        </header>

        <div className="custom-scrollbar flex-1 overflow-y-auto p-8 pb-32">
          <AnimatePresence mode="wait">
            {activeView === 'search' ? (
              <motion.div
                key="search"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.2 }}
              >
                <SearchView
                  searchQuery={searchQuery}
                  searchResults={searchResults}
                  hasMoreSearch={hasMoreSearch}
                  isSearching={isSearching}
                  searchHistory={searchHistory}
                  hotSearches={hotSearches}
                  onClearSearch={clearSearch}
                  onClearSearchHistory={clearSearchHistory}
                  onQuickSearch={runQuickSearch}
                  onLoadMore={loadMoreSearch}
                  onPlaySong={(song) => void playSong(song)}
                  onPlayAll={handlePlayAll}
                  onFavoriteSong={handleOpenFavoriteDialog}
                />
              </motion.div>
            ) : (
              <motion.div
                key={activeView}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2 }}
              >
                <LibraryView
                  activeView={activeView}
                  recommendations={dailyRecommendations}
                  recommendationDate={recommendationDate}
                  recommendationBatch={recommendationBatch}
                  recommendationGeneratedAt={recommendationGeneratedAt}
                  isLoadingRecommendations={isLoadingRecommendations}
                  recommendationError={recommendationError}
                  history={history}
                  favorites={favorites}
                  totalFavorites={totalFavorites}
                  activeTag={activeTag}
                  localFavSearch={localFavSearch}
                  favoriteSearchQuery={favoriteSearchQuery}
                  hasMoreFavorites={hasMoreFavorites}
                  isLoadingAllFavorites={isLoadingAllFavorites}
                  onFavoriteSearchChange={handleFavSearchChange}
                  onFetchMoreFavorites={() =>
                    fetchFavorites({ page: favoritePage + 1, append: true })
                  }
                  onPlaySong={
                    activeView === 'favorites'
                      ? (song) => void handlePlayFavoriteSong(song)
                      : (song) => void playSong(song)
                  }
                  onFavoriteSong={handleOpenFavoriteDialog}
                  onPlayAllFavorites={handlePlayAllFavorites}
                  onAppendFavoritesToQueue={handleAppendFavoritesToQueue}
                  onRefreshRecommendations={refreshRecommendations}
                  onDeleteHistorySong={deleteHistorySong}
                  onClearHistory={clearHistory}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <LoadingOverlay />

          <QueueDrawerContainer open={showQueue} onClose={() => setShowQueue(false)} />
        </div>

        <PlayerChrome
          showLyrics={showLyrics}
          showDesktopLyrics={showDesktopLyrics}
          showQueue={showQueue}
          onToggleLyrics={() => setShowLyrics((current) => !current)}
          onToggleDesktopLyrics={() => setShowDesktopLyrics((current) => !current)}
          onToggleQueue={() => setShowQueue((current) => !current)}
          onCloseLyrics={() => setShowLyrics(false)}
          onCloseDesktopLyrics={() => setShowDesktopLyrics(false)}
        />
      </main>

      <FavoriteDialog
        song={favoriteDialogSong}
        open={Boolean(favoriteDialogSong)}
        availableTags={tags}
        initialTags={favoriteRecord?.tags ?? EMPTY_TAGS}
        isFavorite={Boolean(favoriteRecord)}
        onClose={handleCloseFavoriteDialog}
        onConfirm={handleConfirmFavorite}
        onRemove={handleRemoveFavorite}
      />
    </div>
  )
}

export default App
