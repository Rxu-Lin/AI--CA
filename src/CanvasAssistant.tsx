import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import { ArrowUp, ArrowUpRight, AtSign, Check, ChevronDown, ChevronLeft, Copy, FilePenLine, History, Image as ImageIcon,
  Lightbulb, LoaderCircle, MessageSquarePlus, PanelRightClose, ScanSearch, Settings2, Slash, Sparkles, Square, Trash2,
  Undo2, WandSparkles, X } from 'lucide-react'
import { imageAsDataUrl } from './imageDownload'
import { assistantContext, assistantPhotos, assistantPlan, type AssistantCanvas, type AssistantPlan, type CanvasPhoto } from './assistantCanvas'
import { parseAssistantReply, prepareAssistantImage, streamAssistant, type AssistantProvider, type AssistantRequest } from './assistantClient'
import { assistantId, conversationContext, newConversation, readConversations, saveConversations, type ChatTurn, type Conversation } from './assistantHistory'
import { skillInstruction, type AssistantSkill } from './assistantSkills'
import './CanvasAssistant.css'

type Props = {
  canvas: AssistantCanvas
  project: string
  provider: AssistantProvider
  ready: boolean
  openAINotice: string
  martKey: string
  skills: AssistantSkill[]
  onSettings: () => void
  onClose: () => void
  onUse: (prompt: string, plan: AssistantPlan, create: boolean) => { message: string; undo?: () => void }
}
const actions = [
  { title: '优化提示词', sub: '保留原意，补充细节', icon: WandSparkles,
    text: '根据当前模型和素材优化提示词，保留主体、构图、品牌标识和我指定的限制，给出可直接使用的提示词。' },
  { title: '分析参考图', sub: '解读构图、材质与光影', icon: ImageIcon,
    text: '分析每张图的构图、材质和布光，按图片分工整合为一段可直接使用的提示词。' },
  { title: '创意方案', sub: '探索不同的视觉方向', icon: Lightbulb,
    text: '提供三个有明显区别的创意方向，说明各自的场景和布光，并为最推荐的方向写一段完整提示词。' },
  { title: '生成诊断', sub: '比较参考图和生成结果', icon: ScanSearch,
    text: '对比生成结果、参考图和原提示词，指出具体偏差和可能原因，给出修正后的完整提示词。' },
]
const refinements = [
  ['精简提示词', '精简提示词，删除重复和冲突的表述，保留关键约束。'],
  ['增强细节', '补充主体细节、构图和空间层次，不擅自增加额外物体。'],
  ['商业摄影', '用商业摄影语言优化镜头、布景和布光，保留产品原始角度和标识。'],
  ['材质与光影', '加强材质、光线方向、反射和接触阴影的描述，避免过度锐化和塑料感。'],
  ['提高还原度', '严格区分每张参考图的用途，明确需要保留的造型、比例与配色。'],
  ['中译英', '将提示词写成准确自然的英文。保留图片中的原文、品牌文字和所有 @ 引用。'],
  ['适配当前模型', '按当前生成模型和画幅优化提示词的结构和措辞，保留原有约束。'],
]
const roleOptions = ['参考图', '主体', '构图', '风格', '灯光', '材质', '生成结果']
const limit = 6

function photoLabel(photo: CanvasPhoto) {
  return photo.token + ' · ' + photo.role + (photo.version ? ' · 版本 ' + photo.version : '')
}

