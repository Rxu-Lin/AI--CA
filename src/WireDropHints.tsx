import { useLayoutEffect } from 'react'
import { useStore, useStoreApi } from '@xyflow/react'
import { wirePair, type WirePair } from './wireDrop'

type WireDropHintsProps = {
  check: (wire: WirePair) => string | null
  onCancelDrag: () => void
}

// React Flow owns the pointer position and snapping. Subscribe only to zoom and
// the origin port, so moving a wire never re-renders the canvas or scans its DOM.
export default function WireDropHints({ check, onCancelDrag }: WireDropHintsProps) {
  const store = useStoreApi()
  const zoom = useStore(state => state.transform[2])
  const start = useStore(state => state.connection.fromHandle ?? state.connectionClickStartHandle)

  useLayoutEffect(() => {
    // React Flow measures the connection radius in flow coordinates.
    store.setState({ connectionRadius: 20 / zoom })
  }, [store, zoom])

  useLayoutEffect(() => {
    const { domNode, connection, connectionClickStartHandle } = store.getState()
    if (!start || !domNode) return
    if (connection.fromHandle && connectionClickStartHandle) store.setState({ connectionClickStartHandle: null })

    const handles = domNode.querySelectorAll<HTMLElement>('.node-handle')
    for (const handle of handles) {
      const { nodeid: nodeId, handleid: id } = handle.dataset
      if (!nodeId) continue
      const type = handle.classList.contains('source') ? 'source' : 'target'
      if (nodeId === start.nodeId && id === start.id && type === start.type) {
        handle.dataset.wireDrop = 'start'
        continue
      }
      const pair = wirePair(start, { type, nodeId, id })
      const reason = pair ? check(pair) : '请连接输出与输入接口。'
      const enabled = handle.matches('.connectable.connectableend')
      handle.dataset.wireDrop = !reason && enabled ? 'ready' : 'blocked'
      if (reason) handle.dataset.wireReason = reason
    }

    const cancelClick = () => store.setState({ connectionClickStartHandle: null })
    const outsidePort = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('.node-handle')) cancelClick()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      cancelClick()
      if (store.getState().connection.fromHandle) {
        onCancelDrag()
        store.getState().cancelConnection()
      }
    }
    document.addEventListener('pointerdown', outsidePort, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outsidePort, true)
      document.removeEventListener('keydown', escape, true)
      for (const handle of handles) {
        delete handle.dataset.wireDrop
        delete handle.dataset.wireReason
      }
    }
  }, [store, start, check, onCancelDrag])

  return null
}
