import { useEffect, useRef, useState, useCallback } from 'react'
import { LyricLine, parseLyrics } from '../lib/lyricParser'
import { X, GripHorizontal, Lock, Unlock } from 'lucide-react'

interface DesktopLyricsProps {
  lyricStr: string
  currentTime: number
  onClose: () => void
}

export function DesktopLyrics({ lyricStr, currentTime, onClose }: DesktopLyricsProps) {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [currentLine, setCurrentLine] = useState('')
  const [nextLine, setNextLine] = useState('')
  const [locked, setLocked] = useState(false)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const [initialized, setInitialized] = useState(false)
  const dragging = useRef(false)
  const dragOffset = useRef({ x: 0, y: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (lyricStr) {
      setLines(parseLyrics(lyricStr))
    }
  }, [lyricStr])

  // 初始化位置：屏幕底部居中
  useEffect(() => {
    if (!initialized) {
      setPosition({
        x: Math.max(0, (window.innerWidth - 600) / 2),
        y: window.innerHeight - 120,
      })
      setInitialized(true)
    }
  }, [initialized])

  // 二分查找当前歌词行
  useEffect(() => {
    if (lines.length === 0) return
    let lo = 0, hi = lines.length - 1, index = -1
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (currentTime >= lines[mid].time) {
        index = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    if (index >= 0) {
      setCurrentLine(lines[index].text)
      setNextLine(index + 1 < lines.length ? lines[index + 1].text : '')
    }
  }, [currentTime, lines])

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (locked) return
    dragging.current = true
    dragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y,
    }
  }, [locked, position])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging.current) return
      setPosition({
        x: e.clientX - dragOffset.current.x,
        y: e.clientY - dragOffset.current.y,
      })
    }
    const handleMouseUp = () => {
      dragging.current = false
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  return (
    <div
      ref={containerRef}
      className="fixed z-[200] select-none"
      style={{ left: position.x, top: position.y }}
    >
      {/* 控制栏：hover 时显示 */}
      <div className="group">
        <div className="flex items-center justify-center gap-2 mb-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            onMouseDown={handleMouseDown}
            className="p-1 rounded hover:bg-black/5 text-slate-500 hover:text-slate-800 cursor-grab active:cursor-grabbing transition-colors"
            title="拖拽移动"
          >
            <GripHorizontal size={14} />
          </button>
          <button
            onClick={() => setLocked(!locked)}
            className={`p-1 rounded hover:bg-black/5 transition-colors ${locked ? 'text-brand' : 'text-slate-500 hover:text-slate-800'}`}
            title={locked ? '解锁位置' : '锁定位置'}
          >
            {locked ? <Lock size={14} /> : <Unlock size={14} />}
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-black/5 text-slate-500 hover:text-red-500 transition-colors"
            title="关闭桌面歌词"
          >
            <X size={14} />
          </button>
        </div>

        {/* 歌词显示区域 */}
        <div
          onMouseDown={handleMouseDown}
          className={`min-w-[400px] max-w-[700px] px-6 py-3 rounded-2xl backdrop-blur-xl bg-white/80 border border-slate-200 shadow-lg text-center ${!locked ? 'cursor-grab active:cursor-grabbing' : ''}`}
        >
          <div className="text-lg font-bold text-brand truncate leading-relaxed">
            {currentLine || '暂无歌词'}
          </div>
          {nextLine && (
            <div className="text-sm text-slate-500 truncate mt-0.5">
              {nextLine}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
