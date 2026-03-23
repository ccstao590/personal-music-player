import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Heart, X } from 'lucide-react'

import type { Song } from '../../types/music'

interface FavoriteDialogProps {
  song: Song | null
  open: boolean
  availableTags: string[]
  initialTags: string[]
  isFavorite: boolean
  onClose: () => void
  onConfirm: (tags: string[]) => Promise<boolean>
  onRemove: () => Promise<boolean>
}

export function FavoriteDialog({
  song,
  open,
  availableTags,
  initialTags,
  isFavorite,
  onClose,
  onConfirm,
  onRemove,
}: FavoriteDialogProps) {
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const songId = song?.id

  useEffect(() => {
    if (!open || !songId) {
      return
    }
    setSelectedTags([...initialTags])
  }, [initialTags, open, songId])

  if (!open || !song) {
    return null
  }

  const toggleTag = (tag: string) => {
    setSelectedTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag],
    )
  }

  const confirmLabel = isFavorite ? '保存标签' : '确认收藏'
  const confirmCountLabel = selectedTags.length > 0 ? `（${selectedTags.length}）` : ''

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/40 px-4 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.98 }}
          transition={{ duration: 0.18 }}
          className="w-full max-w-md rounded-3xl border border-white bg-white/95 p-6 shadow-2xl backdrop-blur-xl"
          onClick={(event) => event.stopPropagation()}
          data-testid="favorite-dialog"
        >
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <p className="mb-1 text-xs uppercase tracking-[0.24em] text-slate-500">
                {isFavorite ? '编辑收藏标签' : '收藏歌曲'}
              </p>
              <h3 className="text-xl font-semibold text-slate-900">{song.name}</h3>
              <p className="mt-1 text-sm text-slate-500">{song.artist}</p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800"
              title="关闭"
              data-testid="favorite-dialog-close"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mb-6 rounded-2xl border border-brand/20 bg-brand/5 p-4 text-sm text-slate-600">
            可单选也可多选。先选好标签，再点击底部按钮确认收藏；收藏后也可以在收藏列表里继续修改。
          </div>

          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-xs uppercase tracking-[0.18em] text-slate-500">可选标签</p>
            <p className="text-sm text-slate-600">
              已选 <span className="font-semibold text-slate-900">{selectedTags.length}</span> 个
            </p>
          </div>

          <div className="mb-6 flex flex-wrap gap-2">
            {availableTags.map((tag) => {
              const selected = selectedTags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  aria-pressed={selected}
                  data-testid="favorite-tag-option"
                  data-tag={tag}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm transition-all ${
                    selected
                      ? 'border-brand/40 bg-brand/10 text-brand shadow-[0_0_0_1px_rgba(59,130,246,0.1)]'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full border transition-all ${
                      selected
                        ? 'border-brand bg-brand text-white'
                        : 'border-slate-300 bg-transparent text-transparent'
                    }`}
                  >
                    <Check size={10} />
                  </span>
                  <span>#{tag}</span>
                </button>
              )
            })}
          </div>

          <div
            className="mb-6 min-h-14 rounded-2xl border border-slate-200 bg-slate-50/50 px-4 py-3"
            data-testid="favorite-selected-tags"
          >
            <p className="mb-2 text-xs uppercase tracking-[0.18em] text-slate-500">已选标签</p>
            <div className="flex flex-wrap gap-2">
              {selectedTags.length > 0 ? (
                selectedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    data-testid="favorite-selected-tag"
                    data-tag={tag}
                    className="inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-3 py-1.5 text-xs font-medium text-brand transition-all hover:bg-brand/20 hover:border-brand/40"
                  >
                    #{tag}
                    <X size={12} />
                  </button>
                ))
              ) : (
                <p className="text-sm text-slate-500">暂未选择标签，确认后会收藏到默认列表。</p>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            {isFavorite ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={async () => {
                  setIsSubmitting(true)
                  try {
                    const removed = await onRemove()
                    if (removed) {
                      onClose()
                    }
                  } finally {
                    setIsSubmitting(false)
                  }
                }}
                className="rounded-full border border-red-500/20 bg-red-50/50 px-4 py-2.5 text-sm font-medium text-red-500 transition-all hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 hover:border-red-500/40"
                data-testid="favorite-dialog-remove"
              >
                取消收藏
              </button>
            ) : (
              <div />
            )}

            <button
              type="button"
              disabled={isSubmitting}
              onClick={async () => {
                setIsSubmitting(true)
                try {
                  const saved = await onConfirm(selectedTags)
                  if (saved) {
                    onClose()
                  }
                } finally {
                  setIsSubmitting(false)
                }
              }}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:scale-[1.01] hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
              data-testid="favorite-dialog-confirm"
            >
              <Heart size={15} fill="currentColor" />
              {`${confirmLabel}${confirmCountLabel}`}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
