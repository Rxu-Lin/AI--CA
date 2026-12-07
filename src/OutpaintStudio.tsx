import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Expand, RotateCcw, X } from 'lucide-react'
import GenerationSelect from './GenerationSelect'
import { anchoredInsets, geometryError, outpaintAnchor, outpaintPresets, outpaintSides, outpaintTargetSize, presetSize, sideLabels, flareModel,
  protectedRect, type OutpaintInsets, type OutpaintProvider, type OutpaintSettings, type OutpaintSide, type PixelSize } from './outpaint'
import './UpscaleStudio.css'
import './OutpaintStudio.css'

export type OutpaintSession = {
  ownerId: string; resultId?: string; sourceUrl: string; previewUrl: string; source: PixelSize
  initial: OutpaintSettings; previous?: { url: string; insets: OutpaintInsets }
}
const providerLabels = { apimart: 'API Mart', fal: 'fal', mock: '本地模拟' }
const grips = ['top', 'right', 'bottom', 'left', 'top-left', 'top-right', 'bottom-left', 'bottom-right']
const anchors = ['左上', '上', '右上', '左', '中心', '右', '左下', '下', '右下']
function Pixels({ label, value, min = 0, onChange }: { label: string; value: number; min?: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return <label className="outpaint-number"><span>{label}</span><input aria-label={label} type="number" min={min} step="1" value={text ?? value}
    onChange={e => { const raw = e.target.value; setText(raw); const v = Number(raw); if (raw && Number.isSafeInteger(v) && v >= min && v <= 99999) onChange(v) }}
    onBlur={() => setText(null)} /></label>
}

export default function OutpaintStudio({ session, currentMode, currentModel, onClose, onRun }: {
  session: OutpaintSession; currentMode: OutpaintProvider; currentModel: string; onClose: () => void
  onRun: (settings: OutpaintSettings) => string | undefined
}) {
  const { source, initial, previous } = session
  const [draft, setDraft] = useState(initial)
  const [submissionError, setSubmissionError] = useState('')
  useEffect(() => setSubmissionError(''), [draft])
  const [anchor, setAnchor] = useState(() => outpaintAnchor(initial.insets))
  const stage = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null)
  const [area, setArea] = useState({ width: 1, height: 1 })
  const [drag, setDrag] = useState<{ handle: string; x: number; y: number; insets: OutpaintInsets; scale: number; left: number; top: number } | null>(null)
  const { insets } = draft
  const target = outpaintTargetSize(source.width, source.height, insets)
  const scale = drag?.scale ?? Math.max(.001, Math.min((area.width - 64) / target.width, (area.height - 64) / target.height))
  const left = drag && drag.handle !== 'source' ? drag.left + (drag.insets.left - insets.left) * scale : (area.width - target.width * scale) / 2
  const top = drag && drag.handle !== 'source' ? drag.top + (drag.insets.top - insets.top) * scale : (area.height - target.height * scale) / 2
  const sameLayout = previous && outpaintSides.every(s => previous.insets[s] === insets[s])
  const side = sameLayout && draft.side && insets[draft.side] ? draft.side : undefined
  const protectedArea = protectedRect(source, insets, side)
  const error = geometryError(source, insets)
  const providerOptions: OutpaintProvider[] = ['apimart', 'fal']
  if (currentMode !== 'apimart' && currentMode !== 'fal') providerOptions.push(currentMode)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const trigger = document.activeElement
    panel.current?.focus()
    return () => { if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true }) }
  }, [])

  function updateInsets(next: OutpaintInsets, preset = 'free') { setDraft(d => ({ ...d, insets: next, preset, side: undefined })) }
  function resize(size: PixelSize, preset = 'free') { updateInsets(anchoredInsets(source, size, anchor.x, anchor.y), preset) }
  function begin(e: PointerEvent<HTMLElement>, handle: string) {
    if (e.button !== 0 || side) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ handle, x: e.clientX, y: e.clientY, insets: { ...insets }, scale, left, top })
  }
  function move(e: PointerEvent) {
    if (!drag) return
    const dx = Math.round((e.clientX - drag.x) / drag.scale), dy = Math.round((e.clientY - drag.y) / drag.scale)
    const next = { ...drag.insets }
    if (drag.handle === 'source') {
      const w = next.left + next.right, h = next.top + next.bottom
      next.left = Math.max(0, Math.min(w, next.left + dx)); next.right = w - next.left
      next.top = Math.max(0, Math.min(h, next.top + dy)); next.bottom = h - next.top
    } else {
      if (drag.handle.includes('left')) next.left = Math.max(0, next.left - dx)
      if (drag.handle.includes('right')) next.right = Math.max(0, next.right + dx)
      if (drag.handle.includes('top')) next.top = Math.max(0, next.top - dy)
      if (drag.handle.includes('bottom')) next.bottom = Math.max(0, next.bottom + dy)
    }
    setAnchor(outpaintAnchor(next, anchor))
    updateInsets(next, drag.handle === 'source' ? draft.preset : 'free')
  }
  return <div className="upscale-backdrop">
    <section className="upscale-studio outpaint-studio" role="dialog" aria-modal="true" aria-label="AI 扩图" ref={panel} tabIndex={-1}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); onClose() }
        if (e.key === 'Tab') {
          const focusable = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), textarea, input, [tabindex="0"]')
          if (!focusable?.length) return
          const first = focusable[0], last = focusable[focusable.length - 1]
          if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus() }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
        }
      }}>
      <header className="upscale-head"><div><Expand size={18}/><strong>AI 扩图</strong></div><button aria-label="关闭扩图" onClick={onClose}><X size={17}/></button></header>
      <div className="upscale-body">
        <main className="upscale-preview">
          <div className="outpaint-workspace" ref={stage} onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} onLostPointerCapture={() => setDrag(null)}>
            <div className="outpaint-paper" style={{ left, top, width: target.width * scale, height: target.height * scale }}>
              {side && previous && <img className="outpaint-previous" src={previous.url} alt="上次扩图" draggable={false}
                style={{ clipPath: 'inset(' + [protectedArea.y * scale, (target.width - protectedArea.x - protectedArea.width) * scale, (target.height - protectedArea.y - protectedArea.height) * scale, protectedArea.x * scale].map(v => v + 'px').join(' ') + ')' }} />}
              <img className="outpaint-original" src={session.previewUrl} alt="原图保护区域" draggable={false} onPointerDown={e => begin(e, 'source')}
                style={{ left: insets.left * scale, top: insets.top * scale, width: source.width * scale, height: source.height * scale }}/>
              {!side && grips.map(g => <span key={g} aria-hidden="true" className={'outpaint-grip grip-' + g} onPointerDown={e => begin(e, g)}/>)}
            </div>
          </div>
          <div className="upscale-preview-foot"><span>原图 {source.width} × {source.height} px</span><span>拖动外框扩展，拖动原图调整构图</span></div>
        </main>
        <aside className="upscale-settings">
          <section className="upscale-field"><label>输出尺寸</label>
            <GenerationSelect label="画面比例" menuLabel="扩图比例" value={draft.preset} options={outpaintPresets.map(value => ({ value, label: value === 'free' ? '自由尺寸' : value }))}
              onChange={p => p === 'free' ? setDraft(d => ({ ...d, preset: p })) : resize(presetSize(source, p), p)}/>
            <div className="outpaint-fields"><Pixels label="宽" value={target.width} min={source.width} onChange={width => resize({ ...target, width })}/>
              <Pixels label="高" value={target.height} min={source.height} onChange={height => resize({ ...target, height })}/></div>
          </section>
          <section className="upscale-field"><label>原图锚点</label><div className="outpaint-anchor" role="group" aria-label="原图锚点">{anchors.map((label, i) => {
            const x = i % 3 / 2, y = Math.floor(i / 3) / 2
            return <button type="button" key={label} aria-label={'锚点：' + label} title={label} aria-pressed={Math.abs(x - anchor.x) < .002 && Math.abs(y - anchor.y) < .002}
              onClick={() => { setAnchor({ x, y }); updateInsets(anchoredInsets(source, target, x, y), draft.preset) }}><i/></button>
          })}</div></section>
          <section className="upscale-field"><label>四边扩展 · px</label><div className="outpaint-fields">{outpaintSides.map(s =>
            <Pixels key={s} label={sideLabels[s] + '侧'} value={insets[s]} onChange={v => {
              const next = { ...insets, [s]: v }
              setAnchor(outpaintAnchor(next, anchor))
              updateInsets(next)
            }}/>)}</div></section>
          {sameLayout && <section className="upscale-field"><label>重新生成范围</label>
            <GenerationSelect label="重新生成范围" menuLabel="扩展区域" value={side || 'all'}
              options={[{ value: 'all', label: '所有扩展区域' }, ...outpaintSides.filter(s => insets[s] > 0).map(s => ({ value: s, label: '只重做' + sideLabels[s] + '侧' }))]}
              onChange={v => setDraft(d => ({ ...d, side: v === 'all' ? undefined : v as OutpaintSide }))}/></section>}
          <section className="upscale-field"><label>生成服务</label>
            <GenerationSelect label="生成服务" menuLabel="选择生成服务" value={draft.provider} options={providerOptions.map(value => ({ value, label: providerLabels[value] }))}
              onChange={v => setDraft(d => ({ ...d, provider: v as OutpaintProvider, model: v === 'apimart' || v === 'fal' ? flareModel : currentModel }))}/>
            {(draft.provider === 'apimart' || draft.provider === 'fal') && <GenerationSelect label="扩图模型" menuLabel="选择扩图模型" value={draft.model}
              options={[{ value: flareModel, label: 'GPT Image 2.6 Flare' }, { value: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst' }]}
              onChange={model => setDraft(d => ({ ...d, model }))}/>}</section>
          <label className="outpaint-description">扩展描述 <span>可选</span><textarea value={draft.prompt} rows={3} placeholder="自然延续背景，或描述新增区域的内容" onChange={e => setDraft(d => ({ ...d, prompt: e.target.value }))}/></label>
        </aside>
      </div>
      <footer className="upscale-foot"><button className="outpaint-reset" onClick={() => { setDraft(initial); setAnchor(outpaintAnchor(initial.insets)) }}><RotateCcw size={14}/>重置</button>
        <div><span role="status">{error || submissionError || (target.width + ' × ' + target.height + ' px')}</span>
          <button className="node-run-button" aria-label="运行扩图" disabled={!!error} onClick={() => setSubmissionError(onRun({ ...draft, side }) || '')}>Run</button></div></footer>
    </section>
  </div>
}
