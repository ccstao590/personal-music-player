import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Check, Heart, History, Home, User, X } from 'lucide-react'

import type { AppView } from '../../types/music'

interface SidebarProps {
  activeView: AppView
  activeTag: string | null
  tags: string[]
  machineId: string
  onSwitchView: (view: Exclude<AppView, 'search'>) => void
  onSelectTag: (tag: string | null) => void
  addGlobalTag: (tag: string) => Promise<boolean>
  deleteTag: (tag: string) => Promise<void>
}

export function Sidebar({
  activeView,
  activeTag,
  tags,
  machineId,
  onSwitchView,
  onSelectTag,
  addGlobalTag,
  deleteTag,
}: SidebarProps) {
  const [isAddingTag, setIsAddingTag] = useState(false)
  const [newTagName, setNewTagName] = useState('')

  const commitNewTag = async () => {
    const trimmed = newTagName.trim()
    if (trimmed && !tags.includes(trimmed)) {
      const created = await addGlobalTag(trimmed)
      if (!created) {
        return
      }
    }
    setNewTagName('')
    setIsAddingTag(false)
  }

  return (
    <aside className="glass-panel z-20 flex w-64 flex-col m-4 mr-0 rounded-2xl overflow-hidden shadow-glass-lg">
      <div className="p-6">
        <h1 className="text-gradient text-2xl font-display font-bold tracking-tight">
          My Music
        </h1>
      </div>

      <nav className="flex-1 px-4">
        <div className="space-y-1">
          <NavItem
            icon={<Home size={20} />}
            label="首页"
            active={activeView === 'home'}
            onClick={() => onSwitchView('home')}
          />
          <NavItem
            icon={<History size={20} />}
            label="最近播放"
            active={activeView === 'history'}
            onClick={() => onSwitchView('history')}
            testId="nav-history"
          />
          <NavItem
            icon={<Heart size={20} />}
            label="我的收藏"
            active={activeView === 'favorites'}
            onClick={() => onSwitchView('favorites')}
            testId="nav-favorites"
          />
        </div>

        <div className="px-2 pb-2 pt-8 text-xs font-semibold uppercase text-slate-400">我的标签</div>
        <div className="space-y-1">
          {tags.map((tag) => (
            <div key={tag} className="group relative">
              <TagItem
                label={tag}
                color={activeTag === tag ? 'bg-brand' : 'bg-slate-300'}
                active={activeTag === tag}
                onClick={() => onSelectTag(activeTag === tag ? null : tag)}
              />
              <button
                onClick={(event) => {
                  event.stopPropagation()
                  void deleteTag(tag)
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 opacity-0 transition-all hover:text-red-500 group-hover:opacity-100"
                title={`删除标签 ${tag}`}
              >
                <X size={14} />
              </button>
            </div>
          ))}

          <div className="px-2 pt-2">
            {isAddingTag ? (
              <div className="flex items-center gap-1 rounded-lg border border-brand/30 bg-white/60 p-1 shadow-sm">
                <input
                  autoFocus
                  value={newTagName}
                  onChange={(event) => setNewTagName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      void commitNewTag()
                    } else if (event.key === 'Escape') {
                      setIsAddingTag(false)
                    }
                  }}
                  placeholder="标签名..."
                  className="flex-1 bg-transparent px-2 py-1 text-xs text-slate-800 outline-none"
                />
                <button
                  onClick={() => void commitNewTag()}
                  className="p-1 text-brand hover:text-brand-dark"
                >
                  <Check size={14} />
                </button>
                <button onClick={() => setIsAddingTag(false)} className="p-1 text-slate-400 hover:text-red-500">
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsAddingTag(true)}
                className="w-full rounded-lg border border-dashed border-slate-300 py-1.5 text-[10px] font-medium text-slate-500 transition-all hover:border-brand/40 hover:bg-white/50 hover:text-brand"
                data-testid="add-tag-button"
              >
                + 新建标签
              </button>
            )}
          </div>
        </div>
      </nav>

      <div className="border-t border-black/5 p-4">
        <div className="flex w-full items-center gap-3 overflow-hidden rounded-lg bg-black/5 px-3 py-2">
          <User size={18} className="shrink-0 text-slate-400" />
          <span className="truncate text-[10px] font-mono text-slate-500">
            ID: {machineId || '初始化中...'}
          </span>
        </div>
      </div>
    </aside>
  )
}

function NavItem({
  icon,
  label,
  active = false,
  onClick,
  testId,
}: {
  icon: ReactNode
  label: string
  active?: boolean
  onClick?: () => void
  testId?: string
}) {
  return (
    <button
      onClick={onClick}
      className={`relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
        active
          ? 'font-semibold text-slate-900'
          : 'text-slate-500 hover:bg-black/5 hover:text-slate-800'
      }`}
      data-testid={testId}
    >
      {active && (
        <motion.div
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-xl bg-white/60 shadow-sm border border-white/80"
          initial={false}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
        />
      )}
      <div className="relative z-10 flex items-center gap-3">
        <span className={active ? 'text-brand drop-shadow-sm' : ''}>{icon}</span>
        <span className="text-sm tracking-wide">{label}</span>
      </div>
    </button>
  )
}

function TagItem({
  label,
  color,
  active = false,
  onClick,
}: {
  label: string
  color: string
  active?: boolean
  onClick?: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
        active ? 'bg-brand/10' : 'group hover:bg-black/5'
      }`}
    >
      <div className={`h-2 w-2 rounded-full ${color} shadow-sm`} />
      <span
        className={`text-sm ${
          active ? 'font-medium text-brand' : 'text-slate-500 group-hover:text-slate-800'
        }`}
      >
        {label}
      </span>
    </button>
  )
}
