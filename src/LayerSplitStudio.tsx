import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Download, Eye, EyeOff, Layers, Loader2, LockKeyhole, Plus, Redo2, RotateCcw, Undo2, UnlockKeyhole, WandSparkles, X } from 'lucide-react'
import UnifiedRange from './UnifiedRange'
import GenerationSelect from './GenerationSelect'
import { exportLayerPngs, exportLayerPsd, loadLayerImage, moveRasterLayer, type LayerDocument, type LayerSplitJob, type RasterLayer } from './layerDocument'
import { apiMartNanoBanana3Model, nanoDecompositionModel } from './falImageModels'
import { falConfigLabel, falConfigReady } from './falConfig'
import { useFalConfig } from './useFalConfig'
import FalServiceStatus from './FalServiceStatus'
import FineLayerEditor from './FineLayerEditor'
import LayerLayoutStage from './LayerLayoutStage'
import { identityTransform, withLayerLocks, type LayerTransform } from './layerLayout'
import { emptyFineDraft, undoLayerFill, type FineLayerDraft } from './fineLayerDocument'
import { splitLayerLimits, type FillProvider, type LayerFillOptions, type SplitProvider } from './layerFill'
import type { LayerSplitInput } from './layerSplitClient'
import './LayerSplitStudio.css'

type Props = {
  sourceImageUrl: string
  sourceVersion?: number
  sourceName: string
  document?: LayerDocument
  job?: LayerSplitJob
  running: boolean
  progress?: string
  error?: string
  fill: LayerFillOptions
  fineDraft?: FineLayerDraft
  onFineDraft?: (draft?: FineLayerDraft) => void
  onCreateFine?: (doc: LayerDocument) => Promise<void>
  onRun: (input: LayerSplitInput) => Promise<void>
  onResume: () => void
  onSave: (doc: LayerDocument) => Promise<void>
  onExtract: (layer: RasterLayer, doc: LayerDocument) => Promise<void>
  onClose: () => void
  onOpenApiSettings: (provider: FillProvider) => void
}

