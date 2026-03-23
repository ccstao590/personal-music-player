import { useEffect, useRef, useState } from 'react'
import { LyricLine, parseLyrics } from '../lib/lyricParser'
import { X } from 'lucide-react'

interface LyricsOverlayProps {
  lyricStr: string
  currentTime: number
  onClose: () => void
}

export function LyricsOverlay({ lyricStr, currentTime, onClose }: LyricsOverlayProps) {
  const [lines, setLines] = useState<LyricLine[]>([])
  const [activeIndex, setActiveIndex] = useState(-1)
  const activeIndexRef = useRef(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const userScrollingRef = useRef(false)
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (lyricStr) {
      setLines(parseLyrics(lyricStr))
    }
  }, [lyricStr])

  // 检测用户手动滚动，暂停自动滚动 3 秒
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const handleWheel = () => {
      userScrollingRef.current = true
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
      scrollTimerRef.current = setTimeout(() => {
        userScrollingRef.current = false
      }, 3000)
    }
    el.addEventListener('wheel', handleWheel)
    el.addEventListener('touchmove', handleWheel)
    return () => {
      el.removeEventListener('wheel', handleWheel)
      el.removeEventListener('touchmove', handleWheel)
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
    }
  }, [])

  useEffect(() => {
    // 二分查找当前歌词行，O(log n) 替代 O(n)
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
    if (index !== -1 && index !== activeIndexRef.current) {
      activeIndexRef.current = index
      setActiveIndex(index)
      if (!userScrollingRef.current) {
        const lineEl = document.getElementById(`lyric-line-${index}`)
        if (lineEl && scrollRef.current) {
          scrollRef.current.scrollTo({
            top: lineEl.offsetTop - scrollRef.current.offsetHeight / 2 + 30,
            behavior: 'smooth'
          })
        }
      }
    }
  }, [currentTime, lines])

  return (
    <div className="fixed inset-0 z-50 bg-slate-50/90 backdrop-blur-2xl flex flex-col p-8 transition-all animate-in fade-in zoom-in duration-300">
      <header className="flex justify-end p-4">
        <button onClick={onClose} className="p-2 rounded-full hover:bg-black/5 transition-colors">
          <X className="text-slate-500 hover:text-slate-800" size={32} />
        </button>
      </header>
      
      <div 
        ref={scrollRef}
        className="flex-1 overflow-y-auto custom-scrollbar flex flex-col items-center gap-8 py-[40vh] transition-all"
        style={{ maskImage: 'linear-gradient(to bottom, transparent, black 25%, black 75%, transparent)' }}
      >
        {lines.map((line, i) => (
          <div 
            key={i}
            id={`lyric-line-${i}`}
            className={`text-center transition-all duration-500 max-w-2xl px-4 ${
              i === activeIndex 
                ? 'text-3xl md:text-5xl font-bold text-brand opacity-100 scale-110' 
                : 'text-xl md:text-2xl font-medium text-slate-500 opacity-40 hover:opacity-100 cursor-pointer'
            }`}
          >
            {line.text}
          </div>
        ))}
        {lines.length === 0 && <div className="text-slate-500 italic">暂无歌词</div>}
      </div>
    </div>
  )
}
