import { ListMusic, Play, RefreshCw, Search, Trash2, X } from 'lucide-react'

import { SongCard } from '../music/SongCard'
import type { AppView, FavoriteItem, HistoryItem, Song } from '../../types/music'

interface LibraryViewProps {
  activeView: Exclude<AppView, 'search'>
  recommendations: Song[]
  recommendationDate: string
  recommendationBatch: number
  recommendationGeneratedAt: string | null
  isLoadingRecommendations: boolean
  recommendationError: string | null
  history: HistoryItem[]
  favorites: FavoriteItem[]
  totalFavorites: number
  activeTag: string | null
  localFavSearch: string
  favoriteSearchQuery: string
  hasMoreFavorites: boolean
  isLoadingAllFavorites: boolean
  onFavoriteSearchChange: (value: string) => void
  onFetchMoreFavorites: () => Promise<void>
  onPlaySong: (song: Song) => void
  onFavoriteSong: (song: Song) => void
  onPlayAllFavorites: () => Promise<void>
  onAppendFavoritesToQueue: () => Promise<void>
  onRefreshRecommendations: () => Promise<void>
  onDeleteHistorySong: (songId: string) => Promise<void>
  onClearHistory: () => Promise<void>
}

export function LibraryView({
  activeView,
  recommendations,
  recommendationDate,
  recommendationBatch,
  recommendationGeneratedAt,
  isLoadingRecommendations,
  recommendationError,
  history,
  favorites,
  totalFavorites,
  activeTag,
  localFavSearch,
  favoriteSearchQuery,
  hasMoreFavorites,
  isLoadingAllFavorites,
  onFavoriteSearchChange,
  onFetchMoreFavorites,
  onPlaySong,
  onFavoriteSong,
  onPlayAllFavorites,
  onAppendFavoritesToQueue,
  onRefreshRecommendations,
  onDeleteHistorySong,
  onClearHistory,
}: LibraryViewProps) {
  if (activeView === 'home') {
    const recommendationTimeLabel = recommendationGeneratedAt
      ? new Date(recommendationGeneratedAt).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null

    return (
      <section>
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-2xl font-display font-bold tracking-tight uppercase text-gradient">每日歌曲推荐</h2>
            <p className="mt-1 text-xs text-slate-500">
              {recommendationTimeLabel
                ? `更新于 ${recommendationTimeLabel} · 第 ${recommendationBatch + 1} 批`
                : recommendationDate
                  ? `推荐日期 ${recommendationDate} · 第 ${recommendationBatch + 1} 批`
                  : '根据你的收藏、最近播放和搜索习惯生成'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void onRefreshRecommendations()}
            className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/10 px-4 py-2 text-sm font-medium text-brand transition-all hover:border-brand/40 hover:bg-brand/15 hover:text-brand-dark"
            data-testid="refresh-daily-recommendations"
          >
            <RefreshCw size={16} className={isLoadingRecommendations ? 'animate-spin' : ''} />
            换一批
          </button>
        </div>

        <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {recommendations.map((song) => (
            <SongCard key={song.id} song={song} onPlay={onPlaySong} onFavoriteClick={onFavoriteSong} />
          ))}
          {isLoadingRecommendations && recommendations.length === 0
            ? Array.from({ length: 10 }).map((_, index) => (
                <div key={index} className="aspect-square animate-pulse rounded-xl bg-white/5" />
              ))
            : null}
        </div>

        {!isLoadingRecommendations && recommendations.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-slate-200 bg-white/60 px-6 py-8 text-center shadow-sm">
            <p className="text-sm text-slate-600">
              {recommendationError || '今天还没有生成推荐歌曲，试试换一批。'}
            </p>
            <button
              type="button"
              onClick={() => void onRefreshRecommendations()}
              className="mt-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-sm text-slate-700 transition-all hover:border-brand/30 hover:bg-brand/10 hover:text-brand"
            >
              <RefreshCw size={14} />
              重新生成推荐
            </button>
          </div>
        ) : null}
      </section>
    )
  }

  if (activeView === 'history') {
    return (
      <section>
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 className="text-2xl font-display font-bold tracking-tight uppercase text-gradient">最近播放</h2>
          <button
            type="button"
            onClick={() => void onClearHistory()}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/60 px-4 py-2 text-xs text-slate-600 transition-all hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500"
            data-testid="clear-history-button"
          >
            <Trash2 size={14} />
            清空最近播放
          </button>
        </div>

        <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {history.map((record) => (
            <SongCard
              key={record.song_id}
              song={record.song_metadata}
              onPlay={onPlaySong}
              onFavoriteClick={onFavoriteSong}
              topLeftAction={
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    void onDeleteHistorySong(record.song_id)
                  }}
                  className="rounded-full bg-white/90 shadow-sm p-2 text-slate-600 backdrop-blur-md transition-all hover:bg-red-500 hover:text-white"
                  title="从最近播放移除"
                  data-testid="history-remove-button"
                >
                  <X size={14} />
                </button>
              }
            />
          ))}
          {history.length === 0 ? (
            <div className="col-span-full py-20 text-center text-slate-500">还没有播放记录</div>
          ) : null}
        </div>
      </section>
    )
  }

  const isFavoritesEmpty = totalFavorites === 0

  return (
    <section data-testid="favorites-view">
      <div className="mb-6 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex flex-col gap-3">
            <h2 className="flex shrink-0 items-center gap-3 text-2xl font-display font-bold tracking-tight uppercase text-gradient">
              我的收藏 {activeTag ? <span className="text-lg text-neon-cyan"># {activeTag}</span> : null}
            </h2>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isFavoritesEmpty || isLoadingAllFavorites}
                onClick={() => void onPlayAllFavorites()}
                className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/10 px-4 py-2 text-sm font-medium text-brand transition-all hover:border-brand/40 hover:bg-brand/20 disabled:cursor-not-allowed disabled:opacity-40"
                data-testid="favorites-play-all"
              >
                <Play size={15} className="text-brand" fill="currentColor" />
                {isLoadingAllFavorites ? '加载中...' : '播放全部收藏'}
              </button>

              <button
                type="button"
                disabled={isFavoritesEmpty || isLoadingAllFavorites}
                onClick={() => void onAppendFavoritesToQueue()}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 transition-all hover:border-brand/30 hover:bg-brand/10 hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
                data-testid="favorites-append-all"
              >
                <ListMusic size={15} />
                {isLoadingAllFavorites ? '加载中...' : '全部加入队列'}
              </button>
            </div>
          </div>

          <div className="group relative w-full max-w-xs">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-brand"
              size={16}
            />
            <input
              value={localFavSearch}
              onChange={(event) => onFavoriteSearchChange(event.target.value)}
              type="text"
              placeholder="在收藏中搜索..."
              className="w-full rounded-full border border-slate-200 bg-white/60 py-1.5 pl-9 pr-4 text-xs text-slate-800 transition-all focus:border-brand/50 focus:bg-white/90 focus:outline-none"
              data-testid="favorites-search-input"
            />
          </div>
        </div>

        {isFavoritesEmpty ? (
          <p className="text-xs text-slate-500">收藏为空时，批量播放和批量入队按钮会自动禁用。</p>
        ) : (
          <p className="text-xs text-slate-500">批量操作会基于你的全部收藏，不受当前筛选和分页影响。</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {favorites.map((favorite) => (
          <SongCard
            key={`${favorite.song_id}-${favorite.id ?? 'favorite'}`}
            song={favorite.song_metadata}
            onPlay={onPlaySong}
            onFavoriteClick={onFavoriteSong}
          />
        ))}
      </div>

      {hasMoreFavorites ? (
        <div className="mt-10 flex justify-center pb-10">
          <button
            onClick={() => void onFetchMoreFavorites()}
            className="rounded-full border border-slate-200 bg-white/60 shadow-sm px-8 py-2 text-sm font-medium text-slate-700 transition-all hover:scale-105 hover:bg-white/90 active:scale-95 hover:text-brand hover:border-brand/40"
            data-testid="favorites-load-more"
          >
            加载更多
          </button>
        </div>
      ) : null}

      {favorites.length === 0 && !hasMoreFavorites ? (
        <div className="w-full py-20 text-center italic text-slate-500">
          {favoriteSearchQuery || activeTag ? '没有找到匹配的收藏歌曲' : '收藏夹还是空的'}
        </div>
      ) : null}
    </section>
  )
}
