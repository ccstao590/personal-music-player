import { memo, type ReactNode } from 'react'
import { Heart, ListMusic, Play, SkipForward } from 'lucide-react'
import { motion } from 'framer-motion'

import { formatDuration } from '../../lib/formatters'
import { usePersonalStore } from '../../store/usePersonalStore'
import { usePlayerStore } from '../../store/usePlayerStore'
import type { Song } from '../../types/music'

interface SongCardProps {
  song: Song
  onPlay: (song: Song) => void
  onFavoriteClick: (song: Song) => void
  topLeftAction?: ReactNode
}

export const SongCard = memo(function SongCard({
  song,
  onPlay,
  onFavoriteClick,
  topLeftAction,
}: SongCardProps) {
  const favorites = usePersonalStore((state) => state.favorites)
  const favoriteRecord = favorites.find((favorite) => favorite.song_metadata.id === song.id)
  const isFavorite = Boolean(favoriteRecord)
  const songTags = favoriteRecord?.tags ?? []

  return (
    <motion.div
      layout
      whileHover={{ y: -6, scale: 1.02 }}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
      className="group relative cursor-pointer glass-panel p-3 rounded-2xl flex flex-col hover:shadow-glass-lg hover:border-white transition-all"
      data-testid="song-card"
      data-song-id={song.id}
    >
      <div className="relative mb-2 aspect-square overflow-hidden rounded-xl bg-slate-200/50 shadow-inner group-hover:shadow-[0_0_20px_rgba(59,130,246,0.3)] transition-all duration-500">
        {topLeftAction ? (
          <div className="absolute left-3 top-3 z-20 opacity-0 transition-opacity group-hover:opacity-100">
            {topLeftAction}
          </div>
        ) : null}

        <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/20 backdrop-blur-sm opacity-0 transition-opacity group-hover:opacity-100">
          <div
            onClick={(event) => {
              event.stopPropagation()
              onPlay(song)
            }}
            className="flex h-14 w-14 translate-y-4 items-center justify-center rounded-full bg-gradient-to-tr from-brand to-neon-purple shadow-glass transition-all hover:scale-110 hover:shadow-neon-pink active:scale-95 group-hover:translate-y-0"
            data-testid="song-card-play-button"
          >
            <Play size={26} fill="white" className="ml-1 text-white" />
          </div>

          <div className="absolute right-3 top-3 flex flex-col gap-2">
            <button
              onClick={(event) => {
                event.stopPropagation()
                onFavoriteClick(song)
              }}
              className={`rounded-full p-2 backdrop-blur-md transition-all shadow-sm ${
                isFavorite ? 'bg-red-500 text-white' : 'bg-white/80 text-slate-600 hover:bg-white'
              }`}
              title={isFavorite ? '编辑收藏' : '收藏歌曲'}
              data-testid="song-card-favorite-button"
            >
              <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={(event) => {
                event.stopPropagation()
                usePlayerStore.getState().insertNext(song)
              }}
              className="rounded-full bg-white/80 shadow-sm p-2 text-slate-600 backdrop-blur-md transition-all hover:bg-white hover:text-slate-800"
              title="下一首播放"
              data-testid="song-card-next-button"
            >
              <SkipForward size={16} />
            </button>
            <button
              onClick={(event) => {
                event.stopPropagation()
                onFavoriteClick(song)
              }}
              className={`rounded-full p-2 backdrop-blur-md shadow-sm transition-all ${
                isFavorite ? 'bg-brand text-white' : 'bg-white/80 text-slate-600 hover:bg-white hover:text-slate-800'
              }`}
              title="管理收藏标签"
              data-testid="song-card-manage-tags-button"
            >
              <ListMusic size={16} />
            </button>
          </div>
        </div>

        {song.picUrl ? (
          <img
            src={song.picUrl}
            alt={song.name}
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
            onError={(event) => {
              const target = event.target as HTMLImageElement
              target.style.display = 'none'
              target.nextElementSibling?.classList.remove('hidden')
            }}
          />
        ) : null}

        <div
          className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-4xl font-bold text-slate-300 ${
            song.picUrl ? 'absolute inset-0 hidden' : ''
          }`}
        >
          {song.name[0]}
        </div>
      </div>

      <div onClick={() => onPlay(song)}>
        <h3 className="truncate text-sm font-semibold uppercase tracking-wide text-slate-800 transition-colors group-hover:text-brand">
          {song.name}
        </h3>
        <div className="mt-0.5 flex items-center gap-2">
          <p className="flex-1 truncate text-xs text-slate-500">{song.artist}</p>
          {song.duration && song.duration > 0 ? (
            <span className="shrink-0 font-mono text-[10px] text-slate-400">
              {formatDuration(song.duration)}
            </span>
          ) : null}
        </div>

        {isFavorite ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onFavoriteClick(song)
            }}
            className="mt-2 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/60 px-3 py-1.5 text-[11px] font-medium text-slate-600 transition-all hover:border-brand/30 hover:bg-brand/10 hover:text-brand"
            data-testid="favorite-edit-tags-button"
          >
            <ListMusic size={12} />
            {songTags.length > 0 ? '编辑标签' : '设置标签'}
          </button>
        ) : null}

        <div className="mt-2 flex flex-wrap gap-1">
          {songTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onFavoriteClick(song)
              }}
              className="rounded border border-brand/20 bg-brand/10 px-1.5 py-0.5 text-[10px] font-medium text-brand transition-all hover:bg-brand/20"
              title="点击编辑标签"
              data-testid="favorite-tag-chip"
              data-tag={tag}
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>
    </motion.div>
  )
})
