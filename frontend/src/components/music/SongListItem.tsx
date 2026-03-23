import { memo } from 'react'
import { motion } from 'framer-motion'
import { Heart, Play, SkipForward } from 'lucide-react'

import { formatDuration } from '../../lib/formatters'
import { usePersonalStore } from '../../store/usePersonalStore'
import { usePlayerStore } from '../../store/usePlayerStore'
import type { Song } from '../../types/music'

interface SongListItemProps {
  song: Song
  index: number
  onPlay: (song: Song) => void
  onFavoriteClick: (song: Song) => void
}

export const SongListItem = memo(function SongListItem({
  song,
  index,
  onPlay,
  onFavoriteClick,
}: SongListItemProps) {
  const favorites = usePersonalStore((state) => state.favorites)
  const currentSongId = usePlayerStore((state) => state.currentSong?.id)
  const isPlaying = usePlayerStore((state) => state.isPlaying)
  const insertNext = usePlayerStore((state) => state.insertNext)

  const favoriteRecord = favorites.find((favorite) => favorite.song_metadata.id === song.id)
  const isFavorite = Boolean(favoriteRecord)
  const isCurrent = currentSongId === song.id

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: Math.min(index * 0.05, 0.5), type: "spring", stiffness: 300, damping: 25 }}
      onDoubleClick={() => onPlay(song)}
      className={`group flex items-center justify-between rounded-xl border p-2 transition-all hover:bg-black/5 hover:shadow-glass-sm cursor-default ${
        isCurrent ? 'border-brand/40 bg-brand/5 shadow-[inset_0_0_20px_rgba(59,130,246,0.1)]' : 'border-transparent'
      }`}
      data-testid="search-result-item"
      data-song-id={song.id}
      data-song-source={song.source}
      data-song-name={song.name}
      data-song-artist={song.artist}
    >
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <div className="hidden w-8 text-center font-mono text-xs text-slate-400 sm:block">
          {String(index).padStart(2, '0')}
        </div>

        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100 shadow-sm border border-slate-200/50">
          {song.picUrl ? (
            <img
              src={song.picUrl}
              alt={song.name}
              className="h-full w-full object-cover"
              onError={(event) => {
                ;(event.target as HTMLImageElement).style.display = 'none'
              }}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center font-bold text-slate-300">
              {song.name[0]}
            </div>
          )}
          {isCurrent && isPlaying ? (
            <div className="absolute inset-0 flex items-center justify-center bg-white/40 backdrop-blur-[2px]">
              <div className="flex h-3 items-end gap-0.5">
                <motion.div
                  animate={{ height: [4, 10, 4] }}
                  transition={{ repeat: Infinity, duration: 0.6 }}
                  className="w-0.5 bg-brand"
                />
                <motion.div
                  animate={{ height: [10, 4, 10] }}
                  transition={{ repeat: Infinity, duration: 0.7 }}
                  className="w-0.5 bg-brand"
                />
                <motion.div
                  animate={{ height: [6, 10, 6] }}
                  transition={{ repeat: Infinity, duration: 0.5 }}
                  className="w-0.5 bg-brand"
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-center pr-4">
          <div
            className={`truncate text-sm font-semibold ${
              isCurrent ? 'text-brand' : 'text-slate-700 group-hover:text-slate-900'
            }`}
          >
            {song.name}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">{song.artist}</div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-3 sm:flex-row sm:items-center">
        {song.duration && song.duration > 0 ? (
          <div className="hidden w-12 text-right font-mono text-[10px] text-slate-400 md:block">
            {formatDuration(song.duration)}
          </div>
        ) : null}

        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white/80 p-1 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
          <button
            onClick={(event) => {
              event.stopPropagation()
              onFavoriteClick(song)
            }}
            className={`rounded-full p-1.5 transition-colors hover:bg-slate-100 ${
              isFavorite ? 'text-red-500' : 'text-slate-500 hover:text-slate-800'
            }`}
            title={isFavorite ? '编辑收藏' : '收藏歌曲'}
            data-testid="song-favorite-button"
          >
            <Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
          <button
            onClick={(event) => {
              event.stopPropagation()
              insertNext(song)
            }}
            className="rounded-full p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            title="移到下一首"
            data-testid="song-queue-next-button"
          >
            <SkipForward size={14} />
          </button>
          <button
            onClick={(event) => {
              event.stopPropagation()
              onPlay(song)
            }}
            className="rounded-full bg-brand p-1.5 text-white transition-transform hover:scale-105 active:scale-95 shadow-sm"
            title="立即播放"
            data-testid="song-play-button"
          >
            <Play size={14} fill="currentColor" className="ml-0.5" />
          </button>
        </div>
      </div>
    </motion.div>
  )
})
