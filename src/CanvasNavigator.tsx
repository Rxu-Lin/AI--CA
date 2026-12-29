import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ControlButton, useStore } from '@xyflow/react'
import { ArrowDown, ArrowUp, CornerDownLeft, FileText, Group, Image as ImageIcon, Search, Video, X } from 'lucide-react'
import type { WorkflowNode } from './App'
import { indexCanvas, navigationKey, searchCanvas } from './canvasSearch'
import './CanvasNavigator.css'

type Props = {
  nodes: WorkflowNode[]
  displayModel: (model: string) => string
  blocked: boolean
  onLocate: (nodeId: string) => void
  onFocusSelection: () => void
}

// Keep the floating tools in screen pixels without rerendering the graph as the user zooms.
function ScreenTools() {
  const zoom = useStore(s => s.transform[2])
  const canvas = useStore(s => s.domNode)
  useLayoutEffect(() => {
    if (canvas && zoom > 0) canvas.style.setProperty('--tool-scale', String(1 / zoom))
  }, [canvas, zoom])
  return null
}

function NodeFinder({ nodes, displayModel, onLocate, close }: Pick<Props, 'nodes' | 'displayModel' | 'onLocate'> & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(0)
  const [limit, setLimit] = useState(60)
  const index = useMemo(() => indexCanvas(nodes, displayModel), [nodes, displayModel])
  const matches = useMemo(() => searchCanvas(index, term), [index, term])
  const cursor = Math.min(active, matches.length - 1)
  const page = matches.slice(0, limit)
  useLayoutEffect(() => {
    const d = modal.current!
    d.showModal()
    field.current?.focus({ preventScroll: true })
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    document.getElementById(listId + '-' + cursor)?.scrollIntoView({ block: 'nearest' })
  }, [cursor, listId, term])
  function choose(id: string) {
    close()
    onLocate(id)
  }
  return createPortal(<dialog className="node-finder" aria-label="查找画布节点" ref={modal}
    onClick={e => { if (e.target === modal.current) close() }} onCancel={e => { e.preventDefault(); close() }}
    onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
    <div className="node-finder-body">
      <div className="node-finder-field">
        <Search size={19} />
        <input ref={field} role="combobox" aria-label="搜索节点" placeholder="搜索节点名、提示词或模型"
          value={term} aria-controls={listId} aria-expanded="true" aria-autocomplete="list"
          aria-activedescendant={cursor < 0 ? undefined : listId + '-' + cursor}
          onChange={e => { setTerm(e.target.value); setActive(0); setLimit(60) }}
          onKeyDown={e => {
            e.stopPropagation()
            if (e.nativeEvent.isComposing || !matches.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.max(0, Math.min(matches.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
              if (next >= limit) setLimit(limit + 60)
              setActive(next)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              choose(matches[cursor].id)
            }
          }} />
        <button type="button" aria-label="关闭搜索" onClick={close}><X size={17} /></button>
      </div>
      <div className="node-finder-list" role="listbox" id={listId} aria-label="搜索结果"
        onScroll={e => {
          const list = e.currentTarget
          if (limit < matches.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 50) setLimit(limit + 60)
        }}>
        {page.map((item, i) => {
          const Icon = item.kind === 'group' ? Group : item.kind.includes('video') ? Video : item.kind === 'prompt' ? FileText : ImageIcon
          const pos = item.prompts.toLowerCase().indexOf(term.trim().toLowerCase())
          return <button type="button" role="option" aria-selected={cursor === i} tabIndex={-1} key={item.id} id={listId + '-' + i}
            onMouseDown={e => e.preventDefault()} onClick={() => choose(item.id)}>
            <Icon size={17} />
            <span><strong>{item.name}</strong>
              {item.prompts && <small>{pos > 12 ? '…' + item.prompts.slice(pos - 12) : item.prompts}</small>}
            </span>
            <small>{item.label}</small>
          </button>
        })}
      </div>
      {!matches.length && <p>{nodes.length ? '未找到匹配节点，试试其他关键词。' : '画布中还没有节点。'}</p>}
      <footer>
        <span aria-live="polite">{matches.length} 个节点</span>
        <span><ArrowUp size={12}/><ArrowDown size={12}/>选择</span>
        <span><CornerDownLeft size={13}/>定位</span>
        <span>Esc 关闭</span>
      </footer>
    </div>
  </dialog>, document.body)
}

export default function CanvasNavigator({ nodes, displayModel, blocked, onFocusSelection, onLocate }: Props) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      const action = navigationKey(e)
      if (!action || blocked || open || document.querySelector('dialog[open]')) return
      if (e.target instanceof Element && e.target.closest('textarea, input:not([type="checkbox"]):not([type="range"]), select, [role="textbox"], [contenteditable="true"], #canvas-assistant')) return
      if (action === 'focus' && !nodes.some(node => node.selected)) return
      e.preventDefault()
      if (action === 'search') setOpen(true)
      else onFocusSelection()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [blocked, nodes, onFocusSelection, open])

  return <>
    <ScreenTools />
    <ControlButton className="canvas-search-trigger" title="查找节点 (Ctrl+F)" aria-label="查找节点"
      aria-haspopup="dialog" onClick={() => setOpen(true)}><Search size={16} /></ControlButton>
    {open && <NodeFinder nodes={nodes} displayModel={displayModel} onLocate={onLocate} close={() => setOpen(false)} />}
  </>
}
