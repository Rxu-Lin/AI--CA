import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Viewport } from '@xyflow/react'
import type { ProjectFile } from './App'
import { assistantId } from './assistantHistory'
import { readCanvasDraft, saveCanvasDraft } from './canvasDraftStore'
import { sameGraph } from './canvasUndo'

const sessionKey = 'canvas:active-draft:v1'
export type CanvasDraft = ProjectFile & { viewport?: Viewport; unsavedPackage: boolean; savedAt?: number }
export type DraftState = { phase: 'empty' | 'pending' | 'saved' | 'error'; savedAt?: number; error?: string }

function rememberedId() {
  try { return sessionStorage.getItem(sessionKey) } catch { return null }
}

function remember(id: string) {
  try { sessionStorage.setItem(sessionKey, id) } catch { /* The draft remains in the local list. */ }
}

// A duplicated tab inherits sessionStorage. Never let two pages overwrite one draft.
export async function claimDraft(id: string) {
  if (!navigator.locks) return { id, release: () => {} }
  return new Promise<{ id: string; release: () => void } | null>((resolve, reject) => {
    navigator.locks.request('canvas-draft:' + id, { ifAvailable: true }, lock => {
      if (!lock) { resolve(null); return }
      return new Promise<void>(release => resolve({ id, release }))
    }).catch(reject)
  })
}

export function draftViewport(value?: Viewport) {
  if (value && [value.x, value.y, value.zoom].every(Number.isFinite) && value.zoom >= 0.12 && value.zoom <= 2.4) return value
}

