import { motion } from 'framer-motion'
import { useRef, useState } from 'react'
import {
  ListMusic,
  Mic2,
  MonitorSpeaker,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react'

import type { Song } from '../../types/music'

interface PlayerBarProps {
  currentSong: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  volume: number
  showLyrics: boolean
  showDesktopLyrics: boolean
  showQueue: boolean
  onPrevSong: () => void
  onTogglePlay: () => void
  onNextSong: () => void
  onSetCurrentTime: (time: number) => void
  onSetVolume: (volume: number) => void
  onToggleLyrics: () => void
  onToggleDesktopLyrics: () => void
  onToggleQueue: () => void
  onOpenLyrics: () => void
}

function formatTime(time: number) {
  const minutes = Math.floor(time / 60)
  const seconds = Math.floor(time % 60)
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function PlayerBar({
  currentSong,
  isPlaying,
  currentTime,
  duration,
  volume,
  showLyrics,
  showDesktopLyrics,
  showQueue,
  onPrevSong,
  onTogglePlay,
  onNextSong,
  onSetCurrentTime,
  onSetVolume,
  onToggleLyrics,
  onToggleDesktopLyrics,
  onToggleQueue,
  onOpenLyrics,
}: PlayerBarProps) {
  const volumeBarRef = useRef<HTMLDivElement>(null)
  const [isDraggingVolume, setIsDraggingVolume] = useState(false)

  const handleVolumeDrag = (event: MouseEvent | React.MouseEvent) => {
    if (!volumeBarRef.current) return
    const rect = volumeBarRef.current.getBoundingClientRect()
    const nextVolume = (event.clientX - rect.left) / rect.width
    onSetVolume(Math.max(0, Math.min(1, nextVolume)))
  }

  const handleVolumeMouseDown = (event: React.MouseEvent) => {
    event.preventDefault()
    setIsDraggingVolume(true)
    handleVolumeDrag(event)

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault()
      handleVolumeDrag(e)
    }

    const handleMouseUp = () => {
      setIsDraggingVolume(false)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
  }

  const progressPercent = Math.min(100, duration > 0 ? (currentTime / duration) * 100 : 0)

  return (
    <footer className="glass-panel fixed bottom-6 left-1/2 z-50 flex h-20 w-[95%] max-w-5xl -translate-x-1/2 items-center justify-between gap-6 rounded-full px-6 shadow-glass-lg transition-all duration-300">
      <div className="flex w-1/4 min-w-[200px] items-center gap-4">
        <motion.div
          animate={{ rotate: isPlaying ? 360 : 0 }}
          transition={{ duration: 15, repeat: Infinity, ease: 'linear' }}
          className={`h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-full shadow-lg transition-transform hover:scale-105 active:scale-95 ${isPlaying ? 'shadow-neon-cyan/30' : 'shadow-black/50'}`}
          onClick={onOpenLyrics}
        >
          {currentSong?.picUrl ? (
            <img
              src={currentSong.picUrl}
              alt={currentSong.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-slate-100 to-slate-200" />
          )}
        </motion.div>
        <div className="overflow-hidden flex flex-col justify-center">
          <div className="truncate text-sm font-semibold text-slate-800" data-testid="player-current-song-name">
            {currentSong?.name || '未播放'}
          </div>
          <div className="truncate text-xs text-slate-500" data-testid="player-current-song-artist">
            {currentSong?.artist || '选择一首歌开始播放'}
          </div>
        </div>
      </div>

      <div className="flex max-w-2xl flex-1 flex-col items-center gap-2">
        <div className="flex items-center gap-6 text-slate-400">
          <button
            onClick={onPrevSong}
            className="transition-colors hover:text-slate-800"
            title="上一首"
            data-testid="player-prev-button"
          >
            <SkipBack size={20} />
          </button>
          <button
            onClick={onTogglePlay}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-tr from-brand to-neon-purple text-white shadow-[0_0_15px_rgba(59,130,246,0.5)] transition-all hover:scale-105 hover:shadow-[0_0_20px_rgba(177,0,255,0.6)] active:scale-95"
            title={isPlaying ? '暂停' : '播放'}
            data-testid="player-toggle-play"
          >
            {isPlaying ? (
              <Pause size={20} fill="currentColor" />
            ) : (
              <Play size={20} fill="currentColor" className="ml-1" />
            )}
          </button>
          <button
            onClick={onNextSong}
            className="transition-colors hover:text-slate-800"
            title="下一首"
            data-testid="player-next-button"
          >
            <SkipForward size={20} />
          </button>
          <button
            onClick={onToggleLyrics}
            className={`transition-colors ${showLyrics ? 'text-brand' : 'hover:text-slate-800'}`}
            title="显示歌词"
          >
            <Mic2 size={18} />
          </button>
          <button
            onClick={onToggleDesktopLyrics}
            className={`transition-colors ${showDesktopLyrics ? 'text-brand' : 'hover:text-slate-800'}`}
            title="桌面歌词"
          >
            <MonitorSpeaker size={18} />
          </button>
        </div>

        <div className="flex w-full items-center gap-3">
          <span className="w-8 text-right font-mono text-[10px] text-slate-500">
            {formatTime(currentTime)}
          </span>
          <div
            className="group relative h-2 flex-1 cursor-pointer rounded-full bg-slate-200"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              const percent = (event.clientX - rect.left) / rect.width
              onSetCurrentTime(percent * duration)
            }}
          >
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-brand to-neon-cyan transition-all duration-100 shadow-[0_0_10px_rgba(6,182,212,0.5)] group-hover:shadow-[0_0_15px_rgba(6,182,212,0.8)]"
              style={{ width: `${progressPercent}%` }}
            />
            <div
              className="absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-[3px] border-white bg-brand opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
              style={{ left: `${progressPercent}%`, marginLeft: '-8px' }}
            />
          </div>
          <span className="w-8 font-mono text-[10px] text-slate-500">{formatTime(duration)}</span>
        </div>
      </div>

      <div className="flex w-1/4 items-center justify-end gap-4 text-slate-400">
        <div className="group flex items-center py-2 pl-2">
          <Volume2 size={18} className="transition-colors group-hover:text-slate-800" />
          <div
            ref={volumeBarRef}
            className={`relative h-2 cursor-pointer bg-slate-200 transition-all duration-300 overflow-hidden ${isDraggingVolume ? 'w-24 opacity-100 ml-2 rounded-full' : 'w-0 opacity-0 group-hover:w-24 group-hover:opacity-100 group-hover:ml-2 rounded-full'}`}
            onMouseDown={handleVolumeMouseDown}
          >
            <div
              className="absolute left-0 top-0 h-full rounded-full bg-slate-400 pointer-events-none transition-all duration-75"
              style={{ width: `${volume * 100}%` }}
            />
          </div>
        </div>

        <ListMusic
          size={20}
          className={`cursor-pointer transition-colors ${showQueue ? 'text-brand' : 'hover:text-slate-800'}`}
          onClick={onToggleQueue}
          data-testid="player-queue-button"
        />
      </div>
    </footer>
  )
}
