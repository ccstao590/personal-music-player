import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUp, GripVertical, Lock, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import type { Song } from '../../types/music'

interface QueueDrawerProps {
  open: boolean
  playlist: Song[]
  currentSong: Song | null
  currentIndex: number
  isPlaying: boolean
  onClose: () => void
  onClearQueue: () => void
  onPlaySong: (song: Song) => void
  onMoveQueueItem: (fromIndex: number, toIndex: number) => void
  onPinQueueItem: (index: number) => void
}

export function QueueDrawer({
  open,
  playlist,
  currentSong,
  currentIndex,
  isPlaying,
  onClose,
  onClearQueue,
  onPlaySong,
  onMoveQueueItem,
  onPinQueueItem,
}: QueueDrawerProps) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  const currentQueueIndex = useMemo(() => {
    if (!currentSong) {
      return -1
    }
    return playlist.findIndex((song) => song.id === currentSong.id)
  }, [currentSong, playlist])

  const anchorIndex = currentQueueIndex === 0 ? 0 : currentIndex >= 0 ? currentIndex : -1

  const clearDragState = () => {
    setDraggingIndex(null)
    setDragOverIndex(null)
  }

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="absolute inset-y-0 right-0 z-30 flex w-80 flex-col border-l border-slate-200 bg-white/95 shadow-2xl backdrop-blur-xl"
          data-testid="queue-drawer"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-6">
            <h3 className="text-lg font-bold text-slate-800">当前播放列表</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClearQueue}
                className="rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs text-slate-600 transition-all hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500"
                data-testid="queue-clear-button"
              >
                清空待播
              </button>
              <button
                onClick={onClose}
                className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
                title="关闭播放列表"
                data-testid="queue-close-button"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="px-6 py-3 text-xs text-slate-500">
            只有当前播放歌曲会被锁定。拖动和置顶只会调整后续待播放歌曲的顺序。
          </div>

          <div className="custom-scrollbar flex-1 space-y-2 overflow-y-auto p-4">
            {playlist.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">当前没有待播放歌曲</div>
            ) : null}

            {playlist.map((song, index) => {
              const isCurrent = index === currentQueueIndex && currentQueueIndex !== -1
              const isMovable = index > anchorIndex
              const isDragging = draggingIndex === index
              const isDragTarget = dragOverIndex === index && isMovable && draggingIndex !== index

              return (
                <div
                  key={`${song.id}-${index}`}
                  draggable={isMovable}
                  onDragStart={(event) => {
                    if (!isMovable) {
                      return
                    }
                    setDraggingIndex(index)
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', String(index))
                  }}
                  onDragOver={(event) => {
                    if (!isMovable || draggingIndex === null) {
                      return
                    }
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    setDragOverIndex(index)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    if (draggingIndex === null || !isMovable) {
                      clearDragState()
                      return
                    }
                    onMoveQueueItem(draggingIndex, index)
                    clearDragState()
                  }}
                  onDragEnd={clearDragState}
                  className={`group relative flex items-center gap-3 rounded-lg p-3 transition-all ${
                    isCurrent
                      ? 'bg-brand/10'
                      : isDragTarget
                        ? 'bg-brand/5 ring-1 ring-brand/40'
                        : 'cursor-pointer hover:bg-slate-100'
                  } ${isDragging ? 'opacity-50' : 'opacity-100'}`}
                  onClick={() => onPlaySong(song)}
                  data-testid="queue-item"
                  data-song-id={song.id}
                  data-index={index}
                >
                  {isMovable ? (
                    <div
                      className="rounded-full p-1 text-slate-400 transition-colors group-hover:text-slate-600"
                      title="拖动排序"
                      data-testid="queue-drag-handle"
                    >
                      <GripVertical size={16} />
                    </div>
                  ) : (
                    <div
                      className="rounded-full p-1 text-slate-300"
                      title={isCurrent ? '当前播放中' : '当前位置不可拖动'}
                    >
                      <Lock size={16} />
                    </div>
                  )}

                  <div className="glass relative h-10 w-10 overflow-hidden rounded">
                    {song.picUrl ? (
                      <img
                        src={song.picUrl}
                        alt={song.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full bg-slate-200" />
                    )}
                    {isCurrent && isPlaying ? (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/40">
                        <div className="flex h-3 items-end gap-0.5">
                          <motion.div
                            animate={{ height: [4, 12, 4] }}
                            transition={{ repeat: Infinity, duration: 0.6 }}
                            className="w-0.5 bg-brand"
                          />
                          <motion.div
                            animate={{ height: [12, 4, 12] }}
                            transition={{ repeat: Infinity, duration: 0.7 }}
                            className="w-0.5 bg-brand"
                          />
                          <motion.div
                            animate={{ height: [6, 12, 6] }}
                            transition={{ repeat: Infinity, duration: 0.5 }}
                            className="w-0.5 bg-brand"
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div
                      className={`truncate text-sm font-medium ${
                        isCurrent ? 'text-brand' : 'text-slate-800'
                      }`}
                    >
                      {song.name}
                    </div>
                    <div className="truncate text-xs text-slate-500">{song.artist}</div>
                  </div>

                  {isCurrent ? (
                    <span
                      className="rounded-full border border-brand/20 bg-brand/10 px-2 py-1 text-[10px] font-medium text-brand"
                      data-testid="queue-current-badge"
                    >
                      正在播放
                    </span>
                  ) : null}

                  {isMovable ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onPinQueueItem(index)
                      }}
                      className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-800"
                      title="移到下一首"
                      data-testid="queue-pin-button"
                    >
                      <ArrowUp size={16} />
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}
