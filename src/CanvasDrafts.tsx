import { useEffect, useRef, useState } from 'react'
import { AlertCircle, ChevronDown, FilePlus2, HardDrive, Trash2, X } from 'lucide-react'
import { deleteCanvasDraft, listCanvasDrafts, readCanvasDraft, type CanvasDraftMeta } from './canvasDraftStore'
import { claimDraft, type CanvasDraft, type DraftState } from './useCanvasDraft'
import './CanvasDrafts.css'

type DraftLease = NonNullable<Awaited<ReturnType<typeof claimDraft>>>
type Props = {
  state: DraftState
  dirty: boolean
  activeId: string
  flush: () => Promise<boolean>
  onOpen: (lease: DraftLease, draft: CanvasDraft) => Promise<void>
  onNew: () => Promise<void>
  disabled: boolean
}

export default function CanvasDrafts({ state, dirty, activeId, flush, onOpen, onNew, disabled }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [items, setItems] = useState<CanvasDraftMeta[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState('')
  const [opened, setOpened] = useState(false)
  const label = state.phase === 'error' ? '草稿保存失败' : state.phase === 'pending' ? '保存草稿中…'
    : state.phase === 'empty' ? '本机草稿' : dirty ? '草稿已存本机' : '项目已保存'
  const time = state.savedAt && new Date(state.savedAt).toLocaleTimeString('zh-CN', { hour12: false })
  useEffect(() => {
    if (!opened) return
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [opened])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { setError(e instanceof Error && e.message !== 'INDEXED_DB_UNAVAILABLE' ? e.message : '此浏览器暂时无法访问本机草稿，请保存 ZIP 项目包。') }
    finally { setBusy(false) }
  }
  function show() {
    setOpened(true)
    setDeleting('')
    void run(async () => {
      const ok = await flush()
      setItems(await listCanvasDrafts())
      if (!ok) setError('最新更改未能保存，请先另存 ZIP，或清理旧草稿后重试。')
    })
  }
  function access(id: string, remove = false) {
    void run(async () => {
      const lease = await claimDraft(id)
      if (!lease) throw new Error('草稿正在其他标签页中使用，请先关闭对应页面。')
      let applied = false
      try {
        if (remove) {
          await deleteCanvasDraft(id)
          setItems(entries => entries.filter(item => item.draftId !== id))
          setDeleting('')
        } else {
          const draft = await readCanvasDraft<CanvasDraft>(id)
          if (!draft) throw new Error('此草稿已不存在，请刷新草稿列表。')
          await onOpen(lease, draft)
          applied = true
          setOpened(false)
        }
      } finally { if (!applied) lease.release() }
    })
  }

  return <div className="save-state">
    <button type="button" className="draft-status" aria-label="打开本机草稿" aria-haspopup="dialog" disabled={disabled}
      title={state.error || (time ? '本机草稿保存于 ' + time + '，点击管理草稿' : '查看和管理本机草稿')} onClick={show}>
      {state.phase === 'error' ? <AlertCircle size={15}/> : <HardDrive size={15}/>}
      <span aria-live="polite">{label}</span>{time && <time>{time}</time>}<ChevronDown size={13}/>
    </button>
    {opened && <dialog className="draft-dialog" ref={dialog} aria-labelledby="draft-title"
      onCancel={event => { event.preventDefault(); if (!busy) setOpened(false) }}
      onClick={e => { if (e.target === dialog.current && !busy) setOpened(false) }}>
      <section>
        <header><h2 id="draft-title">本机草稿</h2>
          <button type="button" disabled={busy} aria-label="关闭本机草稿" onClick={() => setOpened(false)}><X size={17}/></button>
        </header>
        <p>草稿只保存在当前浏览器和网址下。换设备、清理浏览数据前，请保存 ZIP 项目包。远程素材可能过期。</p>
        <div className="draft-list">
          {items.map(item => <div className="draft-row" key={item.draftId}>
            {deleting === item.draftId ? <>
              <strong>永久删除“{item.projectName}”的本机草稿？</strong>
              <button disabled={busy} onClick={() => setDeleting('')}>取消</button>
              <button disabled={busy} onClick={() => access(item.draftId, true)}>确认删除</button>
            </> : <>
              <button className="draft-entry" disabled={busy || item.draftId === activeId} onClick={() => access(item.draftId)}>
                <strong>{item.projectName || '未命名项目'}</strong>
                <small>{new Date(item.updatedAt).toLocaleString('zh-CN')} · {item.nodeCount} 个节点</small>
              </button>
              {item.draftId === activeId ? <small>当前画布</small> :
                <button disabled={busy} aria-label={'删除草稿 ' + item.projectName} onClick={() => setDeleting(item.draftId)}><Trash2 size={15}/></button>}
            </>}
          </div>)}
          {!busy && !items.length && !error && <p>暂无草稿，开始编辑后会自动保存。</p>}
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={show}>{busy ? '处理中…' : '刷新列表'}</button>
          <button type="button" disabled={busy} onClick={() => void run(async () => { await onNew(); setOpened(false) })}>
            <FilePlus2 size={15}/>新建画布
          </button>
        </footer>
      </section>
    </dialog>}
  </div>
}