export default function LayerSplitStudio(props: Props) {
  const [doc, setDoc] = useState(() => props.document && withLayerLocks(props.document))
  const saved = useRef(doc)
  const lastSent = useRef<LayerDocument | undefined>(undefined)
  const history = useRef<{ past: LayerDocument[]; future: LayerDocument[] }>({ past: [], future: [] })
  const [view, setView] = useState<'layers' | 'fine'>(props.fineDraft || !props.document && !props.job ? 'fine' : 'layers')
  const [fineDraft, setFineDraft] = useState(props.fineDraft)
  const [fineLocked, setFineLocked] = useState(false)
  const [fineWorking, setFineWorking] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [selectedId, setSelectedId] = useState(props.document?.layers.at(-1)?.id || '')
  const martJob = props.job?.model === apiMartNanoBanana3Model.id
  const nanoJob = martJob || props.job?.model === nanoDecompositionModel ? props.job : undefined
  const pendingLegacyJob = Boolean(props.job && !doc && !nanoJob)
  const splitServices = props.fill.services.filter(service => service.value !== 'openai')
  const [provider, setProvider] = useState<SplitProvider>(() => {
    if (props.job) return martJob ? 'apimart' : 'fal'
    const initial = props.fill.initial.provider
    if (initial === 'openai') return props.fill.apiMart.apiKey.trim() ? 'apimart' : 'fal'
    return initial
  })
  const mart = provider === 'apimart'
  const { min, max } = splitLayerLimits[provider]
  const providerLabel = mart ? 'API Mart' : 'fal'
  const [numLayers, setNumLayers] = useState(nanoJob?.numLayers ?? 4)
  const [layerText, setLayerText] = useState(nanoJob?.layerDescriptions?.join('\n') || '')
  const descriptions = layerText.split('\n').map(line => line.trim()).filter(Boolean)
  const targetLayers = Math.max(min, Math.min(max, descriptions.length || numLayers))
  const descriptionError = descriptions.length && (descriptions.length < min || descriptions.length > max || descriptions.some(line => line.length > 200))
    ? `请填写 ${min}–${max} 行描述，每行最多 200 字。` : ''
  const [caption, setCaption] = useState(props.job?.caption || '')
  const fal = useFalConfig()
  const [splitSettingsOpen, setSplitSettingsOpen] = useState(!props.document)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [action, setAction] = useState('')
  const [previewMode, setPreviewMode] = useState<'flat' | 'explode' | 'original'>('flat')
  const [depth, setDepth] = useState(48)
  const [sourceSize, setSourceSize] = useState<{ width: number; height: number } | null>(null)
  const [sourceError, setSourceError] = useState('')
  const dialogRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageSize, setStageSize] = useState({ width: 600, height: 500 })
  const closingRef = useRef(false)
  const busy = props.running || Boolean(action)
  const settingsLocked = busy || Boolean(props.job && !doc)
  const selected = doc?.layers.find(layer => layer.id === selectedId)
  const ready = mart ? Boolean(props.fill.apiMart.apiKey.trim() && props.fill.apiMart.endpoint.trim()) : falConfigReady(fal)
  const providerStatus = mart ? (ready ? '已配置' : '未配置') : falConfigLabel(fal)

  useEffect(() => {
    let cancelled = false
    void loadLayerImage(props.sourceImageUrl).then(image => {
      if (!cancelled) setSourceSize({ width: image.naturalWidth, height: image.naturalHeight })
    }).catch(reason => { if (!cancelled) setSourceError(reason.message) })
    return () => { cancelled = true }
  }, [props.sourceImageUrl])
  useEffect(() => {
    const next = props.document && withLayerLocks(props.document)
    if (props.document !== lastSent.current) history.current = { past: [], future: [] }
    saved.current = next
    setDoc(next)
    setSelectedId(current => props.document?.layers.some(layer => layer.id === current) ? current : props.document?.layers.at(-1)?.id || '')
    setDirty(false)
    if (props.document) setSplitSettingsOpen(false)
  }, [props.document])
  useEffect(() => {
    const previous = window.document.activeElement as HTMLElement | null
    dialogRef.current?.focus()
    return () => previous?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect
      setStageSize({ width, height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [view])

  function change(next: LayerDocument) {
    if (!doc || next === doc) return
    history.current = { past: [...history.current.past.slice(-39), doc], future: [] }
    setDoc(next); setDirty(next !== saved.current); setNotice('')
  }
  function stepHistory(redo: boolean) {
    if (!doc || busy) return
    const { past, future } = history.current
    const next = (redo ? future : past).at(-1)
    if (!next) return
    history.current = redo ? { past: [...past, doc], future: future.slice(0, -1) } : { past: past.slice(0, -1), future: [...future, doc] }
    setDoc(next); setDirty(next !== saved.current); setNotice('')
  }
  async function saveChanges(next: LayerDocument) {
    lastSent.current = next
    await props.onSave(next)
    saved.current = next; setDirty(false)
  }
  function transformLayer(id: string, transform: LayerTransform) {
    const layer = doc?.layers.find(item => item.id === id)
    if (!doc || !layer || layer.locked || busy) return
    const old = layer.transform ?? identityTransform
    if (transform.x === old.x && transform.y === old.y && transform.scale === old.scale) return
    change({ ...doc, layers: doc.layers.map(item => item.id === id ? { ...item, transform } : item) })
  }
  function updateLayer(patch: Partial<RasterLayer>) {
    if (doc) change({ ...doc, layers: doc.layers.map(layer => layer.id === selectedId ? { ...layer, ...patch } : layer) })
  }
  async function perform(label: string, work: () => Promise<void>) {
    if (action) return
    setAction(label); setError(''); setNotice('')
    try { await work() } catch (reason) { setError(reason instanceof Error ? reason.message : '操作失败，请重试。') }
    finally { setAction('') }
  }
  async function close() {
    if (closingRef.current || action || fineLocked) return
    closingRef.current = true
    try {
      if (doc && dirty) {
        setAction('保存'); await saveChanges(doc)
      }
      props.onClose()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败，图层调整仍保留在当前窗口。') }
    finally { closingRef.current = false; setAction('') }
  }
  function updateFineDraft(next?: FineLayerDraft) { setFineDraft(next); props.onFineDraft?.(next) }
  async function completeFine(next: LayerDocument) {
    if (fineDraft?.targetLayerId && doc) {
      await props.onSave(next)
      setDoc(withLayerLocks(next)); setDirty(false)
      updateFineDraft(undefined); setView('layers'); setNotice('补全已应用，可撤销本次补全。')
    } else {
      if (!props.onCreateFine) throw new Error('无法保存精细分层结果，请重新打开编辑器。')
      await props.onCreateFine(next)
      updateFineDraft(undefined); setView('layers')
    }
  }
  const serviceStatus = <FalServiceStatus onOpenSettings={() => props.onOpenApiSettings('fal')} />
  async function run() {
    await perform('提交', async () => {
      if (!ready) throw new Error(`请先在顶部 API 设置中配置 ${providerLabel}。`)
      if (doc && dirty) await saveChanges(doc)
      const source = await loadLayerImage(props.sourceImageUrl)
      if (source.naturalWidth * source.naturalHeight > 16_777_216) throw new Error('请使用不超过 1600 万像素的图片。')
      const canvas = window.document.createElement('canvas')
      canvas.width = source.naturalWidth; canvas.height = source.naturalHeight
      canvas.getContext('2d')!.drawImage(source, 0, 0)
      await props.onRun({
        imageUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height,
        provider, numLayers: targetLayers, caption, ...(descriptions.length ? { layerDescriptions: descriptions } : {}),
      })
    })
  }
  const size = doc || sourceSize
  return (
    <div className="layer-split-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) void close() }}>
      <section className="layer-split-studio" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="layer-split-title" tabIndex={-1}
        onKeyDown={event => {
          if (doc && view === 'layers' && previewMode !== 'original' && (event.ctrlKey || event.metaKey) && !event.altKey &&
            !(event.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]') && ['z', 'y'].includes(event.key.toLowerCase())) {
            event.preventDefault(); event.stopPropagation(); stepHistory(event.shiftKey || event.key.toLowerCase() === 'y')
          }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); void close() }
          if (event.key === 'Tab') {
            const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') || []).filter(item => item.getClientRects().length)
            const first = items[0], last = items.at(-1)
            if (event.shiftKey && (window.document.activeElement === first || window.document.activeElement === dialogRef.current)) { event.preventDefault(); last?.focus() }
            else if (!event.shiftKey && window.document.activeElement === last) { event.preventDefault(); first?.focus() }
          }
        }}>
        <header className="layer-split-head">
          <div><Layers size={20} /><div><h2 id="layer-split-title">图层拆分{props.sourceVersion && ` · 版本 ${props.sourceVersion}`}</h2><p>将一张画面，变成可独立编辑的透明图层</p></div></div>
          <button type="button" aria-label="关闭图层拆分" onClick={() => void close()} disabled={Boolean(action) || fineLocked}><X size={20} /></button>
        </header>
        <nav className="layer-split-mode" aria-label="分层方式">
          <button type="button" aria-pressed={view === 'fine'} disabled={busy || fineWorking} onClick={() => { if (!fineDraft) updateFineDraft(emptyFineDraft(undefined, props.fill.initial)); setView('fine') }}>精细分层 <span>SAM 3</span></button>
          <button type="button" aria-pressed={view === 'layers'} disabled={fineWorking} onClick={() => setView('layers')}>
            {doc ? '图层管理 / PSD' : pendingLegacyJob ? '分层任务' : 'Nano Banana 3 自动分层'}
          </button>
          {view === 'fine' && fineDraft?.targetLayerId && !fineWorking && <button type="button" disabled={Boolean(fineDraft.pending || fineDraft.resultDocument)} onClick={() => updateFineDraft(emptyFineDraft(undefined, props.fill.initial))}>重新从原图分层</button>}
        </nav>
        {view === 'fine' ? <FineLayerEditor
          key={fineDraft?.targetLayerId || 'source'}
          sourceImageUrl={props.sourceImageUrl} document={doc} draft={fineDraft} serviceStatus={serviceStatus} ready={falConfigReady(fal)}
          fill={props.fill} onOpenApiSettings={props.onOpenApiSettings} onExtract={props.onExtract}
          onDraft={updateFineDraft} onComplete={completeFine} onLockChange={setFineLocked} onWorkingChange={setFineWorking}
        /> : <>
        <div className="layer-split-body">
          <div className="layer-split-workspace">
            <div className="layer-split-preview-toolbar">
              <div className="layer-split-tabs" aria-label="预览方式">
                <button type="button" aria-pressed={!doc || previewMode === 'flat'} onClick={() => setPreviewMode('flat')}>{doc ? '2D 编辑' : '待拆分原图'}</button>
                {doc && <>
                  <button type="button" aria-pressed={previewMode === 'explode'} onClick={() => setPreviewMode('explode')}><Layers size={13} />图层展开</button>
                  <button type="button" aria-pressed={previewMode === 'original'} onClick={() => setPreviewMode('original')}>原图对比</button>
                </>}
              </div>
              <div className="layer-layout-actions">
                {doc && previewMode !== 'original' && <>
                  <button type="button" title="撤销" aria-label="撤销图层调整" disabled={busy || !history.current.past.length} onClick={() => stepHistory(false)}><Undo2 size={15} /></button>
                  <button type="button" title="重做" aria-label="重做图层调整" disabled={busy || !history.current.future.length} onClick={() => stepHistory(true)}><Redo2 size={15} /></button>
                </>}
                <span>{size ? `${size.width} × ${size.height}` : '正在读取…'}</span>
              </div>
            </div>
            <div className="layer-split-stage" ref={stageRef}>
              {doc && <LayerLayoutStage doc={doc} stageSize={stageSize} selectedId={selectedId} onSelect={setSelectedId} onTransform={transformLayer}
                exploded={previewMode === 'explode'} depth={depth} disabled={busy} hidden={previewMode === 'original'} />}
              {(!doc || previewMode === 'original') && <div className="layer-split-image" style={{ aspectRatio: size ? `${size.width}/${size.height}` : '1', width: Math.max(1, Math.min(stageSize.width, stageSize.height * (size ? size.width / size.height : 1))) }}>
                <img src={props.sourceImageUrl} alt="拆分原图" draggable={false} />
              </div>}
              {props.running && <div className="layer-split-progress" role="status"><Loader2 size={20} className="export-spinner" /><strong>{props.progress || '正在拆分图层…'}</strong><span>可以关闭窗口，结果会保留在画布中</span></div>}
            </div>
            <div className="layer-split-caption layer-layout-caption"><span>{props.sourceName}</span>
              {doc && previewMode === 'explode' ? <label className="layer-layout-depth">层间距
                <UnifiedRange aria-label="层间距" min={0} max={100} value={depth} onValueChange={setDepth} /><output>{depth} px</output>
              </label> : <span>{doc && previewMode !== 'original' ? '拖动可见元素移动 · 拖动角点等比缩放' : '透明区域以棋盘格显示'}</span>}
            </div>
          </div>
          <aside className="layer-split-inspector">
            <section className="layer-split-settings">
              {pendingLegacyJob ? serviceStatus : <div className="fine-fill-field layer-split-provider">
                <div className="layer-split-section-title">
                  <strong>分层 API</strong>
                  <button type="button" disabled={busy} onClick={() => props.onOpenApiSettings(provider)}>
                    {providerStatus} · API 设置
                  </button>
                </div>
                <GenerationSelect label="分层 API" menuLabel="选择分层服务" value={provider} options={splitServices}
                  disabled={settingsLocked} onChange={value => { setProvider(value as SplitProvider); setError('') }} />
                {mart && !settingsLocked && <span>按 7 张预扣，完成后按实际用量结算</span>}
                {!mart && fal.authError && <p className="layer-split-help" role="alert">{fal.authError}</p>}
              </div>}
              {!pendingLegacyJob && <div className="layer-split-section-title"><button type="button" className="layer-split-settings-toggle" aria-expanded={splitSettingsOpen} onClick={() => setSplitSettingsOpen(!splitSettingsOpen)}><strong>拆分设置</strong><ChevronDown size={13} /></button></div>}
              {!pendingLegacyJob && splitSettingsOpen && <>
              <p className="layer-split-model">Nano Banana 3 <span>2K · PNG</span></p>
              <label className="layer-split-range-label">目标图层数（含背景）<output>{descriptions.length || targetLayers}</output></label>
              <UnifiedRange aria-label="目标图层数" min={min} max={max} step={1} value={targetLayers} disabled={settingsLocked || Boolean(descriptions.length)} onValueChange={setNumLayers} />
              <label className="layer-split-description">图层描述 <span>可选 · 每行一层，背景在前</span>
                <textarea aria-label="图层描述" placeholder={'背景与台面\n主体产品\n前景装饰'} disabled={settingsLocked} value={layerText} maxLength={1500} onChange={event => setLayerText(event.target.value)} />
              </label>
              {descriptionError && <p className="layer-split-help" role="alert">{descriptionError}</p>}
              <label className="layer-split-description">画面描述 <span>可选</span><textarea placeholder="描述主体、背景及被遮挡内容，帮助模型理解画面" maxLength={2000} value={caption} disabled={settingsLocked} onChange={event => setCaption(event.target.value)} /></label>
              <p className="layer-split-help">按画面结构自动拆分，实际图层数量以模型返回为准。文字会保留为像素图层。</p>
              </>}
            </section>
            {doc ? <section className="layer-split-layers">
              {martJob && nanoJob && doc.layers.length !== nanoJob.numLayers && <p className="layer-split-help">目标为 {nanoJob.numLayers} 层，API Mart 实际返回 {doc.layers.length} 层，已全部保留。</p>}
              <div className="layer-split-section-title"><strong>图层 <span>{doc.layers.length}</span></strong><span>由上到下</span></div>
              <div className="layer-split-layer-list">
                {[...doc.layers].reverse().map(layer => <div className={`layer-split-layer ${layer.id === selectedId ? 'active' : ''}`} key={layer.id}>
                  <button type="button" className="layer-split-visibility" disabled={busy} aria-label={`${layer.visible ? '隐藏' : '显示'}${layer.name}`} aria-pressed={layer.visible} onClick={() => change({ ...doc, layers: doc.layers.map(item => item.id === layer.id ? { ...item, visible: !item.visible } : item) })}>{layer.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button>
                  <button type="button" className="layer-split-layer-pick" disabled={busy} aria-pressed={layer.id === selectedId} onClick={() => setSelectedId(layer.id)}><img src={layer.imageUrl} alt="" /><span>{layer.name}</span></button>
                  <button type="button" className="layer-split-visibility" disabled={busy} aria-label={`${layer.locked ? '解锁' : '锁定'}${layer.name}`} title={layer.locked ? '解锁位置和大小' : '锁定位置和大小'} aria-pressed={Boolean(layer.locked)} onClick={() => change({ ...doc, layers: doc.layers.map(item => item.id === layer.id ? { ...item, locked: !item.locked } : item) })}>{layer.locked ? <LockKeyhole size={14} /> : <UnlockKeyhole size={14} />}</button>
                </div>)}
              </div>
              {selected && <div className="layer-split-layer-controls">
                <label>图层名称<input value={selected.name} maxLength={80} disabled={busy} onChange={event => updateLayer({ name: event.target.value || '未命名图层' })} /></label>
                <button type="button" className="fine-layer-wide" disabled={busy || selected.locked || !selected.transform} onClick={() => updateLayer({ transform: undefined })}><RotateCcw size={14} />还原位置和大小</button>
                <div className="layer-split-order">
                  <button type="button" aria-label="上移图层" disabled={busy || doc.layers.at(-1)?.id === selectedId} onClick={() => change(moveRasterLayer(doc, selectedId, 1))}><ArrowUp size={15} />上移</button>
                  <button type="button" aria-label="下移图层" disabled={busy || doc.layers[0]?.id === selectedId} onClick={() => change(moveRasterLayer(doc, selectedId, -1))}><ArrowDown size={15} />下移</button>
                </div>
                <label className="layer-split-range-label">不透明度<output>{Math.round(selected.opacity * 100)}%</output></label>
                <UnifiedRange aria-label="图层不透明度" min={0} max={100} value={Math.round(selected.opacity * 100)} disabled={busy} onValueChange={value => updateLayer({ opacity: value / 100 })} />
                <button type="button" className="layer-split-extract" disabled={busy} onClick={() => void perform('提取', async () => { await props.onExtract(selected, doc); setNotice(`已将“${selected.name}”添加到画布。`) })}><Plus size={14} />提取此图层到画布</button>
                <button type="button" className="fine-layer-wide" disabled={busy || Boolean(fineDraft?.pending || fineDraft?.resultDocument)} onClick={() => { updateFineDraft(emptyFineDraft(selected.id, doc.lastFill ?? props.fill.initial)); setView('fine') }}><WandSparkles size={14} />补全此图层</button>
                {doc.fillUndo && <button type="button" className="fine-layer-wide" disabled={busy} onClick={() => void perform('撤销补全', async () => { const restored = undoLayerFill(doc); await props.onSave(restored); setDoc(restored); setDirty(false); setNotice('已恢复补全前的图层像素。') })}><RotateCcw size={14} />撤销上次补全</button>}
              </div>}
              {doc.nativeWidth && (doc.nativeWidth !== doc.width || doc.nativeHeight !== doc.height) && <p className="layer-split-help">模型输出 {doc.nativeWidth} × {doc.nativeHeight}，已映射至原图尺寸。PSD 保留画布尺寸，细节取决于模型输出。</p>}
            </section> : <div className="layer-split-empty"><Layers size={28} /><strong>图层将在这里出现</strong><p>从 4 层开始，拆分后可调整图层顺序、可见性和透明度。</p></div>}
          </aside>
        </div>
        {(error || props.error || sourceError) && <div className="layer-split-error" role="alert">{error || props.error || sourceError}</div>}
        <footer className="layer-split-foot">
          <span className="layer-split-foot-note" role="status">{action ? `正在${action}…` : notice || (dirty ? '图层已调整，关闭窗口时自动保存' : doc ? '透明图层可导出为 PSD 或 PNG 图层包' : !ready ? `请先配置 ${providerLabel} 接口` : props.job ? '分层任务已提交，可继续获取结果' : 'Run 将提交一次图层拆分任务')}</span>
          <div>
            {doc && <>
              <button type="button" disabled={busy || !dirty} onClick={() => void perform('保存', async () => { await saveChanges(doc); setNotice('图层调整已保存。') })}>保存到画布</button>
              <button type="button" disabled={busy} onClick={() => void perform('导出 PNG', () => exportLayerPngs(doc, props.sourceName))}>PNG 图层</button>
              <button type="button" className="layer-split-export" disabled={busy} onClick={() => void perform('导出 PSD', () => exportLayerPsd(doc, props.sourceName))}><Download size={14} />导出 PSD</button>
            </>}
            {props.job && !doc && !props.running ? <button type="button" disabled={Boolean(action) || !ready} onClick={() => { setError(''); props.onResume() }}>继续获取结果</button> : <button className="layer-split-run" type="button" disabled={busy || !sourceSize || !ready || Boolean(sourceError || descriptionError)} title={doc ? '基于原图重新拆分，将创建新的结果节点' : '运行图层拆分'} aria-label={doc ? '重新拆分图层' : '运行图层拆分'} onClick={() => void run()}>{busy ? <Loader2 size={16} className="export-spinner" /> : 'Run'}</button>}
          </div>
        </footer>
        </>}
      </section>
    </div>
  )
}
