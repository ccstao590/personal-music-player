import { ChevronLeft, History, Play } from 'lucide-react'

import { SongListItem } from '../music/SongListItem'
import type { HotSearchItem, Song } from '../../types/music'

interface SearchViewProps {
  searchQuery: string
  searchResults: Song[]
  hasMoreSearch: boolean
  isSearching: boolean
  searchHistory: string[]
  hotSearches: HotSearchItem[]
  onClearSearch: () => void
  onClearSearchHistory: () => Promise<void>
  onQuickSearch: (query: string) => Promise<void>
  onLoadMore: () => Promise<void>
  onPlaySong: (song: Song) => void
  onPlayAll: (songs: Song[]) => void
  onFavoriteSong: (song: Song) => void
}

export function SearchView({
  searchQuery,
  searchResults,
  hasMoreSearch,
  isSearching,
  searchHistory,
  hotSearches,
  onClearSearch,
  onClearSearchHistory,
  onQuickSearch,
  onLoadMore,
  onPlaySong,
  onPlayAll,
  onFavoriteSong,
}: SearchViewProps) {
  return (
    <section className="flex flex-col gap-8 md:flex-row">
      <div className="w-full shrink-0 space-y-8 md:w-64">
        {searchHistory.length > 0 ? (
          <div>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-500">
                <History size={14} className="text-slate-500" />
                历史搜索
              </h3>
              <button
                onClick={() => void onClearSearchHistory()}
                className="text-[10px] text-slate-500 transition-colors hover:text-red-500"
                data-testid="clear-search-history"
              >
                清空
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {searchHistory.map((query, index) => (
                <button
                  key={`${query}-${index}`}
                  onClick={() => void onQuickSearch(query)}
                  className="rounded-full border border-slate-200 bg-slate-100/50 px-3 py-1.5 text-xs text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-200 hover:text-slate-800"
                >
                  {query}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div>
          <h3 className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-500">
            <span className="inline-block h-4 w-1.5 rounded-full bg-red-500" />
            热搜列表
          </h3>
          <div className="flex flex-col gap-1">
            {hotSearches.map((item, index) => {
              const isTop3 = index < 3
              return (
                <button
                  key={item.id}
                  onClick={() => void onQuickSearch(item.searchWord)}
                  className="group flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-100"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <span
                      className={`w-4 text-center text-sm font-bold ${
                        isTop3 ? 'text-red-500' : 'text-slate-400'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span
                      className={`truncate text-sm transition-colors ${
                        isTop3 ? 'font-medium text-slate-800' : 'text-slate-600'
                      } group-hover:text-brand`}
                    >
                      {item.searchWord}
                    </span>
                    {item.iconUrl ? <img src={item.iconUrl} alt="HOT" className="h-3 object-contain" /> : null}
                  </div>
                  <span className="hidden font-mono text-[10px] text-slate-400 md:block">{item.score}</span>
                </button>
              )
            })}

            {hotSearches.length === 0 ? (
              <div className="mt-4 flex flex-wrap gap-2 px-2">
                <p className="text-xs italic text-slate-500">正在加载热搜...</p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex-1">
        <div className="mb-6 flex items-center justify-between border-b border-slate-200 pb-4">
          <button onClick={onClearSearch} className="group flex items-center gap-2">
            <ChevronLeft
              size={24}
              className="text-red-500 transition-transform group-hover:-translate-x-1"
            />
            <span className="text-xl font-bold tracking-tight text-slate-800 transition-colors group-hover:text-red-500 md:text-2xl">
              {searchQuery}
            </span>
          </button>

          <button
            onClick={() => onPlayAll(searchResults)}
            className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-4 py-2 text-sm font-medium text-slate-600 transition-all hover:border-brand/30 hover:bg-brand/10 hover:text-brand"
            data-testid="play-all-search-results"
          >
            <Play size={16} className="text-brand" />
            播放列表
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          {searchResults.map((song, index) => (
            <SongListItem
              key={song.id}
              song={song}
              index={index + 1}
              onPlay={onPlaySong}
              onFavoriteClick={onFavoriteSong}
            />
          ))}
        </div>

        {hasMoreSearch ? (
          <div className="mt-12 flex justify-center pb-10">
            <button
              disabled={isSearching}
              onClick={() => void onLoadMore()}
              className="flex items-center gap-2 rounded-full border border-brand/20 bg-brand/10 px-10 py-2.5 text-sm font-semibold text-brand transition-all hover:scale-105 hover:bg-brand/20 active:scale-95 disabled:opacity-50"
              data-testid="load-more-search-results"
            >
              {isSearching ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : null}
              {isSearching ? '正在加载...' : '加载更多结果'}
            </button>
          </div>
        ) : null}

        {!isSearching && searchResults.length === 0 ? (
          <div className="py-20 text-center italic text-slate-500">
            {searchQuery ? '未找到相关歌曲，换个词试试？' : '请输入关键词进行搜索'}
          </div>
        ) : null}
      </div>
    </section>
  )
}