export function useCanvasDraft(project: ProjectFile, dirty: boolean, videoRecovery: ProjectFile | undefined,
  snapshot: (project: ProjectFile) => ProjectFile,
  restore: (draft: CanvasDraft) => void, notify: (message: string) => void, getViewport?: () => Viewport) {
  const [priorId] = useState(rememberedId)
  const [ready, setReady] = useState(false)
  const [state, setState] = useState<DraftState>({ phase: 'empty' })
  const [activeId, setActiveId] = useState('')
  const lock = useRef<Awaited<ReturnType<typeof claimDraft>>>(null)
  const previous = useRef<{project: ProjectFile; dirty: boolean} | null>(null)
  const viewport = useRef<Viewport | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)
  const pending = useRef(false)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const revision = useRef(0)
  const skipFirst = useRef(false)
  const onRestore = useRef(restore)
  const readViewport = useRef(getViewport)
  useLayoutEffect(() => {
    onRestore.current = restore
    readViewport.current = getViewport
  })

  const activate = useCallback((lease: NonNullable<typeof lock.current>, draft?: CanvasDraft) => {
    clearTimeout(timer.current)
    lock.current?.release()
    lock.current = lease
    revision.current++
    pending.current = false
    inFlight.current = null
    viewport.current = draftViewport(draft?.viewport)
    previous.current = null
    skipFirst.current = !!draft
    remember(lease.id)
    setActiveId(lease.id)
    setState(draft ? { phase: 'saved', savedAt: draft.savedAt } : { phase: 'empty' })
  }, [])

  useEffect(() => {
    let stopped = false
    async function start() {
      let lease: typeof lock.current = null
      try {
        const stored = priorId ? await readCanvasDraft<CanvasDraft>(priorId) : undefined
        if (stopped) return
        // A stale session snapshot must not attach paid tasks to an unrelated project.
        const draft = videoRecovery?.assistantProjectId && stored?.assistantProjectId &&
          videoRecovery.assistantProjectId !== stored.assistantProjectId ? undefined : stored
        lease = await claimDraft(draft && priorId ? priorId : assistantId())
        const duplicate = !lease
        if (!lease) lease = await claimDraft(assistantId())
        if (stopped) { lease?.release(); return }
        if (!lease) throw new Error()
        if (draft) onRestore.current(draft)
        activate(lease, videoRecovery || duplicate ? undefined : draft)
        if (draft && !videoRecovery) notify(duplicate ? '原草稿在其他标签页打开，已恢复为独立副本。' : '已恢复本机草稿。')
      } catch {
        lease?.release()
        if (!stopped) {
          activate({ id: assistantId(), release: () => {} })
          notify('未能读取本机草稿，原有草稿已保留。可从右上角重新打开。')
        }
      } finally {
        if (!stopped) setReady(true)
      }
    }
    void start()
    const release = (event: PageTransitionEvent) => { if (!event.persisted) lock.current?.release() }
    window.addEventListener('pagehide', release)
    return () => {
      stopped = true
      window.removeEventListener('pagehide', release)
      clearTimeout(timer.current)
      lock.current?.release()
    }
  }, [activate, notify, priorId, videoRecovery])

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current)
    const source = previous.current
    const lease = lock.current
    if (!pending.current || !source || !lease) return inFlight.current ?? Promise.resolve(true)
    pending.current = false
    const token = revision.current
    const save = async () => {
      try {
        const draft: CanvasDraft = {
          ...snapshot(source.project), viewport: draftViewport(readViewport.current?.()) ?? viewport.current,
          unsavedPackage: source.dirty, savedAt: Date.now(),
        }
        const meta = await saveCanvasDraft(lease.id, draft)
        if (revision.current === token) setState({ phase: 'saved', savedAt: meta.updatedAt })
        return true
      } catch (err) {
        if (revision.current === token) {
          const error = err instanceof Error && err.name === 'QuotaExceededError'
            ? '本机存储空间不足，请保存 ZIP 并清理旧草稿。'
            : '草稿未能保存在此浏览器，请先保存 ZIP 项目包。'
          pending.current = true
          setState({ phase: 'error', error })
          notify(error)
        }
        return false
      } finally {
        if (revision.current === token) inFlight.current = null
      }
    }
    inFlight.current = save()
    return inFlight.current
  }, [notify, snapshot])

  const schedule = useCallback(() => {
    revision.current++
    pending.current = true
    setState(current => current.phase === 'pending' ? current : { phase: 'pending' })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 400)
  }, [flush])
  useLayoutEffect(() => {
    if (!ready) return
    const before = previous.current
    // Save submission/receipt checkpoints promptly, even during a long pointer drag.
    const receiptChanged = project.nodes.some(node => (node.data.imagePending || node.data.videoPending) &&
      !before?.project.nodes.some(old => old.id === node.id && old.data.imagePending === node.data.imagePending &&
        old.data.videoPending === node.data.videoPending))
    if (!receiptChanged && project.nodes.some(node => node.dragging)) return
    previous.current = { project, dirty }
    if (skipFirst.current) { skipFirst.current = false; return }
    if (!before && !dirty && !project.nodes.length && !project.history.length && project.projectName === '未命名项目') return
    if (!before || before.dirty !== dirty || before.project.projectName !== project.projectName ||
        before.project.history !== project.history || !sameGraph(before.project, project, true)) {
      schedule()
      if (receiptChanged) void flush()
    }
  }, [activeId, dirty, project, ready, schedule, flush])

  const moveEnd = useCallback((_: unknown, next: Viewport) => {
    const last = viewport.current
    viewport.current = next
    if (!previous.current?.project.nodes.length) return
    if (last && last.x === next.x && last.y === next.y && last.zoom === next.zoom) return
    schedule()
  }, [schedule])

  useEffect(() => {
    const save = () => { if (pending.current) void flush() }
    const hidden = () => { if (document.visibilityState === 'hidden') save() }
    const warn = (event: BeforeUnloadEvent) => {
      if (!pending.current && !inFlight.current) return
      save()
      event.preventDefault()
      event.returnValue = true
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', save)
    window.addEventListener('beforeunload', warn)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', save)
      window.removeEventListener('beforeunload', warn)
    }
  }, [flush])

  return { ready, state, activeId, activate, flush, moveEnd }
}