function Reply({ turn, pending, busy, canApply, onUse }: {
  turn: ChatTurn; pending: boolean; busy: boolean; canApply: boolean; onUse: Props['onUse']
}) {
  const { note, prompt } = parseAssistantReply(turn.reply)
  const [edit, setEdit] = useState<string>()
  const [feedback, setFeedback] = useState<{ message: string; undo?: () => void }>()
  const [copied, setCopied] = useState(false)
  const value = edit ?? prompt
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch { setFeedback({ message: '复制失败，请选中文字手动复制。' }) }
  }
  function apply(create: boolean) {
    try { setFeedback(onUse(value, turn.plan, create)) }
    catch (e) { setFeedback({ message: e instanceof Error ? e.message : '操作失败，请检查画布。' }) }
  }
  function undo() {
    try { feedback?.undo?.(); setFeedback({ message: '已恢复原提示词。' }) }
    catch (e) { setFeedback({ message: e instanceof Error ? e.message : '无法撤销。' }) }
  }
  const copyButton = <button type="button" onClick={() => void copy(value || note)}>
    {copied ? <Check /> : <Copy />} {copied ? '已复制' : '复制'}
  </button>
  return <article className="sol-turn">
    <div className="sol-user">
      {(turn.skill || turn.labels.length > 0) && <div className="sol-tags">{[turn.skill, ...turn.labels].filter(Boolean).map(label => <small key={label}>{label}</small>)}</div>}
      {turn.message}
    </div>
    <div className="sol-speaker"><Sparkles /> GPT-6.2 Sol {pending && <LoaderCircle className="export-spinner" />}</div>
    {note && <p className="sol-note">{note}</p>}
    {(prompt || edit !== undefined) && <div className="sol-result">
      {turn.plan.original && <details><summary>查看原提示词</summary><p>{turn.plan.original}</p></details>}
      <div className="sol-result-title"><span>{turn.plan.kind === 'video' ? '视频提示词' : '图像提示词'}</span>
        {!pending && !turn.error && <button type="button" onClick={() => setEdit(edit === undefined ? prompt : undefined)}>
          <FilePenLine /> {edit === undefined ? '编辑' : '还原'}</button>}
      </div>
      {edit === undefined ? <p>{prompt}</p> :
        <textarea autoFocus aria-label="编辑助手提示词" value={edit} onChange={e => setEdit(e.target.value)} rows={7} />}
      {!pending && !turn.error && <div className="sol-result-actions">
        {copyButton}
        <button type="button" disabled={busy || !canApply || !value.trim()} title={canApply ? '只改提示词，不运行生成' : '请先选中对应的生成框'} onClick={() => apply(false)}>应用到节点</button>
        <button className="sol-primary" type="button" disabled={busy || !value.trim()} onClick={() => apply(true)}>新建节点 <ArrowUpRight /></button>
      </div>}
    </div>}
    {!pending && !prompt && edit === undefined && note && <div className="sol-result-actions">{copyButton}
      {!turn.error && <button type="button" onClick={() => setEdit(note)}>用作提示词</button>}
    </div>}
    {feedback && <div className="sol-feedback" role="status">{feedback.message}
      {feedback.undo && <button type="button" onClick={undo}><Undo2 /> 撤销</button>}</div>}
  </article>
}

function storedWidth() {
  try { return Math.max(340, Math.min(660, Number(localStorage.getItem('canvas:sol:width')) || 400)) }
  catch { return 400 }
}
export default function CanvasAssistant({ canvas, project, provider, ready, openAINotice, martKey, skills, onClose, onSettings, onUse }: Props) {
  const [width, setWidth] = useState(storedWidth)
  const [chats, setChats] = useState(() => readConversations(project))
  const [historyOpen, setHistoryOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [skill, setSkill] = useState<AssistantSkill>()
  const [picker, setPicker] = useState<'@' | '/' | 'polish'>()
  const [search, setSearch] = useState('')
  const [dragWidth, setDragWidth] = useState<number>()
  const resized = useRef<number | undefined>(undefined)
  const [excluded, setExcluded] = useState<string[]>([])
  const [pinned, setPinned] = useState<string[]>([])
  const [roles, setRoles] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<ChatTurn>()
  const [error, setError] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)
  const marker = useRef({ start: 0, end: 0 })
  const chat = chats[0]
  const busy = Boolean(pending)
  const target = canvas.target
  const photos = assistantPhotos(canvas, pinned, excluded, roles)
  const name = provider === 'openai' ? 'OpenAI' : 'API Mart'

  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (follow.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [chat, pending, historyOpen, error])
  useEffect(() => {
    try { localStorage.setItem('canvas:sol:width', String(width)) } catch { /* Session only. */ }
  }, [width])
  function startResize(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const x = e.clientX, w = e.currentTarget.parentElement!.getBoundingClientRect().width
    if (w !== width) setWidth(w)
    e.currentTarget.onpointermove = event => {
      resized.current = Math.min(660, Math.floor(window.innerWidth * .54), Math.max(340, Math.round(w + x - event.clientX)))
      setDragWidth(resized.current)
    }
  }
  function commit(next: Conversation[]) {
    setChats(next)
    setUnsaved(!saveConversations(project, next))
  }
  function switchChat(next: Conversation, rest = chats) {
    if (busy) return
    commit([next, ...rest.filter(item => item.id !== next.id && item.turns.length)])
    setHistoryOpen(false)
    setDraft('')
    setSkill(undefined)
    setPicker(undefined)
    setError('')
    setPinned([])
    setRoles({})
    setExcluded([])
    follow.current = true
  }

  async function send() {
    if (controller.current) return
    const message = draft.trim() || (skill ? '使用当前模板，结合所选素材生成一段可直接使用的提示词。' : '')
    if (!message) return input.current?.focus()
    if (!ready) return onSettings()
    if (photos.length > limit) return setError('每次可分析 6 张图片，请移除多余的图片。')
    const tokens = message.match(/@Image\d+/gi) ?? []
    if (tokens.some(token => !photos.some(p => p.token.toLowerCase() === token.toLowerCase()))) {
      return setError('图号已变动，请通过 @ 重新选择要引用的图片。')
    }
    const run = new AbortController()
    controller.current = run
    const turn: ChatTurn = { id: assistantId(), message, labels: photos.map(photoLabel), skill: skill?.title,
      plan: assistantPlan(target, photos), reply: '' }
    setError('')
    setPicker(undefined)
    follow.current = true
    setPending({ ...turn })
    setDraft('')
    setSkill(undefined)
    let reply = ''
    try {
      const images: AssistantRequest['images'] = []
      for (const photo of photos) {
        const dataUrl = await imageAsDataUrl(photo.url, run.signal)
        images.push({ label: photoLabel(photo), dataUrl: await prepareAssistantImage(dataUrl, run.signal) })
      }
      await streamAssistant({
        provider, ...(provider === 'apimart' && { apiKey: martKey }), message, images,
        history: conversationContext(chat.turns), context: assistantContext(target, photos), skill: skillInstruction(skill),
      }, run.signal, delta => {
        reply += delta
        setPending({ ...turn, reply })
      })
      if (!reply.trim()) throw new Error('没有收到回复，请重试。')
    } catch (e) {
      turn.error = run.signal.aborted ? '已停止回复' : e instanceof Error ? e.message : '请求失败，请稍后重试。'
      setDraft(message)
      setSkill(skill)
    } finally {
      controller.current = null
      setPending(undefined)
      commit([{ ...chat, turns: [...chat.turns, { ...turn, reply }], updated: Date.now() }, ...chats.slice(1)])
    }
  }

  function openPicker(which: '@' | '/', typed = false) {
    const start = input.current?.selectionStart ?? draft.length
    marker.current = { start: typed ? start - 1 : start, end: input.current?.selectionEnd ?? start }
    setSearch('')
    setPicker(which)
  }
  function insertPhoto(item: CanvasPhoto) {
    const ids = [...new Set([...pinned, item.id])]
    const hidden = excluded.filter(id => id !== item.id)
    const list = assistantPhotos(canvas, ids, hidden, roles)
    if (list.length > limit && !photos.some(p => p.id === item.id)) return setError('一次最多引用 6 张图片。')
    setPinned(ids)
    setExcluded(hidden)
    const token = list.find(p => p.id === item.id)!.token
    completePicker(token + ' ')
  }
  function completePicker(value: string) {
    const { start, end } = marker.current
    setPicker(undefined)
    setDraft(draft.slice(0, start) + value + draft.slice(end))
    setError('')
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(start + value.length, start + value.length)
    })
  }
  function onKey(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      if (picker) setPicker(undefined)
      else if (historyOpen) setHistoryOpen(false)
      else if (!busy) onClose()
    }
    if (event.target === input.current && event.key === 'Enter' && !event.shiftKey && !picker) {
      event.preventDefault()
      void send()
    }
  }
  const available = (picker === '@' ? canvas.photos : skills).filter(item =>
    ('name' in item ? item.name + ' ' + (photos.find(p => p.id === item.id)?.token ?? '') : item.title).toLowerCase().includes(search.trim().toLowerCase()))
  const empty = !chat.turns.length && !busy
  const canSend = Boolean(draft.trim() || skill)

  return <aside className="sol-panel" id="canvas-assistant" aria-label="AI 创作助手" style={{ width: dragWidth ?? width, marginLeft: dragWidth === undefined ? 0 : width - dragWidth }} onKeyDown={onKey}>
    <div className="sol-resizer" role="separator" aria-label="调整助手宽度" aria-orientation="vertical"
      aria-valuemin={340} aria-valuemax={660} aria-valuenow={width} tabIndex={0} onPointerDown={startResize}
      onLostPointerCapture={event => {
        event.currentTarget.onpointermove = null
        if (resized.current !== undefined) setWidth(resized.current)
        resized.current = undefined
        setDragWidth(undefined)
      }}
      onDoubleClick={() => setWidth(400)}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          setWidth(w => Math.min(660, Math.max(340, w + (e.key === 'ArrowLeft' ? 16 : -16))))
        }
      }} />
    <header className="sol-top">
      <strong>AI 助手</strong>
      <button type="button" onClick={() => switchChat(newConversation())} disabled={busy} aria-label="新建对话" title="新建对话"><MessageSquarePlus /></button>
      <button type="button" onClick={() => setHistoryOpen(!historyOpen)} disabled={busy} aria-label="对话记录" aria-expanded={historyOpen} title="对话记录"><History /></button>
      <button type="button" onClick={onClose} aria-label="关闭 AI 助手" title={busy ? '停止并关闭' : '关闭'}><PanelRightClose /></button>
    </header>
    {historyOpen ? <div className="sol-history">
      <button type="button" onClick={() => setHistoryOpen(false)}><ChevronLeft /> 当前项目的对话</button>
      {chats.every(c => !c.turns.length) && <p>这个项目还没有对话。</p>}
      {chats.filter(c => c.turns.length).map(c => <div className="sol-row" key={c.id}>
        <button type="button" onClick={() => switchChat(c)}><span>{c.turns[0].message}</span>
          <small>{new Date(c.updated).toLocaleString('zh-CN')} · {c.turns.length} 轮</small></button>
        <button type="button" title="删除对话" aria-label="删除对话" onClick={() => {
          const rest = chats.filter(item => item.id !== c.id)
          commit(rest.length ? rest : [newConversation()])
        }}><Trash2 /></button>
      </div>)}
      <small>对话文字仅保存在当前浏览器，不随项目文件导出。</small>
    </div> : <>
      <div className="sol-scroll" ref={scroller} onScroll={e => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 70
      }}>
        {empty && <div className="sol-welcome">
          <div className="sol-wave" aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => <span key={i} />)}
          </div>
          <h2>{target ? '想怎么调整这组画面？' : '今天想创作什么？'}</h2>
          <p>{target ? '告诉我想保留什么、改变什么。' : '选中生成框，或用 @ 引用画布图片。'}</p>
          <div className="sol-quick">
            {actions.map(({ title, sub, icon: Icon, text }) => <button type="button" key={title} onClick={() => {
              setDraft(prev => prev ? prev + '\n' + text : text)
              input.current?.focus()
            }}><Icon /><strong>{title}</strong><span>{sub}</span></button>)}
          </div>
        </div>}
        {[...chat.turns, ...(pending ? [pending] : [])].map(turn => <div key={turn.id}>
          <Reply turn={turn} pending={pending === turn} busy={busy}
            canApply={Boolean(target && (!turn.plan.targetId || target.id === turn.plan.targetId))}
            onUse={onUse} />
          {turn.error && <p className="sol-warning">{turn.error}</p>}
        </div>)}
      </div>
      <footer className="sol-bottom">
        {unsaved && <div className="sol-warning">浏览器无法保存对话，关闭前请复制需要的内容。</div>}
        {error && <div role="alert" className="sol-warning">{error}</div>}
        {target && <details className="sol-target"><summary><span>{target.kind === 'video' ? '视频' : '图像'}生成框</span>
          <small>{target.settings}</small><ChevronDown /></summary>
          <p>{target.prompt || '还没有提示词'}</p></details>}
        {photos.length > 0 && <div className="sol-photos" aria-label="本次发送的图片">
          {photos.map(p => <div key={p.id} className="sol-photo" title={p.name}>
            <img src={p.url} alt={p.name} /><div><span>{p.token}{p.version ? ' · V' + p.version : ''}</span>
            <select aria-label={p.token + ' 用途'} value={p.role} onChange={e => setRoles({ ...roles, [p.id]: e.target.value })}>
              {roleOptions.map(r => <option key={r}>{r}</option>)}</select></div>
            <button type="button" aria-label={'移除 ' + p.token} onClick={() => {
              setExcluded([...excluded, p.id])
              setPinned(pinned.filter(id => id !== p.id))
              setError('')
            }}><X /></button>
          </div>)}
        </div>}
        {!ready && <button className="sol-config" type="button" onClick={onSettings}>
          <Settings2 /> {provider === 'openai' && openAINotice ? 'OpenAI ' + openAINotice : `配置 ${name} 密钥以启用助手`} <ArrowUpRight /></button>}
        <div className="sol-compose">
          {picker === 'polish' && <section className="sol-picker" aria-label="优化方向">
            <div className="sol-polish-head">选择优化方向
              <button type="button" onClick={() => setPicker(undefined)} aria-label="收起选择"><X /></button></div>
            <div className="sol-refinements">
              {refinements.map(([title, text]) => <button key={title} type="button" onClick={() => {
                setDraft(prev => prev ? prev + '\n' + text : text)
                setPicker(undefined)
                input.current?.focus()
              }}>{title}</button>)}
            </div>
          </section>}
          {picker && picker !== 'polish' && <section className="sol-picker" aria-label={picker === '@' ? '画布图片' : '提示词模板'}>
            <div><input autoFocus value={search} aria-label="搜索素材或模板" onKeyDown={e => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || !available[0]) return
              e.preventDefault()
              const item = available[0]
              if ('name' in item) insertPhoto(item)
              else { setSkill(item); completePicker('') }
            }} onChange={e => setSearch(e.target.value)}
              placeholder={picker === '@' ? '搜索画布图片' : '搜索提示词模板'} />
              <button type="button" onClick={() => setPicker(undefined)} aria-label="收起选择"><X /></button></div>
            <div className="sol-options">
              {!available.length && <p>{picker === '@' ? '没有可引用的图片，请先上传到画布。' : '没有匹配的模板'}</p>}
              {available.map(item => 'name' in item ?
                <button type="button" key={item.id} onClick={() => insertPhoto(item)}>
                  <img src={item.url} loading="lazy" alt="" /><span>{item.name}{item.version ? ' · V' + item.version : ''}</span>
                  <small>{photos.find(p => p.id === item.id)?.token}</small>
                </button> :
                <button type="button" key={item.id} onClick={() => { setSkill(item); completePicker('') }}>
                  <FilePenLine /> {item.title}</button>)}
            </div>
          </section>}
          {skill && <button type="button" className="sol-template" title="移除模板" onClick={() => setSkill(undefined)}>/{skill.title} <X /></button>}
          <textarea ref={input} aria-label="给 AI 助手发消息" placeholder="输入想法，@ 引用图片，/ 选择模板" value={draft}
            rows={3} maxLength={6000} disabled={busy}
            onChange={e => {
              const { value, selectionStart } = e.currentTarget
              setDraft(value)
              setError('')
              const last = value[selectionStart - 1]
              if (value.length === draft.length + 1 && (last === '@' || (last === '/' && (selectionStart === 1 || /\s/.test(value[selectionStart - 2]))))) openPicker(last, true)
            }} />
          <div className="sol-tools">
            <button type="button" aria-label="优化方向" title="选择优化方向" disabled={busy} onClick={() => setPicker(picker === 'polish' ? undefined : 'polish')}><WandSparkles /></button>
            <button type="button" aria-label="引用画布图片" title="引用画布图片" disabled={busy} onClick={() => openPicker('@')}><AtSign /></button>
            <button type="button" aria-label="选择提示词模板" title="选择提示词模板" disabled={busy} onClick={() => openPicker('/')}><Slash /></button>
            <button type="button" className="sol-model" title="AI 助手设置" onClick={onSettings}>GPT-6.2 Sol · {name} <ChevronDown /></button>
            {busy ? <button type="button" className="sol-send" title="停止回复" aria-label="停止回复" onClick={() => controller.current?.abort()}><Square fill="currentColor" /></button>
              : <button type="button" className="sol-send" aria-label="发送消息" title="发送消息，Shift + Enter 换行" disabled={!canSend} onClick={() => void send()}><ArrowUp /></button>}
          </div>
        </div>
        <div className="sol-hint">{photos.length > 0 ? `将发送上方 ${photos.length} 张图片 · ${name}${photos.length > limit ? ' · 最多 6 张' : ''}` : '应用提示词不会自动运行生成'}</div>
      </footer>
    </>}
  </aside>
}
