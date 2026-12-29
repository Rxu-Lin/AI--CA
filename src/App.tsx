import {
  addEdge,
  applyEdgeChanges,
  Background,
  Controls,
  getViewportForBounds,
  Handle,
  Position,
  ReactFlow,
  SelectionMode,
  ViewportPortal,
  useEdgesState,
  useNodesState,
  useUpdateNodeInternals,
  type Connection,
  type ConnectionLineComponentProps,
  type Edge,
  type EdgeChange,
  type EdgeTypes,
  type OnConnectEnd,
  type OnConnectStart,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowInstance,
  type XYPosition,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  Box,
  Brush,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Expand,
  Eye,
  Focus,
  FolderOpen,
  Group as GroupIcon,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Lightbulb,
  Loader2,
  Pencil,
  RefreshCw,
  Rotate3D,
  Save,
  ScanSearch,
  ScanText,
  Scissors,
  Clapperboard,
  Settings,
  Trash2,
  Upload,
  UploadCloud,
  Undo2,
  Redo2,
  Video,
  Wand2,
  X,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import brandLogo from './assets/brand-logo.png'
import promptLibraryMarkdown from '../提示词.md?raw'
import UnifiedRange from './UnifiedRange'
import CanvasNavigator from './CanvasNavigator'
import { frameActiveTools } from './toolViewport'
import GenerationSelect from './GenerationSelect'
import GenerationCost from './GenerationCost'
import { readQuote, type PriceReader } from './readGenerationQuote'
import CanvasToast from './CanvasToast'
import CanvasDrafts from './CanvasDrafts'
import { CanvasUndo, undoShortcut } from './canvasUndo'
import { isolateSceneIds, mergePendingVideos } from './draftProject'
import { claimDraft, draftViewport, useCanvasDraft, type CanvasDraft } from './useCanvasDraft'
import { isDraftAssetInUse, isDraftSceneInUse } from './canvasDraftStore'
import { DisconnectibleEdge, WorkflowConnectionLine, WirePreview } from './WorkflowEdge'
import { WireScope } from './WireScope'
import { useWireActivity } from './wireContext'
import { disconnectNotice, portName } from './wireActivity'
import { settleWireDrag } from './wireTiming'
import WireDropHints from './WireDropHints'
import { wireError, wireInputError, wirePair, type WirePair } from './wireDrop'
import ResultMediaPreview, { type ResultMedia } from './ResultMediaPreview'
import { runSeedance, SeedanceRejected, seedancePreviewUrl, draftNotice, type SeedanceJob, type SeedanceEditRequest, type SeedanceInputs, type SeedanceResolution } from './seedance'
import SeedanceFinalDialog from './SeedanceFinalDialog'
import ResultVersionPicker, { DeleteVersionDialog } from './ResultVersionPicker'
import VersionPrompt from './VersionPrompt'
import { imageGenerationRecipe, resolveRecipeInputs, videoGenerationRecipe, type GenerationRecipe } from './generationRecipe'
import ReversePromptStudio, { type ReversePromptTarget } from './ReversePromptStudio'
import { includeCurrentResults, indexResultVersions, nodeResultVersions, versionCopyFields, versionMedia, versionsAfterDeletion, withoutVersionRecord, withVersionReversePrompt, type GenerationRecord, type NodeResultVersions, type ResultVersion, type VersionChoice } from './resultVersions'
import { collectResultAssets, useResultAssetCleanup } from './resultAssets'
import './App.css'
import './ControlTheme.css'
import AssistantSettings from './AssistantSettings'
import { assistantCanvas, assistantPrompt, type AssistantPlan } from './assistantCanvas'
import type { AssistantProvider } from './assistantClient'
import { assistantId } from './assistantHistory'
import { loadAssistantSkills } from './assistantSkills'
import { generationPromptText, migrateLegacyPromptNodes } from './workflowPrompts'
import { canvasMediaClipboardType, createCanvasMediaClipboard, createDraggedMediaNodes, createPastedMediaNodes, mediaDataForCopy, parseCanvasMediaClipboard, serializeCanvasMediaClipboard, type CanvasMediaClipboard } from './canvasMediaClipboard'
import {
  deleteModel3DScene,
  readModel3DScene,
  readModel3DScenes,
  removeRetiredModel3DData,
  saveModel3DScene,
  saveModel3DScenes,
  type SavedModel3DScene,
} from './model3dSceneStore'
import { sketchGenerationInstruction, sketchSceneIds, type SketchDocument, type SketchModelOption } from './sketchDocument'
import type { ElementEditOperation, ElementEditResult } from './ElementEditStudio'
import type { MultiAngleModelOption, MultiAngleResult } from './MultiAngleStudio'
import type { LayerFillOptions } from './layerFill'
import { renderLayerDocument, saveLayerBlob as downloadBlob, type LayerDocument, type LayerSplitJob, type RasterLayer } from './layerDocument'
import { imageAsDataUrl, readCanvasImageFile, isLocalCanvas } from './imageDownload'
import { collectLayerSplit, submitNanoLayerSplit, type LayerSplitInput } from './layerSplitClient'
import { editMaskedElement, fineDraftForVersion, mapFineDraftImages, withFineDraft, withoutFineDraftVersion, type FineLayerDraft, type FineLayerDraftStore } from './fineLayerDocument'
import { collectUpscale, upscaleRequest } from './upscaleClient'
import { upscaleDimensions, upscaleModes, type UpscaleInput, type UpscaleJob } from './upscale'
import UpscaleStudio from './UpscaleStudio'
import UpscaleStudioBoundary from './UpscaleStudioBoundary'
import ApiSettingsDialog, { type ApiSettingsTab } from './ApiSettingsDialog'
import FalSettings from './FalSettings'
import FalServiceStatus from './FalServiceStatus'
import { useFalConfig } from './useFalConfig'
import { falConfigReady } from './falConfig'
import { apiMartNanoBanana3Model, falImageEndpoint, falImageReferenceLimit, imageModelForProvider, nanoBanana3Model, nearestFalAspectRatio, supportsTransparentPng } from './falImageModels'
import OpenAISettings from './OpenAISettings'
import { useOpenAIConfigured } from './useOpenAIConfigured'
import { recheckOpenAISession } from './openAISession'
import { requestOpenAIImage } from './openAIClient'
import { openAIModelIds, openAIReferenceLimit, openAIResolutions } from './openAIImages'
import { requestFalImage } from './falImageClient'
import { taskMayBePending, pendingTaskMessage, waitForGenerationTask, type TaskReceipt, type TaskTracking } from './generationTaskRecovery'
import { apiMartVideoModels, happyWanAspectRatios, videoCanvasSize, type ApiMartVideoModelOption, type VideoResolutionTier } from './apiMartVideoModels'
import OutpaintStudio, { type OutpaintSession } from './OutpaintStudio'
import { defaultOutpaintInsets, flareModel, geometryError, OutpaintGeometryError, outpaintPrompt, outpaintTargetSize, outpaintWorkFrame, protectedRect, restoreInsets, type OutpaintInsets, type OutpaintJob, type OutpaintProvider, type OutpaintSettings, type OutpaintSide } from './outpaint'
import { compositeOutpaint, outpaintInputs, rasterSize } from './outpaintCanvas'
import { collectOutpaint, FinishedOutpaintError, submitOutpaint } from './outpaintClient'
import { keepOutpaint, forgetOutpaint, pendingOutpaintCount, readPendingOutpaints, type PendingOutpaint } from './outpaintRecovery'

const VideoEditStudio = lazy(() => import('./VideoEditStudio'))
const Model3DStudio = lazy(() => import('./Model3DStudio'))
const SketchStudio = lazy(() => import('./SketchStudio'))
const ElementEditStudio = lazy(() => import('./ElementEditStudio'))
const MultiAngleStudio = lazy(() => import('./MultiAngleStudio'))
const LayerSplitStudio = lazy(() => import('./LayerSplitStudio'))

type NodeKind = 'prompt' | 'image' | 'video' | 'reference' | 'video-reference' | 'repaint' | 'outpaint' | 'group'
type NodeStatus = 'idle' | 'generating' | 'done' | 'error'
type RepaintBrushColor = 'red' | 'blue'
type PromptLibraryItem = {
  id: string
  title: string
  content: string
}

function parsePromptLibrary(markdown: string): PromptLibraryItem[] {
  const items: PromptLibraryItem[] = []
  let title = ''
  let content: string[] = []

  const pushItem = () => {
    const prompt = content.join('\n').trim().replace(/\\([\\`*{}[\]()#+\-.!_>])/g, '$1')
    if (title && prompt) {
      items.push({ id: `prompt-${items.length + 1}`, title, content: prompt })
    }
  }

  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const heading = line.match(/^###\s+(.+?)\s*$/)
    if (heading) {
      pushItem()
      title = heading[1]
      content = []
      continue
    }
    if (title) content.push(line)
  }
  pushItem()

  return items
}

const promptLibrary = parsePromptLibrary(promptLibraryMarkdown)
const assistantSkills = loadAssistantSkills(() => promptLibrary)
const CanvasAssistant = lazy(() => import('./CanvasAssistant'))

const repaintBrushOptions: Record<
  RepaintBrushColor,
  { label: string; prefix: string; rgb: [number, number, number]; stroke: string }
> = {
  red: {
    label: '红色',
    prefix: '其他保持不变，红色区域重绘成：',
    rgb: [239, 68, 68],
    stroke: 'rgba(239, 68, 68, 0.78)',
  },
  blue: {
    label: '蓝色',
    prefix: '其他保持不变，蓝色区域重绘成：',
    rgb: [59, 130, 246],
    stroke: 'rgba(59, 130, 246, 0.78)',
  },
}

function repaintPromptBody(prompt: string) {
  let body = prompt.trimStart()
  for (const option of Object.values(repaintBrushOptions)) {
    if (body.startsWith(option.prefix)) {
      body = body.slice(option.prefix.length).trimStart()
      break
    }
  }
  return body
}

function repaintPromptWithColor(prompt: string, brushColor: RepaintBrushColor) {
  return `${repaintBrushOptions[brushColor].prefix}${repaintPromptBody(prompt)}`
}
type ImageProvider = 'apimart' | 'fal' | 'openai'
type ApiMode = 'mock' | ImageProvider

const apiModeOptions: Array<{ value: ApiMode; label: string }> = [
  { value: 'apimart', label: 'API Mart 图像 / 视频' },
  { value: 'openai', label: 'OpenAI 官方图像生成' },
  { value: 'fal', label: 'fal 图像生成' },
  { value: 'mock', label: '本地模拟' },
]
type AspectRatioValue = '16:9' | '3:2' | '4:3' | '1:1' | '3:4' | '2:3' | '9:16'
type ImageResolutionTier = '1K' | '1.5K' | '2K' | '3K' | '4K' | '8K'

type ApiConfig = {
  mode: ApiMode
  endpoint: string
  apiKey: string
  model: string
  imageSize: ImageResolutionTier
  videoModel: string
  videoResolution: VideoResolutionTier
  videoDuration: number
  size: string
}

type ApiMartModelOption = {
  id: string
  label: string
  resolutions: ImageResolutionTier[]
  defaultResolution: ImageResolutionTier
  maxReferenceImages: number
}

type ImageInputSlot = {
  id: string
  index: number
  connected: boolean
}

type PromptMentionKind = 'image' | 'video'

type PromptMentionBinding = {
  token: string
  nodeId: string
  kind: PromptMentionKind
  label: string
}

type PromptMentionOption = PromptMentionBinding & {
  slotIndex: number
  previewUrl?: string
}

type LightDirection = {
  x: number
  y: number
  enabled: boolean
}

type PendingVideo = {
  mode: 'apimart'
  mediaType: 'video'
  requestId?: string
  prompt: string
  createdAt: string
  model: string
  size: string
  videoResolution: VideoResolutionTier
  videoDuration: number
  recipe: GenerationRecipe
}

type PendingImage = TaskReceipt & {
  prompt: string
  createdAt: string
  size: string
  imageSize: ImageResolutionTier
  exact?: { width: number; height: number }
  recipe: GenerationRecipe
}

type WorkflowNodeData = {
  kind: NodeKind
  apiMode?: ApiMode
  imageProvider?: ApiMode
  onChangeImageProvider?: (id: string, provider?: ApiMode) => void
  generationPanelOpen?: boolean
  generationModelOptions?: Array<{ id: string; label: string }>
  imageResolutionOptions?: ImageResolutionTier[]
  onEnsureGenerationPanelVisible?: (id: string) => void
  onPriceRequest?: PriceReader
  title: string
  prompt?: string
  promptMentions?: PromptMentionBinding[]
  promptMentionOptions?: PromptMentionOption[]
  generationPrompt?: string
  imageUrl?: string
  reversePrompt?: string
  videoUrl?: string
  outputVersion?: number
  mediaRevision?: string
  fixedLighting?: boolean
  resultVersions?: NodeResultVersions
  onViewVersion?: (id: string, index: number, inspectPrompt?: boolean) => void
  onReuseVersion?: (id: string, index: number) => void
  onCopyVersion?: (id: string, index: number) => void
  onDeleteVersion?: (id: string, index: number) => void
  onUseVersion?: (id: string) => void
  onResultVideoDuration?: (id: string, url: string, seconds: number) => void
  videoDurationSeconds?: number
  referenceRequirements?: { images: number; videos: number }
  sourceImageUrl?: string
  maskUrl?: string
  elementEditOperations?: ElementEditOperation[]
  elementEditRequestSize?: string
  multiAngleSettings?: MultiAngleResult
  layerDocument?: LayerDocument
  layerSplitJob?: LayerSplitJob
  upscaleJob?: UpscaleJob
  fineLayerDraft?: FineLayerDraftStore
  layerElementName?: string
  brushSize?: number
  brushColor?: RepaintBrushColor
  sourceWidth?: number
  sourceHeight?: number
  outpaintInsets?: OutpaintInsets
  outpaintPreset?: string
  outpaintProvider?: OutpaintProvider
  outpaintJob?: OutpaintJob
  outpaintSide?: OutpaintSide
  outpaintBaseImageUrl?: string
  outpaintGeneratedUrl?: string
  outpaintCommittedInsets?: OutpaintInsets
  status: NodeStatus
  model?: string
  imageSize?: ImageResolutionTier
  size?: string
  transparentBackground?: boolean
  followReferenceSize?: boolean
  referenceSizeInputUrl?: string
  videoResolution?: VideoResolutionTier
  videoDuration?: number
  seedanceDraft?: boolean
  seedance?: SeedanceJob
  seedancePending?: SeedanceJob
  videoPending?: PendingVideo
  imagePending?: PendingImage
  onImageResume?: (id: string) => void
  onImageDismiss?: (id: string) => void
  seedanceProgress?: string
  seedanceEditNode?: boolean
  onDraftMode?: (id: string, draft: boolean) => void
  onVideoEdit?: (id: string, compare: boolean) => void
  onVideoFinal?: (id: string, job: SeedanceJob) => void
  onVideoResume?: (id: string) => void
  onVideoDismiss?: (id: string) => void
  lightDirection?: LightDirection
  model3DSceneId?: string
  sketch?: SketchDocument
  sourceName?: string
  error?: string
  createdAt: string
  imageInputConnected?: boolean
  imageInputSlots?: ImageInputSlot[]
  videoInputConnected?: boolean
  videoInputSlots?: ImageInputSlot[]
  outputConnected?: boolean
  memberCount?: number
  onDelete?: (id: string) => void
  onDownload?: (id: string, preview?: HTMLImageElement | null) => Promise<void>
  onPreviewResult?: (media: ResultMedia) => void
  onCopyResult?: (id: string) => void
  resultCopied?: boolean
  onRevealImage?: (id: string, preview?: HTMLImageElement | null) => Promise<void>
  onReplaceImage?: (id: string, file: File) => void
  onReplaceVideo?: (id: string, file: File) => void
  onGenerate?: (id: string, onMissingPrompt?: (message: string) => void) => void
  onChangeImageModel?: (id: string, model: string) => void
  onChangeTransparentBackground?: (id: string, enabled: boolean) => void
  onChangeImageSize?: (id: string, imageSize: ImageResolutionTier) => void
  onChangeVideoModel?: (id: string, model: string) => void
  onChangeSize?: (id: string, size: string) => void
  onChangeVideoResolution?: (id: string, resolution: VideoResolutionTier) => void
  onChangeVideoDuration?: (id: string, duration: number) => void
  onChangeLightDirection?: (id: string, direction: LightDirection) => void
  onOpenLightDirection?: (id: string) => void
  onEditModel3D?: (id: string) => void
  onEditSketch?: (id: string) => void
  onOpenElementEdit?: (id: string) => void
  onOpenMultiAngle?: (id: string) => void
  onOpenLayerSplit?: (id: string) => void
  onOpenUpscale?: (id: string) => void
  onOpenReversePrompt?: (target: ReversePromptTarget) => void
  onChangePrompt?: (id: string, prompt: string, mentions?: PromptMentionBinding[]) => void
  onLocatePromptMention?: (nodeId: string) => void
  onOpenOutpaint?: (id: string, imageUrl?: string) => void
  onUsePrompt?: (prompt: string) => void
  onRenameGroup?: (id: string) => void
}

export type WorkflowNode = Node<WorkflowNodeData, 'workflow'>
type ImageTool = 'element' | 'angle' | 'layers' | 'upscale'
type ImageToolSession = {
  nodeId: string
  sourceImageUrl: string
  sourceUrl?: string
  sourceVersion?: number
  sourcePrompt?: string
}

// Bind the image being viewed at click time. Connected nodes still use the committed output.
function imageToolSource(node: WorkflowNode, versions: NodeResultVersions | undefined, tool: ImageTool) {
  const { data } = node
  if (tool === 'layers' && (data.layerDocument || data.layerSplitJob)) {
    return { sourceUrl: data.sourceImageUrl || data.imageUrl }
  }
  if (tool === 'upscale' && data.upscaleJob) return { sourceUrl: data.sourceImageUrl }
  const viewed = versions?.items[versions.viewedIndex]
  return viewed?.type === 'image' && versions
    ? { sourceUrl: viewed.url, sourceVersion: versions.viewedIndex + 1, sourcePrompt: viewed.prompt }
    : { sourceUrl: data.imageUrl }
}

type AltMediaDragState = {
  anchorNodeId: string
  anchorStart: XYPosition
  clipboard: CanvasMediaClipboard
  sourcePositions: Map<string, XYPosition>
}

let activeAltMediaDrag: AltMediaDragState | null = null

const imageInputHandlePrefix = 'image-'
const videoInputHandlePrefix = 'video-'

function imageInputHandleIndex(handleId?: string | null) {
  if (handleId === 'image') return 1
  if (!handleId?.startsWith(imageInputHandlePrefix)) return null
  const index = Number(handleId.slice(imageInputHandlePrefix.length))
  return Number.isInteger(index) && index > 0 ? index : null
}

function isImageInputHandle(handleId?: string | null) {
  return imageInputHandleIndex(handleId) !== null
}

function referenceSizeInputUrl(nodeId: string, nodes: WorkflowNode[], edges: Edge[]) {
  const first = edges.find(edge => edge.target === nodeId && imageInputHandleIndex(edge.targetHandle) === 1)
    ?? edges.find(edge => edge.target === nodeId && !edge.targetHandle && nodes.some(source =>
      source.id === edge.source && source.data.kind !== 'prompt' && source.data.kind !== 'video-reference'))
  return first && nodes.find(source => source.id === first.source)?.data.imageUrl
}

function videoInputHandleIndex(handleId?: string | null) {
  if (!handleId?.startsWith(videoInputHandlePrefix)) return null
  const index = Number(handleId.slice(videoInputHandlePrefix.length))
  return Number.isInteger(index) && index > 0 ? index : null
}

function isVideoInputHandle(handleId?: string | null) {
  return videoInputHandleIndex(handleId) !== null
}

function videoInputLimitError(nodeId: string, handleId: string | null | undefined, edgeValues: Edge[], model: ApiMartVideoModelOption) {
  const imageIndex = imageInputHandleIndex(handleId)
  const videoIndex = videoInputHandleIndex(handleId)
  const index = imageIndex ?? videoIndex
  if (index === null) return null
  const maximum = imageIndex !== null ? model.maxReferenceImages : model.maxReferenceVideos
  const count = edgeValues.filter((edge) => edge.target === nodeId && (imageIndex !== null
    ? isImageInputHandle(edge.targetHandle) : isVideoInputHandle(edge.targetHandle))).length
  if (index > maximum || count >= maximum) {
    return `${model.label} 最多支持 ${maximum} ${imageIndex !== null ? '张参考图' : '个参考视频'}。`
  }
  return null
}

function referenceInputSlots(connectedIndexes: Set<number>, prefix: string, maximum = Infinity) {
  const count = Math.min(maximum, Math.max(1, Math.max(0, ...connectedIndexes) + 1))
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index + 1}`, index: index + 1, connected: connectedIndexes.has(index + 1),
  }))
}

function limitVideoInputEdges(edgeValues: Edge[], nodeValues: WorkflowNode[], nodeId: string, model: ApiMartVideoModelOption) {
  return normalizeImageInputEdges(edgeValues, nodeValues).filter((edge) => edge.target !== nodeId || (
    (imageInputHandleIndex(edge.targetHandle) ?? 0) <= model.maxReferenceImages &&
    (videoInputHandleIndex(edge.targetHandle) ?? 0) <= model.maxReferenceVideos
  ))
}

function normalizeImageInputEdges(edgeValues: Edge[], nodeValues: WorkflowNode[]) {
  // Bucket once by target and media type. Most layout updates leave every handle intact.
  const kinds = new Map(nodeValues.map(node => [node.id, node.data.kind]))
  const ports = new Map<string, { position: number; index: number }[]>()
  edgeValues.forEach((edge, position) => {
    const kind = kinds.get(edge.target)
    if (kind !== 'video' && kind !== 'image') return
    const source = kinds.get(edge.source)
    const image = imageInputHandleIndex(edge.targetHandle)
    const video = videoInputHandleIndex(edge.targetHandle)
    const prefix = image !== null || (!edge.targetHandle && source !== 'prompt' && source !== 'video-reference')
      ? imageInputHandlePrefix : kind === 'video' && (video !== null || (!edge.targetHandle && source === 'video-reference'))
      ? videoInputHandlePrefix : undefined
    if (!prefix) return
    const key = prefix + edge.target
    const slot = ports.get(key) ?? []
    slot.push({ position, index: image ?? video ?? Infinity })
    ports.set(key, slot)
  })
  let result = edgeValues
  for (const [key, items] of ports) {
    const prefix = key.startsWith(imageInputHandlePrefix) ? imageInputHandlePrefix : videoInputHandlePrefix
    items.sort((a, b) => a.index - b.index || a.position - b.position)
    items.forEach(({ position }, i) => {
      const edge = edgeValues[position]
      const targetHandle = prefix + (i + 1)
      if (edge.targetHandle === targetHandle) return
      if (result === edgeValues) result = edgeValues.slice()
      result[position] = { ...edge, targetHandle }
    })
  }
  return result
}

function promptMentionOptionsForNode(generationNodeId: string, nodeValues: WorkflowNode[], edgeValues: Edge[],
  nodeById = new Map(nodeValues.map(node => [node.id, node]))) {
  const targetNode = nodeById.get(generationNodeId)
  if (!targetNode || (targetNode.data.kind !== 'image' && targetNode.data.kind !== 'video')) return []
  const options: PromptMentionOption[] = []
  const seenNodeIds = new Set<string>()
  const incoming = edgeValues
    .map((edge, edgeOrder) => ({ edge, edgeOrder, sourceNode: nodeById.get(edge.source) }))
    .filter((item): item is { edge: Edge; edgeOrder: number; sourceNode: WorkflowNode } => (
      item.edge.target === targetNode.id && Boolean(item.sourceNode)
    ))
  const imageSources = incoming
    .filter(({ edge, sourceNode }) => (
      Boolean(sourceNode.data.imageUrl) &&
      (isImageInputHandle(edge.targetHandle) || (!edge.targetHandle && sourceNode.data.kind !== 'prompt'))
    ))
    .sort((left, right) => {
      const leftIndex = imageInputHandleIndex(left.edge.targetHandle)
      const rightIndex = imageInputHandleIndex(right.edge.targetHandle)
      if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) return leftIndex - rightIndex
      if (leftIndex !== null && rightIndex === null) return -1
      if (leftIndex === null && rightIndex !== null) return 1
      return left.edgeOrder - right.edgeOrder
    })
  const videoSources = incoming
    .filter(({ edge, sourceNode }) => (
      targetNode.data.kind === 'video' &&
      Boolean(sourceNode.data.videoUrl) &&
      (isVideoInputHandle(edge.targetHandle) || sourceNode.data.kind === 'video-reference')
    ))
    .sort((left, right) => {
      const leftIndex = videoInputHandleIndex(left.edge.targetHandle)
      const rightIndex = videoInputHandleIndex(right.edge.targetHandle)
      if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) return leftIndex - rightIndex
      if (leftIndex !== null && rightIndex === null) return -1
      if (leftIndex === null && rightIndex !== null) return 1
      return left.edgeOrder - right.edgeOrder
    })

  imageSources.forEach(({ sourceNode }, index) => {
    if (seenNodeIds.has(sourceNode.id)) return
    seenNodeIds.add(sourceNode.id)
    options.push({
      token: `@Image${index + 1}`,
      nodeId: sourceNode.id,
      kind: 'image',
      label: sourceNode.data.sourceName || sourceNode.data.title,
      slotIndex: index + 1,
      previewUrl: sourceNode.data.imageUrl,
    })
  })
  videoSources.forEach(({ sourceNode }, index) => {
    if (seenNodeIds.has(sourceNode.id)) return
    seenNodeIds.add(sourceNode.id)
    options.push({
      token: `@Video${index + 1}`,
      nodeId: sourceNode.id,
      kind: 'video',
      label: sourceNode.data.sourceName || sourceNode.data.title,
      slotIndex: index + 1,
      previewUrl: sourceNode.data.videoUrl,
    })
  })
  return options
}

function promptWithReferenceImageOrder(prompt: string, referenceImageCount: number) {
  if (referenceImageCount <= 1) return prompt
  const labels = Array.from({ length: referenceImageCount }, (_, index) => `Image ${index + 1}`).join('、')
  return `${prompt}\n\n参考图顺序说明：参考图已按画布端口编号依次传入（${labels}）。请严格按该编号理解图片；提示词提到 Image N 时，对应同名编号的参考图。`
}

function promptWithReferenceVideoOrder(prompt: string, referenceVideoCount: number) {
  if (!referenceVideoCount) return prompt
  const labels = Array.from({ length: referenceVideoCount }, (_, index) => `Video ${index + 1}`).join('、')
  return `${prompt}\n\n参考视频顺序说明：参考视频已按画布端口编号依次传入（${labels}）。提示词提到 Video N 时，对应同名编号的参考视频。`
}

function promptContainsMentionToken(prompt: string, token: string) {
  let searchFrom = 0
  while (searchFrom < prompt.length) {
    const index = prompt.indexOf(token, searchFrom)
    if (index < 0) return false
    const nextCharacter = prompt[index + token.length]
    if (!nextCharacter || !/[A-Za-z0-9_]/.test(nextCharacter)) return true
    searchFrom = index + token.length
  }
  return false
}

function activePromptMentions(prompt: string, mentions: PromptMentionBinding[] = []) {
  return mentions.filter((mention) => promptContainsMentionToken(prompt, mention.token))
}

function compilePromptMentions(
  prompt: string,
  mentions: PromptMentionBinding[] = [],
  referenceImageNodeIds: string[],
  referenceVideoNodeIds: string[],
  formatReference = (kind: PromptMentionKind, index: number) => `${kind === 'image' ? 'Image' : 'Video'} ${index}`,
) {
  const imageIndexByNodeId = new Map(referenceImageNodeIds.map((nodeId, index) => [nodeId, index + 1]))
  const videoIndexByNodeId = new Map(referenceVideoNodeIds.map((nodeId, index) => [nodeId, index + 1]))
  const activeMentions = activePromptMentions(prompt, mentions)
  const missingMentions = activeMentions.filter((mention) => (
    mention.kind === 'image'
      ? !imageIndexByNodeId.has(mention.nodeId)
      : !videoIndexByNodeId.has(mention.nodeId)
  ))

  if (missingMentions.length) {
    throw new Error(`提示词中的 ${missingMentions.map((mention) => mention.token).join('、')} 对应素材未连接到当前生成框。`)
  }

  let compiled = prompt
  for (const mention of [...activeMentions].sort((left, right) => right.token.length - left.token.length)) {
    const index = mention.kind === 'image'
      ? imageIndexByNodeId.get(mention.nodeId)
      : videoIndexByNodeId.get(mention.nodeId)
    if (!index) continue
    compiled = compiled.replaceAll(mention.token, (token, offset: number) => {
      const next = compiled[offset + token.length]
      return next && /[A-Za-z0-9_]/.test(next) ? token : formatReference(mention.kind, index)
    })
  }

  compiled = compiled.replace(/@Image(\d+)\b/g, (token, rawIndex: string) => {
    const index = Number(rawIndex)
    if (!referenceImageNodeIds[index - 1]) throw new Error(`提示词中的 ${token} 没有对应的已连接参考图。`)
    return formatReference('image', index)
  })
  compiled = compiled.replace(/@Video(\d+)\b/g, (token, rawIndex: string) => {
    const index = Number(rawIndex)
    if (!referenceVideoNodeIds[index - 1]) throw new Error(`提示词中的 ${token} 没有对应的已连接参考视频。`)
    return formatReference('video', index)
  })

  return compiled
}

const defaultLightDirection: LightDirection = {
  x: -Math.SQRT1_2,
  y: -Math.SQRT1_2,
  enabled: false,
}

const lightDirectionLabels = ['正上方', '右上方', '右侧', '右下方', '正下方', '左下方', '左侧', '左上方'] as const

function normalizeLightDirection(value?: Partial<LightDirection>): LightDirection {
  const rawX = Number(value?.x)
  const rawY = Number(value?.y)
  let x = Number.isFinite(rawX) ? rawX : defaultLightDirection.x
  let y = Number.isFinite(rawY) ? rawY : defaultLightDirection.y
  const magnitude = Math.hypot(x, y)
  if (magnitude > 1) {
    x /= magnitude
    y /= magnitude
  }
  return {
    x: Math.round(x * 1000) / 1000,
    y: Math.round(y * 1000) / 1000,
    enabled: Boolean(value?.enabled),
  }
}

function lightDirectionMetadata(value?: Partial<LightDirection>) {
  const direction = normalizeLightDirection(value)
  const magnitude = Math.hypot(direction.x, direction.y)
  if (magnitude < 0.12) {
    return {
      direction,
      label: '正前方',
      oppositeLabel: '产品后方',
      angle: 0,
    }
  }
  const angle = (Math.atan2(direction.x, -direction.y) * 180 / Math.PI + 360) % 360
  const index = Math.round(angle / 45) % lightDirectionLabels.length
  return {
    direction,
    label: lightDirectionLabels[index],
    oppositeLabel: lightDirectionLabels[(index + 4) % lightDirectionLabels.length],
    angle: Math.round(angle),
  }
}

function promptWithLightDirection(prompt: string, value?: Partial<LightDirection>) {
  const metadata = lightDirectionMetadata(value)
  if (!metadata.direction.enabled) return prompt
  if (metadata.label === '正前方') {
    return `${prompt}\n\n灯光方向控制：主光源位于镜头正前方，正面照射产品。重新塑造正面高光与材质反射，暗部向产品后方自然过渡。保持产品外形、包装结构、品牌标识、文字内容、原始色彩、比例、摆放状态、角度与构图不变，仅调整光影。`
  }
  return `${prompt}\n\n灯光方向控制：主光源从画面${metadata.label}照向产品，高光重点落在产品${metadata.label}一侧，暗部和阴影向画面${metadata.oppositeLabel}自然过渡。重新塑造真实、干净、可控的材质高光与反射。保持产品外形、包装结构、品牌标识、文字内容、原始色彩、比例、摆放状态、角度与构图不变，仅调整光影。`
}

export type ProjectFile = {
  version: 1 | 2 | 3
  assistantProjectId?: string
  projectName: string
  nodes: WorkflowNode[]
  edges: Edge[]
  history: GenerationRecord[]
  model3DScenes?: Record<string, SavedModel3DScene>
}

type ProjectArchiveWritable = {
  write: (data: Blob) => Promise<void>
  close: () => Promise<void>
  abort?: () => Promise<void>
}

type ProjectArchiveFileHandle = {
  kind: 'file'
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<ProjectArchiveWritable>
  queryPermission?: (options: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>
  requestPermission?: (options: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>
}

type ProjectFilePickerWindow = Window & {
  showOpenFilePicker?: (options: {
    multiple?: boolean
    types?: Array<{ description: string; accept: Record<string, string[]> }>
  }) => Promise<ProjectArchiveFileHandle[]>
  showSaveFilePicker?: (options: {
    suggestedName?: string
    types?: Array<{ description: string; accept: Record<string, string[]> }>
  }) => Promise<ProjectArchiveFileHandle>
}

type CanvasContextMenu = {
  x: number
  y: number
  flowPosition: XYPosition
  wire?: { sourceId: string; from: XYPosition; startedAt: number | null }
}

function canvasMenuAt(client: XYPosition, flowPosition: XYPosition, wire?: CanvasContextMenu['wire']): CanvasContextMenu {
  const rows = wire ? 2 : 5
  return {
    x: Math.max(8, Math.min(client.x, window.innerWidth - 190 - 8)),
    y: Math.max(8, Math.min(client.y, window.innerHeight - (rows * 36 + 14) - 8)),
    flowPosition,
    wire,
  }
}

type GroupDialogState =
  | { mode: 'create'; nodeIds: string[] }
  | { mode: 'rename'; groupId: string }

const API_STORAGE_KEY = 'node-banana-api-config'
const API_PROFILE_STORAGE_KEY_PREFIX = 'node-banana-api-profile:'
const removedApiModes = ['agnes', 'custom', 'volcengine', 'grsai', 'change2pro'] as const

const defaultApiConfig: ApiConfig = {
  mode: 'mock',
  endpoint: '',
  apiKey: '',
  model: 'local-simulated',
  imageSize: '1K',
  videoModel: 'seedance-2.5',
  videoResolution: '720p',
  videoDuration: 5,
  size: '1024x1024',
}

const apiMartApiConfig: Partial<ApiConfig> = {
  mode: 'apimart',
  endpoint: 'https://api.apimart.ai/v1/images/generations',
  model: 'gemini-3-pro-image-preview',
  imageSize: '1K',
  videoModel: 'seedance-2.5',
  videoResolution: '720p',
  videoDuration: 5,
}

const apiMartModels: ApiMartModelOption[] = [
  {
    id: 'gemini-3-pro-image-preview',
    label: 'Nano Banana Pro',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 14,
  },
  {
    id: 'gemini-3.1-flash-image-preview',
    label: 'Nano Banana 2',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 14,
  },
  {
    id: 'gemini-nano-banana-2.1',
    label: 'Nano Banana 2.1',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    // Website reference limit; API Mart does not document a fixed count.
    maxReferenceImages: 14,
  },
  { ...apiMartNanoBanana3Model, resolutions: [...apiMartNanoBanana3Model.resolutions] },
  {
    id: 'gpt-image-2.5-flare',
    label: 'GPT Image 2.5 Flare',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
  },
  {
    id: 'gpt-image-2.5-sunburst',
    label: 'GPT Image 2.5 Sunburst',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
  },
  {
    id: 'gpt-image-2.6-sunburst',
    label: 'GPT Image 2.6 Sunburst',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
  },
  {
    id: 'gpt-image-2.6-flare',
    label: 'GPT Image 2.6 Flare',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
  },
  {
    id: 'seedream-5-5',
    label: 'Seedream 5.5',
    resolutions: ['1K', '1.5K', '2K'],
    defaultResolution: '2K',
    maxReferenceImages: 10,
  },
  {
    id: 'seedream-5-0-pro',
    label: 'Seedream 5.0 Pro',
    resolutions: ['1K', '1.5K', '2K'],
    defaultResolution: '1K',
    maxReferenceImages: 10,
  },
  {
    id: 'seedream-5-0-lite',
    label: 'Seedream 5.0 Lite',
    resolutions: ['2K', '3K', '4K'],
    defaultResolution: '2K',
    maxReferenceImages: 14,
  },
  {
    id: 'midjourney-v8.2',
    label: 'Midjourney v8.2',
    resolutions: ['1K', '2K'],
    defaultResolution: '1K',
    // Website reference limit; the Imagine API does not document a fixed count.
    maxReferenceImages: 14,
  },
]

function findCanvasImageModel(model: string) {
  // Saved projects used the family name before APIMart split its two variants.
  const modelId = model === 'gpt-image-2.6' ? 'gpt-image-2.6-flare' : model
  return apiMartModels.find((option) => option.id === modelId) ?? falImageModels.find(option => option.id === modelId) ?? apiMartModels[0]
}

const falImageModels: ApiMartModelOption[] = apiMartModels.flatMap(model => {
  if (model.id === apiMartNanoBanana3Model.id) return [{ ...nanoBanana3Model, resolutions: [...nanoBanana3Model.resolutions] }]
  if (!falImageEndpoint(model.id)) return []
  return [{ ...model, maxReferenceImages: falImageReferenceLimit(model.id) }]
})

const openAIModels: ApiMartModelOption[] = openAIModelIds.map(id => ({
  id, label: apiModelDisplayName(id), defaultResolution: '1K',
  resolutions: [...openAIResolutions], maxReferenceImages: openAIReferenceLimit,
}))

function providerImageModels(mode: ApiMode) {
  if (mode === 'openai') return openAIModels
  if (mode === 'fal') return falImageModels
  if (mode === 'apimart') return apiMartModels
}

function referenceEditModels(mode: ApiMode) {
  // Reference-guided edits can send the image and a separate selection guide.
  return providerImageModels(mode)?.filter(model => model.maxReferenceImages >= 2)
    ?? [{ id: defaultApiConfig.model, label: '本地模拟' }]
}

function imageProviderForMode(mode: ApiMode) {
  return mode === 'fal' || mode === 'apimart' || mode === 'openai' ? mode : undefined
}

function nodeImageConfig(config: ApiConfig, data?: Pick<WorkflowNodeData, 'kind' | 'imageProvider' | 'model' | 'imageSize'>): ApiConfig {
  if (data?.imageProvider === 'mock') return { ...defaultApiConfig, size: config.size }
  const mode = data?.imageProvider === 'fal' || data?.imageProvider === 'apimart' || data?.imageProvider === 'openai' ? data.imageProvider : config.mode
  const models = providerImageModels(mode)
  if (!models) return config
  const base = mode === config.mode ? config : {
    ...defaultApiConfig,
    ...apiModePreset(mode),
    ...(mode === 'apimart' && readStoredApiProfile(mode)),
    size: config.size,
  }
  const selected = data?.kind === 'image' && data.model ? data.model : base.model
  const modelId = imageModelForProvider(selected, mode)
  const model = models.find(item => item.id === modelId) ?? models[0]
  const tier = data?.kind === 'image' ? data.imageSize ?? base.imageSize : base.imageSize
  return {
    ...base, ...(mode !== 'apimart' && { apiKey: '', endpoint: '' }),
    mode, model: model.id,
    imageSize: model.resolutions.includes(tier) ? tier : model.defaultResolution,
  }
}

function findApiMartVideoModel(model?: string) {
  return apiMartVideoModels.find((option) => option.id === model) ?? apiMartVideoModels[0]
}

function apiModelDisplayName(model: string) {
  if (model === 'local-simulated') return '本地模拟'
  if (model === 'gpt-image-2.6') return findCanvasImageModel(model).label
  const apiMartModel = apiMartModels.find((option) => option.id === model)
  if (apiMartModel) return apiMartModel.label
  const apiMartVideoModel = apiMartVideoModels.find((option) => option.id === model)
  if (apiMartVideoModel) return apiMartVideoModel.label
  return falImageModels.find(option => option.id === model)?.label ?? model
}

function versionModelLabel(version: ResultVersion) {
  const model = typeof version.model === 'string' ? version.model.trim() : ''
  if (!model) return version.seedance ? 'Seedance 2.5' : '未记录模型'
  if (model === 'local-simulated') return '本地模拟'
  // Older records predate the Flare / Sunburst split. Don't infer a variant from today's default.
  if (model === 'gpt-image-2.6') return 'GPT Image 2.6'
  const service = version.recipe?.provider
  const provider = service === 'apimart' ? 'API Mart' : service === 'openai' ? 'OpenAI' : service === 'fal' ? 'fal' : ''
  return (provider ? provider + ' · ' : '') + apiModelDisplayName(model)
}

function apiProfileStorageKey(mode: ApiMode) {
  return `${API_PROFILE_STORAGE_KEY_PREFIX}${mode}`
}

function apiModePreset(mode: ApiMode): Partial<ApiConfig> {
  if (mode === 'apimart') return apiMartApiConfig
  if (mode === 'openai') return { mode, model: openAIModels[0].id, imageSize: openAIModels[0].defaultResolution, apiKey: '', endpoint: '' }
  if (mode === 'fal') return { mode, model: falImageModels[0].id, imageSize: falImageModels[0].defaultResolution, apiKey: '', endpoint: '' }
  return { ...defaultApiConfig, mode: 'mock' }
}

const aspectRatioOptions: Array<{
  value: AspectRatioValue
  label: string
  size: string
  cssRatio: string
}> = [
  { value: '16:9', label: '16:9', size: '1536x864', cssRatio: '16 / 9' },
  { value: '3:2', label: '3:2', size: '1536x1024', cssRatio: '3 / 2' },
  { value: '4:3', label: '4:3', size: '1344x1024', cssRatio: '4 / 3' },
  { value: '1:1', label: '1:1', size: '1024x1024', cssRatio: '1 / 1' },
  { value: '3:4', label: '3:4', size: '1024x1344', cssRatio: '3 / 4' },
  { value: '2:3', label: '2:3', size: '1024x1536', cssRatio: '2 / 3' },
  { value: '9:16', label: '9:16', size: '864x1536', cssRatio: '9 / 16' },
]

const defaultAspectRatioOption = aspectRatioOptions.find((option) => option.value === '1:1') ?? aspectRatioOptions[0]
function nearestAspectRatioOption(width: number, height: number) {
  const ratio = width / height
  return aspectRatioOptions.reduce((closest, option) => {
    const [optionWidth, optionHeight] = option.size.split('x').map(Number)
    return Math.abs(optionWidth / optionHeight - ratio) < Math.abs(parseImageSize(closest.size).width / parseImageSize(closest.size).height - ratio)
      ? option
      : closest
  }, defaultAspectRatioOption)
}

const referenceImageRatios = [
  { label: '16:9', value: 16 / 9 },
  { label: '3:2', value: 3 / 2 },
  { label: '4:3', value: 4 / 3 },
  { label: '6:5', value: 6 / 5 },
  { label: '1:1', value: 1 },
  { label: '5:6', value: 5 / 6 },
  { label: '3:4', value: 3 / 4 },
  { label: '2:3', value: 2 / 3 },
  { label: '9:16', value: 9 / 16 },
]

function getReferenceImageRatio(width: number, height: number) {
  if (!width || !height) return '—'
  const ratio = width / height
  return referenceImageRatios.reduce((closest, option) =>
    Math.abs(option.value - ratio) < Math.abs(closest.value - ratio) ? option : closest,
  ).label
}

const starterPrompt =
  '一张未来感产品海报，深色背景，蓝色霓虹边缘光，主体是一台半透明的智能设备，电影级布光，高细节'

const productRetouchPrompt = promptLibrary.find(item => item.title === '产品精修')?.content ?? ''

const relightGenerationPrompt =
  '以参考图为唯一视觉基础，仅重新调整产品与场景的灯光、高光、反射和明暗层次。严格保持原图中的产品外形、包装结构、品牌标识、文字内容、真实颜色、比例、摆放角度、背景内容与画面构图不变，不添加或删除任何物体。光影自然、干净、可控，高光不过曝，暗部保留材质细节。'

function id(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function collectNodeFamilyIds(nodeIds: string[], nodeValues: WorkflowNode[]) {
  const ids = new Set(nodeIds.filter(Boolean))
  let changed = true

  while (changed) {
    changed = false
    nodeValues.forEach((node) => {
      if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
        ids.add(node.id)
        changed = true
      }
    })
  }

  return ids
}

function numericNodeDimension(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function mediaCardWidth({ width, height }: { width: number; height: number }, baseWidth = 330) {
  // Encoded 16:9 media can be rounded to a whole pixel (for example, 854 × 480).
  return Math.abs(width / height - 16 / 9) < 0.005 ? baseWidth * 1.3 : baseWidth
}

function referenceFramePixels(data: WorkflowNodeData) {
  if (data.kind === 'video-reference') {
    return data.videoUrl && data.sourceWidth && data.sourceHeight
      ? { width: data.sourceWidth, height: data.sourceHeight }
      : { width: 16, height: 9 }
  }
  if (data.sketch) return data.sketch
  return data.imageUrl && data.size ? parseImageSize(data.size) : { width: 1, height: 1 }
}

function getWorkflowNodeSize(node: WorkflowNode) {
  const fallbackWidth = node.data.kind === 'repaint' ? 360 : node.data.kind === 'prompt' ? 330 : 312
  let fallbackHeight = node.data.kind === 'repaint' ? 620 : node.data.kind === 'image' || node.data.kind === 'video' ? 680 : node.data.kind === 'reference' ? 360 : 250
  const isReference = node.data.kind === 'reference' || node.data.kind === 'video-reference'
  const measuredWidth = node.measured?.width || node.width || numericNodeDimension(node.style?.width)
  const measuredHeight = node.measured?.height || node.height || numericNodeDimension(node.style?.height)
  const referencePixels = isReference && (!measuredWidth || !measuredHeight) ? referenceFramePixels(node.data) : undefined
  const outpaintPixels = node.data.kind === 'outpaint' ? parseImageSize(node.data.size) : undefined
  const width = measuredWidth || (referencePixels ? mediaCardWidth(referencePixels, 312)
    : outpaintPixels ? mediaCardWidth(outpaintPixels) : node.data.kind === 'image' || node.data.kind === 'video' ? mediaCardWidth(parseImageSize(node.data.size)) : fallbackWidth)
  const previewPixels = referencePixels || outpaintPixels
  if (previewPixels) {
    fallbackHeight = Math.ceil((width - 24) * previewPixels.height / previewPixels.width) + 100
  }
  return {
    width,
    height: measuredHeight || fallbackHeight,
  }
}

function getAbsoluteNodePosition(node: WorkflowNode, nodeValues: WorkflowNode[]) {
  const position = { ...node.position }
  let parentId = node.parentId
  const visited = new Set<string>()

  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = nodeValues.find((item) => item.id === parentId)
    if (!parent) break
    position.x += parent.position.x
    position.y += parent.position.y
    parentId = parent.parentId
  }

  return position
}

function findFreeWorkflowNodePosition(
  preferred: XYPosition,
  size: { width: number; height: number },
  nodeValues: WorkflowNode[],
  placement: 'nearby' | 'right' | 'above' = 'nearby',
) {
  const gap = 38
  const bounds = nodeValues.map(node => {
    const { x, y } = getAbsoluteNodePosition(node, nodeValues)
    const { width, height } = getWorkflowNodeSize(node)
    return { x, y, right: x + width, bottom: y + height }
  })
  const overlaps = (point: XYPosition, box: (typeof bounds)[number]) =>
    point.x < box.right + gap && point.x + size.width + gap > box.x &&
    point.y < box.bottom + gap && point.y + size.height + gap > box.y

  if (placement === 'right') {
    const candidate = { ...preferred }
    for (const box of bounds.sort((a, b) => a.x - b.x)) {
      if (box.x >= candidate.x + size.width + gap) break
      if (overlaps(candidate, box)) candidate.x = box.right + gap
    }
    return candidate
  }
  if (placement === 'above') {
    const candidate = { ...preferred }
    for (const box of bounds.sort((a, b) => b.bottom - a.bottom)) {
      if (box.bottom + gap <= candidate.y) break
      if (overlaps(candidate, box)) candidate.y = box.y - size.height - gap
    }
    return candidate
  }
  const horizontalStep = size.width + 76
  const verticalStep = size.height + 76
  const verticalOffsets = [0, 1, -1, 2, -2]

  for (let column = 0; column < 6; column += 1) {
    for (const row of verticalOffsets) {
      const candidate = {
        x: preferred.x + column * horizontalStep,
        y: preferred.y + row * verticalStep,
      }
      if (!bounds.some(box => overlaps(candidate, box))) return candidate
    }
  }

  return { x: preferred.x + horizontalStep * 6, y: preferred.y }
}

function findImageResultPosition(
  source: WorkflowNode, nodeValues: WorkflowNode[], pixels: { width: number; height: number },
  estimatedHeight: number, offsetY = 0, gap = 100,
) {
  const { x, y } = getAbsoluteNodePosition(source, nodeValues)
  const right = x + Math.max(330, getWorkflowNodeSize(source).width)
  return findFreeWorkflowNodePosition(
    { x: right + gap, y: y + offsetY },
    { width: mediaCardWidth(pixels), height: estimatedHeight },
    nodeValues,
  )
}

function isApiMode(value: unknown): value is ApiMode {
  return value === 'apimart' || value === 'openai' || value === 'fal' || value === 'mock'
}

function normalizeApiConfig(mode: ApiMode, value: Partial<ApiConfig>): ApiConfig {
  const size = typeof value.size === 'string' ? value.size : defaultApiConfig.size
  if (mode === 'mock') return { ...defaultApiConfig, size }
  const defaults = { ...defaultApiConfig, ...apiModePreset(mode) }
  const models = providerImageModels(mode)!
  const selected = imageModelForProvider(value.model ?? '', mode)
  const model = models.find(entry => entry.id === selected) ?? models[0]
  const video = findApiMartVideoModel(value.videoModel)
  const duration = Number(value.videoDuration ?? video.defaultDuration)
  return {
    mode, size, model: model.id,
    endpoint: mode === 'apimart' && typeof value.endpoint === 'string' && value.endpoint.trim() ? value.endpoint : defaults.endpoint,
    apiKey: mode === 'apimart' && typeof value.apiKey === 'string' ? value.apiKey : '',
    imageSize: value.imageSize && model.resolutions.includes(value.imageSize) ? value.imageSize : model.defaultResolution,
    videoModel: video.id,
    videoResolution: value.videoResolution && video.resolutions.includes(value.videoResolution) ? value.videoResolution : video.defaultResolution,
    videoDuration: Number.isFinite(duration) ? Math.min(video.maxDuration, Math.max(video.minDuration, Math.round(duration))) : video.defaultDuration,
  }
}

// Both active and inactive profiles must shed retired settings and keys, including on an upgrade.
function readApiStorage(key: string, expectedMode?: ApiMode): ApiConfig | null {
  const store = window.localStorage
  const raw = store.getItem(key)
  if (!raw) return null
  try {
    const value = JSON.parse(raw)
    const mode = value?.mode ?? expectedMode
    if (value && typeof value === 'object' && !Array.isArray(value) && isApiMode(mode) && (!expectedMode || expectedMode === mode)) {
      const config = normalizeApiConfig(mode, value)
      const normalized = JSON.stringify(config)
      if (normalized !== raw) {
        try { store.setItem(key, normalized) } catch { /* Keep a valid profile if browser storage is full. */ }
      }
      return config
    }
  } catch { /* Discard unreadable profiles. */ }
  store.removeItem(key)
  return null
}

function readStoredApiProfile(mode: ApiMode) {
  if (mode === 'mock') return null
  try { return readApiStorage(apiProfileStorageKey(mode), mode) }
  catch { return null }
}

function readStoredApiConfig(): ApiConfig {
  try {
    const store = window.localStorage
    for (const mode of removedApiModes) store.removeItem(API_PROFILE_STORAGE_KEY_PREFIX + mode)
    store.removeItem(apiProfileStorageKey('mock'))
    for (let index = store.length - 1; index >= 0; index--) {
      const key = store.key(index)
      if (key?.startsWith('node-banana-change2pro-profile:')) store.removeItem(key)
    }
    readStoredApiProfile('apimart')
    readStoredApiProfile('openai')
    readStoredApiProfile('fal')
    return readApiStorage(API_STORAGE_KEY) ?? defaultApiConfig
  } catch { return defaultApiConfig }
}

function cleanNode(node: WorkflowNode): WorkflowNode {
  const {
    onDelete,
    onDownload,
    onPreviewResult,
    resultVersions,
    onViewVersion,
    onReuseVersion,
    onCopyVersion,
    onDeleteVersion,
    onUseVersion,
    onResultVideoDuration,
    onRevealImage,
    onReplaceImage,
    onReplaceVideo,
    onGenerate,
    onChangeSize,
    onChangeImageProvider,
    onChangeImageModel,
    onChangeTransparentBackground,
    onChangeImageSize,
    onChangeVideoModel,
    onChangeVideoResolution,
    onChangeVideoDuration,
    onChangeLightDirection,
    onOpenLightDirection,
    onEditModel3D,
    onEditSketch,
    onOpenElementEdit,
    onOpenMultiAngle,
    onOpenLayerSplit,
    onOpenUpscale,
    onOpenReversePrompt,
    onChangePrompt,
    onLocatePromptMention,
    onOpenOutpaint,
    onUsePrompt,
    onRenameGroup,
    apiMode,
    memberCount,
    promptMentionOptions,
    ...data
  } = node.data
  void onDelete
  void onDownload
  void onPreviewResult
  void resultVersions
  void onViewVersion
  void onReuseVersion
  void onCopyVersion
  void onDeleteVersion
  void onUseVersion
  void onResultVideoDuration
  void onRevealImage
  void onReplaceImage
  void onReplaceVideo
  void onGenerate
  void onChangeSize
  void onChangeImageProvider
  void onChangeImageModel
  void onChangeTransparentBackground
  void onChangeImageSize
  void onChangeVideoModel
  void onChangeVideoResolution
  void onChangeVideoDuration
  void onChangeLightDirection
  void onOpenLightDirection
  void onEditModel3D
  void onEditSketch
  void onOpenElementEdit
  void onOpenMultiAngle
  void onOpenLayerSplit
  void onOpenUpscale
  void onOpenReversePrompt
  void onChangePrompt
  void onLocatePromptMention
  void onOpenOutpaint
  void onUsePrompt
  void onRenameGroup
  void apiMode
  void memberCount
  void promptMentionOptions
  // Older project packages also included computed card/port state from React Flow.
  for (const key of [
    'onDraftMode', 'onVideoEdit', 'onVideoFinal', 'onVideoResume', 'onVideoDismiss', 'seedanceProgress',
    'onImageResume', 'onImageDismiss', 'onPriceRequest',
    'generationPanelOpen', 'generationModelOptions', 'imageResolutionOptions', 'resultCopied', 'referenceSizeInputUrl',
    'imageInputConnected', 'imageInputSlots', 'videoInputConnected', 'videoInputSlots', 'outputConnected',
  ] as const) delete data[key]
  const transientNode = node as WorkflowNode & { resizing?: boolean }
  const { measured, selected, dragging, resizing, ...stableNode } = transientNode
  void measured
  void selected
  void dragging
  void resizing
  return { ...stableNode, data } as WorkflowNode
}

export type CanvasEdge = Edge & { restored?: true; transferStartedAt?: number }

function cleanEdge(edge: CanvasEdge): Edge {
  const { selected, restored, transferStartedAt, ...stableEdge } = edge
  void selected
  void restored
  void transferStartedAt
  return stableEdge
}

// Called on clean project copies after original output metadata has been indexed in history.
function migrateSavedImageSettings(data: WorkflowNodeData) {
  const savedModel = (model: string) => model === defaultApiConfig.model ? model : findCanvasImageModel(model).id
  if (data.imageProvider && data.imageProvider !== 'mock' && !imageProviderForMode(data.imageProvider)) delete data.imageProvider
  const retiredOutpaint = data.outpaintProvider && !isApiMode(data.outpaintProvider)
  if (retiredOutpaint) delete data.outpaintProvider
  if (data.kind === 'outpaint' && !data.outpaintJob && !data.outpaintGeneratedUrl &&
      (retiredOutpaint || (data.model && savedModel(data.model) !== data.model))) data.model = flareModel

  const editableImage = data.kind === 'image' && !data.layerDocument && !data.layerSplitJob && !data.upscaleJob && !data.layerElementName
  if (data.model && (editableImage || data.kind === 'repaint')) data.model = savedModel(data.model)
  if (data.sketch?.model) {
    const model = savedModel(data.sketch.model)
    if (model !== data.sketch.model) data.sketch = { ...data.sketch, model }
  }
  if (data.multiAngleSettings?.modelId) {
    const modelId = savedModel(data.multiAngleSettings.modelId)
    if (modelId !== data.multiAngleSettings.modelId) {
      data.multiAngleSettings = { ...data.multiAngleSettings, modelId, modelLabel: apiModelDisplayName(modelId) }
    }
  }
}

function normalizeImportedProject(project: Partial<ProjectFile>): ProjectFile {
  if (!Array.isArray(project.nodes) || !Array.isArray(project.edges)) {
    throw new Error('INVALID_PROJECT')
  }

  const migrated = migrateLegacyPromptNodes((project.nodes as WorkflowNode[]).map(cleanNode), (project.edges as Edge[]).map(cleanEdge))
  const history = includeCurrentResults(Array.isArray(project.history) ? project.history : [], migrated.nodes)
  const versions = indexResultVersions(history)
  const nodes = migrated.nodes.map<WorkflowNode>(node => {
    migrateSavedImageSettings(node.data)
    // Older projects stored a single selection on the committed image.
    if (node.data.kind === 'image' && node.data.fineLayerDraft?.version === 1 && !node.data.layerDocument && !node.data.layerSplitJob) {
      const outputIndex = nodeResultVersions(node, versions)?.outputIndex
      if (outputIndex !== undefined && outputIndex >= 0) node.data.fineLayerDraft = withFineDraft(undefined, outputIndex + 1, node.data.fineLayerDraft)
    }
    if (node.data.kind === 'outpaint' && (node.data.outpaintJob || node.data.outpaintGeneratedUrl)) return {
      ...node, data: { ...node.data, status: 'idle', error: '有尚未取回的扩图结果，点击续查可继续原任务。' },
    }
    if (node.data.status === 'generating' && (node.data.upscaleJob || node.data.layerSplitJob)) {
      return { ...node, data: { ...node.data, status: 'error', error: '任务尚未取回，请打开工具继续查询。' } }
    }
    const interrupted = node.data.status === 'generating'
      && (node.data.kind === 'image' || node.data.kind === 'video' || node.data.kind === 'outpaint')
    const hasMedia = Boolean(node.data.imageUrl || node.data.videoUrl)
    const results = hasMedia ? undefined : nodeResultVersions(node, versions)
    const output = results?.items[results.outputIndex]
    const pending = node.data.kind === 'image' ? node.data.imagePending : node.data.kind === 'video' && node.data.videoPending
    if (!output && !interrupted && !pending) return node
    return { ...node, data: {
      ...node.data, ...(output && versionMedia(output)),
      status: interrupted ? (hasMedia || output ? 'done' : 'idle') : node.data.status,
      ...(pending && { status: 'error' as const, error: pendingTaskMessage(pending) }),
    } }
  })

  return {
    version: project.version === 3 ? 3 : project.version === 2 ? 2 : 1,
    projectName: project.projectName || '导入项目',
    ...(typeof project.assistantProjectId === 'string' && /^[\da-f-]{36}$/i.test(project.assistantProjectId)
      && { assistantProjectId: project.assistantProjectId }),
    nodes,
    edges: normalizeImageInputEdges(migrated.edges, nodes),
    history,
    model3DScenes: project.model3DScenes && typeof project.model3DScenes === 'object'
      ? project.model3DScenes
      : {},
  }
}

type PackageResponse = {
  sessionId?: string
  relativePath?: string
  filePath?: string
  cancelled?: boolean
  error?: string
}

async function readPackageResponse(response: Response) {
  const payload = (await response.json().catch(() => null)) as PackageResponse | null
  if (!response.ok) throw new Error(payload?.error || '项目包处理失败')
  return payload
}

async function startProjectPackage() {
  const payload = await readPackageResponse(await fetch('/api/projects/package/start', { method: 'POST' }))
  if (!payload?.sessionId) throw new Error('无法创建项目包')
  return payload.sessionId
}

async function addImageToProjectPackage(sessionId: string, imageUrl: string, index: number) {
  const payload = await readPackageResponse(
    await fetch('/api/projects/package/add-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, imageUrl, index }),
    }),
  )
  if (!payload?.relativePath) throw new Error('图片写入项目包失败')
  return payload.relativePath
}

async function addVideoToProjectPackage(sessionId: string, videoUrl: string, fileName: string | undefined, index: number) {
  const payload = await readPackageResponse(
    await fetch('/api/projects/package/add-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, videoUrl, fileName, index }),
    }),
  )
  if (!payload?.relativePath) throw new Error('视频写入项目包失败')
  return payload.relativePath
}

async function addModelToProjectPackage(
  sessionId: string,
  sourceUrl: string,
  fileName: string,
  index: number,
) {
  const payload = await readPackageResponse(
    await fetch('/api/projects/package/add-model', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, sourceUrl, fileName, index }),
    }),
  )
  if (!payload?.relativePath) throw new Error('3D 模型写入项目包失败')
  return payload.relativePath
}

async function buildPackageProject(
  sessionId: string,
  projectName: string,
  nodes: WorkflowNode[],
  edges: Edge[],
  history: GenerationRecord[],
  assistantProjectId?: string,
) {
  const imageCache = new Map<string, string>()
  const videoCache = new Map<string, string>()
  let imageIndex = 0
  let videoIndex = 0

  async function cacheImage(imageUrl?: string) {
    if (!imageUrl) return imageUrl
    if (imageCache.has(imageUrl)) return imageCache.get(imageUrl)
    imageIndex += 1
    const relativePath = await addImageToProjectPackage(sessionId, imageUrl, imageIndex)
    imageCache.set(imageUrl, relativePath)
    return relativePath
  }

  async function cacheVideo(videoUrl?: string, fileName?: string) {
    if (!videoUrl) return videoUrl
    if (videoCache.has(videoUrl)) return videoCache.get(videoUrl)
    videoIndex += 1
    const relativePath = await addVideoToProjectPackage(sessionId, videoUrl, fileName, videoIndex)
    videoCache.set(videoUrl, relativePath)
    return relativePath
  }

  async function packageSeedance(job: SeedanceJob) {
    if (!job.edit) return job
    const sourceUrl = (await cacheVideo(job.edit.sourceUrl))!
    const referenceImageUrls = await Promise.all((job.referenceImageUrls ?? []).map(async url => (await cacheImage(url))!))
    return { ...job, edit: { ...job.edit, sourceUrl }, referenceImageUrls }
  }

  const cleanNodes: WorkflowNode[] = []
  for (const node of nodes) {
    const clean = cleanNode(node)
    cleanNodes.push({
      ...clean,
      data: {
        ...clean.data,
        imageUrl: await cacheImage(clean.data.imageUrl),
        videoUrl: await cacheVideo(clean.data.videoUrl, clean.data.sourceName),
        ...(clean.data.seedance && { seedance: await packageSeedance(clean.data.seedance) }),
        ...(clean.data.seedancePending && { seedancePending: await packageSeedance(clean.data.seedancePending) }),
        sourceImageUrl: await cacheImage(clean.data.sourceImageUrl),
        ...(clean.data.outpaintBaseImageUrl && { outpaintBaseImageUrl: await cacheImage(clean.data.outpaintBaseImageUrl) }),
        ...(clean.data.outpaintGeneratedUrl && { outpaintGeneratedUrl: clean.data.outpaintJob ? undefined : await cacheImage(clean.data.outpaintGeneratedUrl) }),
        maskUrl: await cacheImage(clean.data.maskUrl),
        layerDocument: clean.data.layerDocument ? {
          ...clean.data.layerDocument,
          layers: await Promise.all(clean.data.layerDocument.layers.map(async (layer) => ({ ...layer, imageUrl: (await cacheImage(layer.imageUrl))! }))),
          fillUndo: clean.data.layerDocument.fillUndo ? { ...clean.data.layerDocument.fillUndo, imageUrl: (await cacheImage(clean.data.layerDocument.fillUndo.imageUrl))! } : undefined,
        } : undefined,
        fineLayerDraft: clean.data.fineLayerDraft ? await mapFineDraftImages(clean.data.fineLayerDraft, async url => (await cacheImage(url))!) : undefined,
        sketch: clean.data.sketch ? {
          ...clean.data.sketch,
          layers: await Promise.all(clean.data.sketch.layers.map(async (layer) => ({ ...layer, imageUrl: await cacheImage(layer.imageUrl) }))),
        } : undefined,
      },
    })
  }

  const historyWithMedia: GenerationRecord[] = []
  const liveIds = new Set(cleanNodes.map(node => node.id))
  for (const item of history) {
    if (!liveIds.has(item.id)) continue
    historyWithMedia.push({
      ...item,
      imageUrl: await cacheImage(item.imageUrl),
      videoUrl: await cacheVideo(item.videoUrl),
      ...(item.seedance && { seedance: await packageSeedance(item.seedance) }),
    })
  }

  const sceneIds = cleanNodes
    .flatMap((node) => [node.data.model3DSceneId, ...sketchSceneIds(node.data.sketch)])
    .filter((sceneId): sceneId is string => Boolean(sceneId))
  const storedScenes = await readModel3DScenes(sceneIds)
  const missingSceneIds = [...new Set(sceneIds)].filter((sceneId) => !storedScenes[sceneId])
  if (missingSceneIds.length) {
    throw new Error('部分 3D 参考图缺少可编辑场景，请先点击参考图确认场景仍可打开。')
  }
  const modelAssetCache = new Map<string, string>()
  let modelIndex = 0
  const model3DScenes: Record<string, SavedModel3DScene> = {}

  for (const [sceneId, scene] of Object.entries(storedScenes)) {
    const items = [] as SavedModel3DScene['items']
    for (const item of scene.items) {
      if (item.kind !== 'imported-model' || !item.source?.url) {
        items.push(item)
        continue
      }
      const cacheKey = item.source.url
      let packagedUrl = modelAssetCache.get(cacheKey)
      if (!packagedUrl) {
        modelIndex += 1
        packagedUrl = await addModelToProjectPackage(
          sessionId,
          item.source.url,
          item.source.fileName,
          modelIndex,
        )
        modelAssetCache.set(cacheKey, packagedUrl)
      }
      items.push({
        ...item,
        source: { ...item.source, url: packagedUrl },
      })
    }
    model3DScenes[sceneId] = { ...scene, items }
  }

  return {
    version: 3,
    projectName,
    ...(assistantProjectId && { assistantProjectId }),
    nodes: cleanNodes,
    edges: edges.map(cleanEdge),
    history: historyWithMedia,
    model3DScenes,
  } satisfies ProjectFile
}

function projectPackageFileName(projectName: string) {
  const name = (projectName || 'ai-canvas')
    .split('')
    .map((char) => (char.charCodeAt(0) < 32 || /[<>:"/\\|?*]/.test(char) ? '-' : char))
    .join('')
    .replace(/\s+/g, '-')
    .slice(0, 90)
  return `${name || 'ai-canvas'}.aicanvas.zip`
}

function isPickerCancelled(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

async function requestProjectFileWritePermission(handle: ProjectArchiveFileHandle) {
  const permissionOptions = { mode: 'readwrite' } as const
  if (handle.queryPermission && (await handle.queryPermission(permissionOptions)) === 'granted') return true
  if (handle.requestPermission) return (await handle.requestPermission(permissionOptions)) === 'granted'
  return true
}

async function writeProjectPackage(handle: ProjectArchiveFileHandle, packageBlob: Blob) {
  const writable = await handle.createWritable()
  try {
    await writable.write(packageBlob)
    await writable.close()
  } catch (error) {
    await writable.abort?.().catch(() => undefined)
    throw error
  }
}

function getClientPosition(event: MouseEvent | TouchEvent): XYPosition | null {
  if ('changedTouches' in event) {
    const touch = event.changedTouches[0]
    return touch ? { x: touch.clientX, y: touch.clientY } : null
  }

  return { x: event.clientX, y: event.clientY }
}

function isKeyboardControlTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, button, a, [role="button"], [contenteditable="true"]'))
}

async function cancelProjectPackage(sessionId: string) {
  try {
    await fetch('/api/projects/package/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    })
  } catch {
    // The server also clears abandoned package sessions on restart.
  }
}

async function downloadCanvasImage(imageUrl: string, baseName: string, preview?: HTMLImageElement | null) {
  const { blob, extension } = await readCanvasImageFile(imageUrl, preview)
  downloadBlob(blob, `${baseName}.${extension}`)
}

async function downloadMediaFile(mediaUrl: string, filename: string) {
  const response = await fetch('/api/media/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mediaUrl }),
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(payload?.error || '素材下载失败')
  }
  downloadBlob(await response.blob(), filename)
}

function imageBaseName(projectName: string, nodeId: string, versions?: NodeResultVersions) {
  const suffix = versions && versions.items.length > 1 ? `-v${versions.viewedIndex + 1}` : ''
  return `${projectName || 'AI画布'}-${nodeId}${suffix}`
}

async function saveImageAndOpenFolder(imageUrl: string, filename: string) {
  const response = await fetch('/api/images/save-and-open', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, imageUrl }),
  })

  const payload = (await response.json().catch(() => null)) as { error?: string; filePath?: string; folderPath?: string } | null
  if (!response.ok) {
    throw new Error(payload?.error || '本地保存服务不可用')
  }

  return payload
}

function escapeSvg(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function getAspectRatioOption(size?: string) {
  const exactOption = aspectRatioOptions.find((option) => option.size === size)
  if (exactOption) return exactOption
  const { width, height } = parseImageSize(size)
  return nearestAspectRatioOption(width, height)
}

function parseImageSize(size?: string) {
  const [width, height] = (size || defaultApiConfig.size).split('x').map(Number)
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { width, height }
  }
  return { width: 1024, height: 1024 }
}

function createMockImage(prompt: string, size = defaultApiConfig.size) {
  const { width, height } = parseImageSize(size)
  const shortPrompt = prompt.length > 96 ? `${prompt.slice(0, 96)}...` : prompt
  const panelX = width * 0.11
  const panelY = height * 0.12
  const panelWidth = width * 0.78
  const panelHeight = height * 0.76
  const titleY = height * 0.2
  const captionY = height * 0.68
  const promptBoxY = height * 0.61
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#17212c"/>
          <stop offset="48%" stop-color="#101822"/>
          <stop offset="100%" stop-color="#0b0f17"/>
        </linearGradient>
        <radialGradient id="r" cx="32%" cy="28%" r="68%">
          <stop offset="0%" stop-color="#61c7e8" stop-opacity=".42"/>
          <stop offset="60%" stop-color="#6b7b8f" stop-opacity=".16"/>
          <stop offset="100%" stop-color="#000" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#g)"/>
      <rect width="${width}" height="${height}" fill="url(#r)"/>
      <g fill="none" stroke="#61c7e8" stroke-opacity=".2">
        <path d="M${width * 0.14} ${height * 0.66} C${width * 0.25} ${height * 0.5} ${width * 0.35} ${height * 0.8} ${width * 0.5} ${height * 0.58} S${width * 0.74} ${height * 0.47} ${width * 0.88} ${height * 0.29}" stroke-width="8"/>
        <path d="M${width * 0.12} ${height * 0.3} C${width * 0.25} ${height * 0.18} ${width * 0.42} ${height * 0.27} ${width * 0.51} ${height * 0.17} S${width * 0.72} ${height * 0.11} ${width * 0.87} ${height * 0.21}" stroke-width="5"/>
      </g>
      <rect x="${panelX}" y="${panelY}" width="${panelWidth}" height="${panelHeight}" rx="42" fill="#0b1016" fill-opacity=".7" stroke="#8fa1b3" stroke-opacity=".28"/>
      <circle cx="${width * 0.73}" cy="${height * 0.3}" r="${Math.min(width, height) * 0.11}" fill="#61c7e8" fill-opacity=".13" stroke="#b7c7d6" stroke-opacity=".28"/>
      <rect x="${width * 0.17}" y="${promptBoxY}" width="${width * 0.66}" height="${height * 0.15}" rx="24" fill="#121820" fill-opacity=".82"/>
      <text x="${width * 0.5}" y="${titleY}" text-anchor="middle" fill="#f8fafc" font-family="Arial, sans-serif" font-size="${Math.max(26, Math.min(width, height) * 0.04)}" font-weight="700">AI Canvas Preview</text>
      <text x="${width * 0.5}" y="${captionY}" text-anchor="middle" fill="#e0f2fe" font-family="Arial, sans-serif" font-size="${Math.max(20, Math.min(width, height) * 0.03)}" font-weight="700">模拟生成图</text>
      <foreignObject x="${width * 0.19}" y="${height * 0.7}" width="${width * 0.62}" height="${height * 0.1}">
        <div xmlns="http://www.w3.org/1999/xhtml" style="font: 22px Arial, sans-serif; color:#cbd5e1; text-align:center; line-height:1.35;">
          ${escapeSvg(shortPrompt)}
        </div>
      </foreignObject>
    </svg>`

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function getValueByPath(source: unknown, path: string) {
  if (!path.trim()) return source
  return path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((value, key) => {
      if (value && typeof value === 'object' && key in value) {
        return (value as Record<string, unknown>)[key]
      }
      return undefined
    }, source)
}

function imageFromResponse(source: unknown) {
  const fallbackUrl = getValueByPath(source, 'data.0.url')
  const fallbackBase64 = getValueByPath(source, 'data.0.b64_json')
  const value = fallbackUrl ?? fallbackBase64

  if (typeof value !== 'string' || !value) {
    throw new Error('接口响应中没有找到图片地址或 base64 图片。')
  }

  if (value.startsWith('http') || value.startsWith('data:image/')) return value
  return `data:image/png;base64,${value}`
}

async function requestGeneratedImage(prompt: string, config: ApiConfig, referenceImageUrls: string[] = [], maskUrl?: string, transparentBackground = false, tracking?: TaskTracking) {
  if (!tracking?.resume && config.mode === 'mock') {
    await new Promise((resolve) => window.setTimeout(resolve, 650))
    return createMockImage(prompt, config.size)
  }

  const background = transparentBackground && supportsTransparentPng(config.mode, config.model)
    ? { background: 'transparent' as const } : {}
  let imageUrl: string
  if (tracking?.resume) {
    imageUrl = await waitForGenerationTask(tracking.resume, config, tracking.signal, true)
  } else if (config.mode === 'openai') {
    imageUrl = await requestOpenAIImage({
      prompt, model: config.model, size: config.size, imageSize: config.imageSize, referenceImageUrls, maskUrl,
      ...background,
    }, tracking?.signal)
    return cacheCanvasImage(imageUrl).catch(() => imageUrl)
  } else if (config.mode === 'fal') {
    imageUrl = await requestFalImage({
      prompt, model: config.model, size: config.size, imageSize: config.imageSize, referenceImageUrls, maskUrl,
      ...background,
    }, tracking)
  } else {
    const response = await fetch('/api/images/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, config, referenceImageUrls, maskUrl, ...background, ...(tracking && { submitOnly: true }) }),
      signal: tracking?.signal,
    })

    const json = await response.json().catch(() => null)
    if (!response.ok) {
      const message = typeof json?.error === 'string' ? json.error : `请求失败：${response.status} ${response.statusText}`
      throw Object.assign(new Error(message), { status: response.status })
    }
    if (tracking && typeof json?.requestId === 'string' && json.requestId) {
      tracking.accepted(json.requestId)
      imageUrl = await waitForGenerationTask({ mode: 'apimart', model: config.model, requestId: json.requestId, edit: !!referenceImageUrls.length }, config, tracking.signal)
    } else {
      imageUrl = imageFromResponse(json)
    }
  }
  if (isLocalCanvas() && (config.mode === 'fal' || /^https?:\/\//i.test(imageUrl))) {
    try { return await cacheCanvasImage(imageUrl) } catch { return imageUrl }
  }
  if (isLocalCanvas() || imageUrl.startsWith('data:image/')) return imageUrl
  // A provider URL may expire while the canvas is open. Keep the bytes with this version when available.
  try {
    const { blob } = await readCanvasImageFile(imageUrl)
    return await imageFileAsDataUrl(blob)
  } catch { /* A provider URL can still display in the browser when the server cannot read it. */ }
  return imageUrl
}

function videoFromResponse(source: unknown) {
  const candidates = [
    getValueByPath(source, 'data.0.url'),
    getValueByPath(source, 'data.url'),
    getValueByPath(source, 'url'),
    getValueByPath(source, 'video_url'),
  ]
  const value = candidates.find((item): item is string => typeof item === 'string' && Boolean(item.trim()))
  if (!value) throw new Error('接口响应中没有找到视频地址。')
  return value
}

async function requestGeneratedVideo(
  prompt: string,
  config: ApiConfig,
  referenceImageUrls: string[] = [],
  referenceVideoUrls: string[] = [],
  tracking?: TaskTracking,
) {
  if (tracking?.resume) return waitForGenerationTask(tracking.resume, config, tracking.signal, true)
  const response = await fetch('/api/videos/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, config, referenceImageUrls, referenceVideoUrls, submitOnly: !!tracking }),
    signal: tracking?.signal,
  })

  const json = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof json?.error === 'string' ? json.error : `请求失败：${response.status} ${response.statusText}`
    throw Object.assign(new Error(message), { status: response.status })
  }
  if (tracking && typeof json?.requestId === 'string' && json.requestId) {
    tracking.accepted(json.requestId)
    return waitForGenerationTask({ mode: 'apimart', mediaType: 'video', model: config.videoModel, requestId: json.requestId }, config, tracking.signal)
  }
  return videoFromResponse(json)
}

async function cacheReferenceVideoFile(file: File) {
  const response = await fetch('/api/videos/cache', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name || 'reference-video.mp4'),
    },
    body: file,
  })
  const payload = (await response.json().catch(() => null)) as { videoUrl?: string; error?: string } | null
  if (!response.ok || !payload?.videoUrl) throw new Error(payload?.error || '参考视频上传失败')
  return payload.videoUrl
}

async function readVideoMetadata(file: File) {
  const objectUrl = URL.createObjectURL(file)
  try {
    return await new Promise<{ duration: number; width: number; height: number }>((resolve, reject) => {
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.onloadedmetadata = () => resolve({
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
      })
      video.onerror = () => reject(new Error('无法读取参考视频，请确认文件未损坏。'))
      video.src = objectUrl
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

async function validateReferenceVideoFile(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const acceptedType = file.type === 'video/mp4' || file.type === 'video/quicktime'
  if (!acceptedType && extension !== 'mp4' && extension !== 'mov') {
    throw new Error('参考视频仅支持 MP4 或 MOV 格式。')
  }
  if (!file.size) throw new Error('参考视频内容为空，请重新选择。')
  if (file.size > 100 * 1024 * 1024) throw new Error('单个参考视频不能超过 100 MB。')
  const metadata = await readVideoMetadata(file)
  if (!metadata.duration) throw new Error('无法读取参考视频时长，请重新选择。')
  if (metadata.duration > 120.05) throw new Error('单个视频不能超过 120 秒。')
  return metadata
}

async function readOutpaintRaster(url: string, signal?: AbortSignal) {
  const remote = /^https?:/i.test(url) && new URL(url).origin !== location.origin
  let src = url
  if (remote) src = await imageAsDataUrl(url, signal)
  else if (url.startsWith('blob:') || (!isLocalCanvas() && !url.startsWith('data:'))) {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('扩图素材暂时无法读取（' + response.status + '）。')
    src = await imageFileAsDataUrl(await response.blob())
  }
  const image = await loadCanvasImage(src, '无法读取扩图素材，请检查图片是否可用。')
  signal?.throwIfAborted()
  return image
}

function imageFileAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('无法读取剪贴板图片'))
    reader.readAsDataURL(file)
  })
}

function loadCanvasImage(imageUrl: string, errorMessage = '重绘图像加载失败') {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(errorMessage))
    image.src = imageUrl
  })
}

async function cacheCanvasImage(imageUrl: string) {
  // Hosted instances can lose their working directory. These pixels are already on the canvas.
  if (!isLocalCanvas() && imageUrl.startsWith('data:image/')) return imageUrl
  const response = await fetch('/api/images/cache', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageUrl }),
  })
  const payload = (await response.json().catch(() => null)) as { imageUrl?: string; error?: string } | null
  if (!response.ok || !payload?.imageUrl) throw new Error(payload?.error || '重绘结果缓存失败')
  return payload.imageUrl
}

async function requestReversePrompt(imageUrl: string, config: Partial<ApiConfig> | null, signal: AbortSignal) {
  if (!config?.apiKey?.trim()) throw new Error('请在顶部 API 设置中配置 API Mart Key。')
  const remote = /^(https?:)?\/\//i.test(imageUrl) && new URL(imageUrl, location.href).origin !== location.origin
  const source = remote ? await imageAsDataUrl(imageUrl, signal) : imageUrl
  const image = await loadCanvasImage(source, '参考图加载失败，请检查图片后重试。')
  signal.throwIfAborted()
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法读取图片像素，请重新打开图片。')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const response = await fetch('/api/images/reverse-prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
    body: JSON.stringify({ image: canvas.toDataURL('image/png'), endpoint: config.endpoint }),
    signal,
  })
  const result = await response.json().catch(() => null) as { prompt?: string; error?: string } | null
  if (!response.ok || !result?.prompt?.trim()) throw new Error(result?.error || '提示词反推失败，请重试。')
  return result.prompt.trim()
}

async function readReferenceDimensions(url: string) {
  const message = '无法读取 Image 1 的原始尺寸，请检查或更换参考图。'
  const image = await loadCanvasImage(url, message)
  if (!image.naturalWidth || !image.naturalHeight) throw new Error(message)
  return { width: image.naturalWidth, height: image.naturalHeight }
}

function referenceRequestSize(config: ApiConfig, width: number, height: number) {
  if (config.mode === 'mock') return `${width}x${height}`
  if (config.mode === 'fal' || config.mode === 'openai') return `${width}:${height}`
  if (config.model === apiMartNanoBanana3Model.id) return nearestFalAspectRatio(width, height, apiMartNanoBanana3Model.ratios)
  const ratio = width / height
  if (config.mode === 'apimart' && config.model === 'midjourney-v8.2') {
    const limit = config.imageSize === '2K' ? 4 : 14
    if (ratio > limit) return `${limit}:1`
    if (ratio < 1 / limit) return `1:${limit}`
    return `${width}:${height}`
  }
  // Choose the supported ratio that discards the least area during a centered crop.
  const distance = (option: typeof aspectRatioOptions[number]) => {
    const [w, h] = option.value.split(':').map(Number)
    return Math.abs(Math.log(ratio / (w / h)))
  }
  return aspectRatioOptions.reduce((best, option) => distance(option) < distance(best) ? option : best).size
}

async function fitImageToExactSize(imageUrl: string, width: number, height: number, fit: 'stretch' | 'cover' = 'stretch') {
  const safeWidth = Math.max(1, Math.round(width))
  const safeHeight = Math.max(1, Math.round(height))
  const image = await loadCanvasImage(await imageAsDataUrl(imageUrl))
  if (image.naturalWidth === safeWidth && image.naturalHeight === safeHeight) return imageUrl

  const canvas = document.createElement('canvas')
  canvas.width = safeWidth
  canvas.height = safeHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法恢复原图尺寸。')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (fit === 'cover') {
    const scale = Math.max(safeWidth / image.naturalWidth, safeHeight / image.naturalHeight)
    const cropWidth = safeWidth / scale
    const cropHeight = safeHeight / scale
    context.drawImage(image, (image.naturalWidth - cropWidth) / 2, (image.naturalHeight - cropHeight) / 2,
      cropWidth, cropHeight, 0, 0, safeWidth, safeHeight)
  } else {
    context.drawImage(image, 0, 0, safeWidth, safeHeight)
  }
  return cacheCanvasImage(canvas.toDataURL('image/png'))
}

async function compositeRepaintResult(sourceImageUrl: string, generatedImageUrl: string, maskUrl: string) {
  const [sourceDataUrl, generatedDataUrl, maskDataUrl] = await Promise.all([
    imageAsDataUrl(sourceImageUrl),
    imageAsDataUrl(generatedImageUrl),
    imageAsDataUrl(maskUrl),
  ])
  const [sourceImage, generatedImage, maskImage] = await Promise.all([
    loadCanvasImage(sourceDataUrl),
    loadCanvasImage(generatedDataUrl),
    loadCanvasImage(maskDataUrl),
  ])
  const width = sourceImage.naturalWidth
  const height = sourceImage.naturalHeight
  if (!width || !height) throw new Error('原图尺寸无效')

  const resultCanvas = document.createElement('canvas')
  const patchCanvas = document.createElement('canvas')
  const maskCanvas = document.createElement('canvas')
  for (const canvas of [resultCanvas, patchCanvas, maskCanvas]) {
    canvas.width = width
    canvas.height = height
  }

  const resultContext = resultCanvas.getContext('2d')
  const patchContext = patchCanvas.getContext('2d')
  const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true })
  if (!resultContext || !patchContext || !maskContext) throw new Error('浏览器无法合成重绘图像')

  resultContext.imageSmoothingQuality = 'high'
  patchContext.imageSmoothingQuality = 'high'
  maskContext.imageSmoothingQuality = 'high'
  resultContext.drawImage(sourceImage, 0, 0, width, height)
  maskContext.drawImage(maskImage, 0, 0, width, height)

  const maskPixels = maskContext.getImageData(0, 0, width, height)
  for (let index = 0; index < maskPixels.data.length; index += 4) {
    const alpha = maskPixels.data[index + 3]
    maskPixels.data[index] = 255
    maskPixels.data[index + 1] = 255
    maskPixels.data[index + 2] = 255
    maskPixels.data[index + 3] = alpha > 8 ? Math.min(255, (alpha - 8) * 1.5) : 0
  }
  maskContext.putImageData(maskPixels, 0, 0)

  patchContext.drawImage(generatedImage, 0, 0, width, height)
  patchContext.globalCompositeOperation = 'destination-in'
  patchContext.drawImage(maskCanvas, 0, 0)
  patchContext.globalCompositeOperation = 'source-over'
  resultContext.drawImage(patchCanvas, 0, 0)

  return cacheCanvasImage(resultCanvas.toDataURL('image/png'))
}

async function recolorRepaintMask(maskUrl: string, brushColor: RepaintBrushColor) {
  const maskImage = await loadCanvasImage(await imageAsDataUrl(maskUrl))
  const canvas = document.createElement('canvas')
  canvas.width = maskImage.naturalWidth
  canvas.height = maskImage.naturalHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('浏览器无法处理重绘区域')
  context.drawImage(maskImage, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const [red, green, blue] = repaintBrushOptions[brushColor].rgb
  for (let index = 0; index < pixels.data.length; index += 4) {
    if (pixels.data[index + 3] === 0) continue
    pixels.data[index] = red
    pixels.data[index + 1] = green
    pixels.data[index + 2] = blue
  }
  context.putImageData(pixels, 0, 0)
  return canvas.toDataURL('image/png')
}

function LightDirectionControl({
  value,
  disabled,
  onChange,
}: {
  value?: LightDirection
  disabled: boolean
  onChange: (direction: LightDirection) => void
}) {
  const orbitRef = useRef<HTMLDivElement>(null)
  const activePointerIdRef = useRef<number | null>(null)
  const metadata = lightDirectionMetadata(value)
  const direction = metadata.direction
  const magnitude = Math.hypot(direction.x, direction.y)
  const lampRadius = 40
  const rayAngle = Math.atan2(direction.y, direction.x) * 180 / Math.PI

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const orbit = orbitRef.current
    if (!orbit || disabled) return
    const rect = orbit.getBoundingClientRect()
    const radius = Math.max(1, Math.min(rect.width, rect.height) / 2 - 17)
    let x = (event.clientX - (rect.left + rect.width / 2)) / radius
    let y = (event.clientY - (rect.top + rect.height / 2)) / radius
    const distance = Math.hypot(x, y)
    if (distance > 1) {
      x /= distance
      y /= distance
    }
    onChange(normalizeLightDirection({ x, y, enabled: true }))
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    activePointerIdRef.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    updateFromPointer(event)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    updateFromPointer(event)
  }

  const stopDragging = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== event.pointerId) return
    activePointerIdRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const moveWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const step = event.shiftKey ? 0.2 : 0.08
    let nextX = direction.x
    let nextY = direction.y
    if (event.key === 'ArrowLeft') nextX -= step
    else if (event.key === 'ArrowRight') nextX += step
    else if (event.key === 'ArrowUp') nextY -= step
    else if (event.key === 'ArrowDown') nextY += step
    else if (event.key === 'Home') {
      nextX = defaultLightDirection.x
      nextY = defaultLightDirection.y
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onChange({ ...direction, enabled: !direction.enabled })
      return
    } else return
    event.preventDefault()
    event.stopPropagation()
    onChange(normalizeLightDirection({ x: nextX, y: nextY, enabled: true }))
  }

  return (
    <section className={`light-direction-control nodrag nopan nowheel ${direction.enabled ? 'enabled' : ''}`} aria-label="产品灯光方向">
      <div className="light-direction-head">
        <button
          className="light-direction-toggle"
          type="button"
          aria-pressed={direction.enabled}
          disabled={disabled}
          onClick={() => onChange({ ...direction, enabled: !direction.enabled })}
        >
          <Lightbulb size={14} />
          <span>{direction.enabled ? '灯光已开启' : '开启灯光'}</span>
        </button>
        <button
          className="light-direction-reset"
          type="button"
          title="恢复左上方默认灯光"
          aria-label="恢复左上方默认灯光"
          disabled={disabled}
          onClick={() => onChange({ ...defaultLightDirection, enabled: direction.enabled })}
        >
          <RefreshCw size={13} />
          重置
        </button>
      </div>
      <div className="light-direction-body">
        <div
          ref={orbitRef}
          className="light-direction-orbit"
          role="application"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          aria-label={`拖动灯光方向，当前${metadata.label}${metadata.label === '正前方' ? '' : `，方位 ${metadata.angle} 度`}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
          onKeyDown={moveWithKeyboard}
        >
          <span
            className="light-direction-ray"
            style={{
              width: `${magnitude * lampRadius}px`,
              transform: `translateY(-50%) rotate(${rayAngle}deg)`,
            }}
            aria-hidden="true"
          />
          <span className="light-direction-product" aria-hidden="true"><Box size={16} /></span>
          <span
            className="light-direction-lamp"
            style={{
              left: `calc(50% + ${direction.x * lampRadius}px)`,
              top: `calc(50% + ${direction.y * lampRadius}px)`,
            }}
            aria-hidden="true"
          >
            <Lightbulb size={15} />
          </span>
        </div>
        <div className="light-direction-copy">
          <strong>{metadata.label}</strong>
          <span>{metadata.label === '正前方' ? '正面主光' : `${metadata.angle}° 方位`}</span>
          <small>拖动灯光图标，高光同向，阴影反向</small>
        </div>
      </div>
    </section>
  )
}

function ApiModeSelect({ value, onChange }: { value: ApiMode; onChange: (mode: ApiMode) => void }) {
  const pickerRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const selectedOption = apiModeOptions.find((option) => option.value === value) ?? apiModeOptions[0]

  useEffect(() => {
    if (!open) return

    const closeWhenClickingOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !pickerRef.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    window.addEventListener('pointerdown', closeWhenClickingOutside)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('pointerdown', closeWhenClickingOutside)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div ref={pickerRef} className={`api-mode-picker ${open ? 'open' : ''}`}>
      <button
        className="api-mode-select"
        type="button"
        aria-label="API 模式"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selectedOption.label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="api-mode-menu" role="listbox" aria-label="API 模式选项">
          {apiModeOptions.map((option) => {
            const selected = option.value === value
            return (
              <button
                className={`api-mode-option ${selected ? 'selected' : ''}`}
                type="button"
                role="option"
                aria-selected={selected}
                key={option.value}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
              >
                <span>{option.label}</span>
                {selected && <Check size={14} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function WorkflowCard({ data, id: nodeId, selected }: NodeProps<WorkflowNode>) {
  const wires = useWireActivity()
  const updateNodeInternals = useUpdateNodeInternals()
  const cardRef = useRef<HTMLDivElement>(null)
  const [downloadError, setDownloadError] = useState<{ url: string; message: string }>()
  const resultVideoRef = useRef<HTMLVideoElement>(null)
  const replaceImageInputRef = useRef<HTMLInputElement>(null)
  const replaceVideoInputRef = useRef<HTMLInputElement>(null)
  const promptTextareaRef = useRef<HTMLTextAreaElement>(null)
  const generationPanelRef = useRef<HTMLElement>(null)
  const ensurePanelVisibleRef = useRef(data.onEnsureGenerationPanelVisible)
  ensurePanelVisibleRef.current = data.onEnsureGenerationPanelVisible
  const isPromptComposingRef = useRef(false)
  const lastCommittedPromptRef = useRef(data.prompt || '')
  const [promptDraft, setPromptDraft] = useState(data.prompt || '')
  const [promptWarning, setPromptWarning] = useState('')
  const [promptMentionBindings, setPromptMentionBindings] = useState<PromptMentionBinding[]>(data.promptMentions || [])
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionStart, setMentionStart] = useState(0)
  const [mentionSelection, setMentionSelection] = useState(0)
  const [decodedSize, setDecodedSize] = useState<{ url: string; width: number; height: number }>()
  const isImage = data.kind === 'image'
  const isVideo = data.kind === 'video'
  const isElementEditResult = isImage && Boolean(data.elementEditOperations?.length)
  const isMultiAngleResult = isImage && Boolean(data.multiAngleSettings)
  const isLayerSplitResult = Boolean(data.layerDocument || data.layerSplitJob)
  const isUpscaleResult = Boolean(data.upscaleJob)
  const isDirectEditResult = isElementEditResult || isMultiAngleResult || isLayerSplitResult || isUpscaleResult || Boolean(data.layerElementName)
  const isEditVideo = isVideo && data.seedanceEditNode
  const supportsPromptMentions = (isImage || isVideo) && !isDirectEditResult && !isEditVideo
  const isReference = data.kind === 'reference'
  const isVideoReference = data.kind === 'video-reference'
  const isRepaint = data.kind === 'repaint'
  const isOutpaint = data.kind === 'outpaint'
  const isGroup = data.kind === 'group'
  const isGenerating = data.status === 'generating'
  const versions = data.resultVersions
  const viewedVersion = versions?.items[versions.viewedIndex]
  const showVersionPrompt = !isGenerating && versions && viewedVersion &&
    (versions.viewedIndex !== versions.outputIndex || versions.inspectPrompt)
  const shownJob = viewedVersion ? viewedVersion.seedance : data.seedance
  const previewModel = viewedVersion?.model ?? data.model
  // A previous version can still be transparent after changing the provider or turning the switch off.
  const showAlpha = data.layerElementName || previewModel === nanoBanana3Model.id || previewModel === apiMartNanoBanana3Model.id ||
    openAIModelIds.some(id => id === previewModel)
  const shownImageUrl = viewedVersion?.type === 'image' ? viewedVersion.url : data.imageUrl
  const shownVideoUrl = viewedVersion?.type === 'video' ? viewedVersion.url : data.videoUrl
  function tryVideoPreview(video: HTMLVideoElement) {
    const preview = shownVideoUrl && seedancePreviewUrl(shownVideoUrl)
    if (preview && video.getAttribute('src') !== preview) video.src = preview
  }
  const downloadSource = isVideo ? shownVideoUrl : shownImageUrl
  async function saveDisplayedMedia(save: WorkflowNodeData['onDownload']) {
    if (!save || !downloadSource) return
    setDownloadError(undefined)
    const preview = cardRef.current?.querySelector<HTMLImageElement>('img.node-image, img.outpaint-result')
    try { await save(nodeId, preview) }
    catch (error) {
      setDownloadError({ url: downloadSource, message: error instanceof Error ? error.message : '素材下载失败。' })
    }
  }
  const resultUrl = isVideo ? shownVideoUrl : (isImage || isOutpaint || isRepaint) ? shownImageUrl : undefined
  const isDone = data.status === 'done'
  const isError = data.status === 'error'
  const promptMentionOptions = supportsPromptMentions ? (data.promptMentionOptions || []) : []
  const filteredPromptMentionOptions = promptMentionOptions.filter((option) => {
    const query = mentionQuery.trim().toLocaleLowerCase()
    if (!query) return true
    return option.token.toLocaleLowerCase().includes(query) || option.label.toLocaleLowerCase().includes(query)
  })
  const visiblePromptMentions = activePromptMentions(promptDraft, promptMentionBindings)
  const followsReference = isImage && !isDirectEditResult && data.followReferenceSize === true
  const firstReferenceUrl = followsReference ? data.referenceSizeInputUrl : undefined
  const [referenceMeasurement, setReferenceMeasurement] = useState<{ url: string; size?: string }>()
  useEffect(() => {
    if (!firstReferenceUrl) {
      setReferenceMeasurement(undefined)
      return
    }
    let current = true
    readReferenceDimensions(firstReferenceUrl).then(({ width, height }) => {
      if (current) setReferenceMeasurement({ url: firstReferenceUrl, size: `${width}x${height}` })
    }, () => {
      if (current) setReferenceMeasurement({ url: firstReferenceUrl })
    })
    return () => { current = false }
  }, [firstReferenceUrl])
  const measurement = referenceMeasurement?.url === firstReferenceUrl ? referenceMeasurement : undefined
  const selectedAspectRatio = getAspectRatioOption(data.size)
  const isHappyWan = isVideo && data.model === 'happywan-prime'
  const happyWanSize = isHappyWan ? videoCanvasSize('happywan-prime', data.size || 'auto') : undefined
  const frameSize = (isGenerating || !resultUrl ? measurement?.size : viewedVersion?.size) || happyWanSize || data.size
  const autoSize = !frameSize || frameSize === 'auto'
  const nodePixelSize = autoSize && !isGenerating && decodedSize && decodedSize.url === resultUrl
    ? decodedSize : parseImageSize(frameSize)
  const referenceUrl = isVideoReference ? data.videoUrl : isReference ? shownImageUrl : undefined
  const referenceDimensions = decodedSize && decodedSize.url === referenceUrl ? decodedSize : undefined
  const referencePixels = isReference || isVideoReference ? referenceDimensions || referenceFramePixels(data) : undefined
  const referenceImageRatio = referenceDimensions ? getReferenceImageRatio(referenceDimensions.width, referenceDimensions.height) : '—'
  const referencePixelSize = referenceDimensions ? `${referenceDimensions.width} × ${referenceDimensions.height}` : ''
  const cardWidth = referencePixels ? mediaCardWidth(referencePixels, 312) : isImage || isVideo || isOutpaint ? mediaCardWidth(nodePixelSize) : undefined
  const nodeFrameAspectRatio = `${nodePixelSize.width} / ${nodePixelSize.height}`
  const sourceWidth = data.sourceWidth || 1024
  const sourceHeight = data.sourceHeight || 1024
  const configuredModelName = data.model?.trim() || ''
  const usesNodeModelSettings = data.apiMode === 'apimart' || data.apiMode === 'fal' || data.apiMode === 'openai'
  const imageModelConfig = findCanvasImageModel(configuredModelName)
  const selectedImageSize = data.imageSize && imageModelConfig.resolutions.includes(data.imageSize)
    ? data.imageSize
    : data.imageSize || imageModelConfig.defaultResolution
  const videoModelConfig = findApiMartVideoModel(configuredModelName)
  const isSeedance = isVideo && videoModelConfig.id === 'seedance-2.5'
  const draftMode = isSeedance && data.seedanceDraft === true
  const isMuseVideo = isVideo && videoModelConfig.id === 'muse-video-ext'
  const selectedVideoResolution = data.videoResolution && videoModelConfig.resolutions.includes(data.videoResolution)
    ? data.videoResolution
    : videoModelConfig.defaultResolution
  const requestedVideoDuration = Number(data.videoDuration)
  const selectedVideoDuration = Number.isFinite(requestedVideoDuration)
    ? Math.min(videoModelConfig.maxDuration, Math.max(videoModelConfig.minDuration, Math.round(requestedVideoDuration)))
    : videoModelConfig.defaultDuration
  const panelOpen = supportsPromptMentions && (data.generationPanelOpen ?? selected)
  const imageResolutionOptions = data.imageResolutionOptions ?? (usesNodeModelSettings ? imageModelConfig.resolutions : [])
  const supportsReferenceVideo = isVideo && videoModelConfig.maxReferenceVideos > 0
  const modelOptions = data.generationModelOptions ?? (isVideo ? apiMartVideoModels : providerImageModels(data.apiMode ?? 'mock') ?? [{ id: configuredModelName, label: apiModelDisplayName(configuredModelName) || '当前模型' }])
  const selectedModelId = isVideo ? videoModelConfig.id : usesNodeModelSettings ? imageModelConfig.id : configuredModelName
  const selectedModelLabel = modelOptions.find((model) => model.id === selectedModelId)?.label || apiModelDisplayName(configuredModelName) || '当前模型'
  const nodeTitle = isEditVideo ? '片段修改 · Seedance 2.5' : isUpscaleResult ? `高清修复 · ${data.upscaleJob!.factor}× · ${nodePixelSize.width} × ${nodePixelSize.height}` : data.layerElementName ? `图层 · ${data.layerElementName}` : isLayerSplitResult
    ? `分层结果 · ${data.layerDocument ? `${data.layerDocument.layers.length} 个图层` : '图层拆分'}`
    : isElementEditResult
    ? `元素编辑结果 · ${sourceWidth} × ${sourceHeight}`
    : isMultiAngleResult
      ? `多角度结果 · ${sourceWidth} × ${sourceHeight}`
    : isReference || isVideoReference
      ? (data.sourceName || data.title)
      : viewedVersion && versions && versions.viewedIndex !== versions.outputIndex && !isGenerating
        ? `版本 ${versions.viewedIndex + 1} · ${versionModelLabel(viewedVersion)}`
      : isImage || isVideo
        ? (isImage && data.apiMode === 'openai' ? 'OpenAI · ' : isImage && data.apiMode === 'fal' ? 'fal · ' : '') + (apiModelDisplayName(configuredModelName) || data.title)
        : data.title
  const imageInputSlots = isEditVideo ? [] : isImage || isVideo
    ? data.imageInputSlots?.length
      ? data.imageInputSlots
      : [{ id: `${imageInputHandlePrefix}1`, index: 1, connected: false }]
    : [{ id: 'image', index: 1, connected: Boolean(data.imageInputConnected) }]
  const videoInputSlots = isEditVideo ? [{ id: videoInputHandlePrefix + '1', index: 1, connected: !!data.videoInputConnected }] : supportsReferenceVideo
    ? data.videoInputSlots?.length
      ? data.videoInputSlots
      : [{ id: `${videoInputHandlePrefix}1`, index: 1, connected: false }]
    : []
  const totalInputSlots = imageInputSlots.length + videoInputSlots.length
  const portStep = totalInputSlots > 6 ? 32 : 42
  const expandedPortHeight = (totalInputSlots - 1) * portStep
  const reference = isReference || isVideoReference
  function inputHandle(slot: typeof imageInputSlots[number], row: number, video: boolean) {
    const label = video ? (isEditVideo ? '原片' : `Video ${slot.index}`)
      : (isImage || isVideo ? `Image ${slot.index}` : 'Image')
    const free = !slot.connected && !isEditVideo
    const link = wires.inputs.get(nodeId)?.get(slot.id)
    const mode = link && wires.modes.get(link.id)
    const active = mode === 'on' || mode === 'hot'
    return (
      <Handle key={slot.id} id={slot.id} type="target" position={Position.Left}
        className={`node-handle ${video ? 'video' : 'image'}-input-handle ${slot.connected ? 'connected' : ''} ${active ? 'wire-active' : ''}`}
        style={{ top: `calc(50% + ${row * portStep - expandedPortHeight / 2}px)` }}
        isConnectable={free} isConnectableStart={free} aria-label={`${label} 输入`}
        title={isEditVideo ? '此版本使用编辑时的原片' : link ? `点击追踪 ${label} 的来源`
          : `连接到 ${label}，或向左拖出参考${video ? '视频' : '图'}节点`}
        onPointerEnter={event => {
          if (link && event.pointerType !== 'touch' && !event.currentTarget.dataset.wireDrop) wires.trace({ edge: link.id })
        }}
        onPointerLeave={() => { if (link) wires.trace() }}
        onClickCapture={event => {
          if (!link || event.currentTarget.dataset.wireDrop) return
          event.stopPropagation()
          wires.pick(link.id)
        }}
      >
        <span className={link?.transferStartedAt === undefined ? 'port-ring' : 'port-ring wire-arrive'} />
        <span className="node-port-label" aria-hidden="true">
          {video ? <Video size={14} /> : <ImageIcon size={14} />}{label}
        </span>
      </Handle>
    )
  }
  const imageSlotSignature = [
    ...imageInputSlots.map((slot) => `${slot.id}:${slot.connected}`),
    ...videoInputSlots.map((slot) => `${slot.id}:${slot.connected}`),
  ].join('|')

  useEffect(() => {
    updateNodeInternals(nodeId)
    if (!panelOpen && !(selected && data.generationPanelOpen)) return
    let timer: number | undefined
    const ensureVisible = () => {
      window.clearTimeout(timer)
      // Wait for the canvas to finish fitting the new nodes.
      timer = window.setTimeout(() => ensurePanelVisibleRef.current?.(nodeId), 300)
    }
    const panel = generationPanelRef.current
    const observer = new ResizeObserver(ensureVisible)
    if (cardRef.current) {
      if (panel) observer.observe(panel)
      observer.observe(cardRef.current)
      const canvas = cardRef.current.closest('.react-flow')
      if (canvas) observer.observe(canvas)
    }
    window.addEventListener('resize', ensureVisible)
    ensureVisible()
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('resize', ensureVisible)
    }
  }, [imageSlotSignature, expandedPortHeight, nodeId, updateNodeInternals, panelOpen, selected, data.generationPanelOpen, data.size, nodeFrameAspectRatio])

  useEffect(() => {
    const nextPrompt = data.prompt || ''
    lastCommittedPromptRef.current = nextPrompt
    if (!isPromptComposingRef.current) setPromptDraft(nextPrompt)
  }, [data.prompt])

  useEffect(() => {
    setPromptMentionBindings(data.promptMentions || [])
  }, [data.promptMentions])

  useEffect(() => {
    if (isGenerating || !panelOpen || showVersionPrompt) {
      setMentionMenuOpen(false)
    }
  }, [isGenerating, panelOpen, showVersionPrompt])

  useEffect(() => {
    setPromptWarning('')
  }, [panelOpen, selectedModelId, promptDraft, promptMentionOptions.length])

  function rememberDecodedSize(url: string | undefined, width: number, height: number) {
    if (url && width > 0 && height > 0) setDecodedSize({ url, width, height })
  }

  function openResultPreview(event: ReactMouseEvent<HTMLButtonElement>, compare = false) {
    event.stopPropagation()
    if (!resultUrl || isGenerating || !data.onPreviewResult) return
    const player = resultVideoRef.current
    const playback = player ? {
      currentTime: player.ended ? 0 : player.currentTime,
      paused: player.paused || player.ended,
      muted: player.muted,
      volume: player.volume,
      playbackRate: player.playbackRate,
    } : undefined
    player?.pause()
    data.onPreviewResult({
      nodeId,
      type: isVideo ? 'video' : 'image',
      url: resultUrl,
      initialRatio: nodePixelSize.width / nodePixelSize.height,
      compare,
      playback,
    })
  }

  const selectNodeModel = (modelId: string) => {
    if (modelId === selectedModelId) return
    if (isImage) data.onChangeImageModel?.(nodeId, modelId)
    if (isVideo) data.onChangeVideoModel?.(nodeId, modelId)
  }

  const commitPromptDraft = (nextPrompt: string, nextMentions?: PromptMentionBinding[]) => {
    const retainedMentions = (nextMentions || promptMentionBindings).filter((mention) => promptContainsMentionToken(nextPrompt, mention.token))
    setPromptMentionBindings(retainedMentions)
    if (lastCommittedPromptRef.current === nextPrompt && nextMentions === undefined) return
    lastCommittedPromptRef.current = nextPrompt
    data.onChangePrompt?.(nodeId, nextPrompt, retainedMentions)
  }

  const updatePromptMentionMenu = (value: string, caret: number | null) => {
    if (!supportsPromptMentions || caret === null) {
      setMentionMenuOpen(false)
      return
    }
    const beforeCaret = value.slice(0, caret)
    const match = beforeCaret.match(/@([^\s@，。！？；：]*)$/)
    if (!match) {
      setMentionMenuOpen(false)
      return
    }
    setMentionStart(caret - match[0].length)
    setMentionQuery(match[1])
    setMentionSelection(0)
    setMentionMenuOpen(true)
  }

  const insertPromptMention = (option: PromptMentionOption) => {
    const textarea = promptTextareaRef.current
    const caret = textarea?.selectionStart ?? promptDraft.length
    const existingBinding = promptMentionBindings.find((mention) => mention.nodeId === option.nodeId)
    let token = existingBinding?.token || option.token
    if (promptMentionBindings.some((mention) => mention.token === token && mention.nodeId !== option.nodeId)) {
      const prefix = option.kind === 'image' ? '@Image' : '@Video'
      let suffix = 1
      while (promptMentionBindings.some((mention) => mention.token === `${prefix}${suffix}`)) suffix += 1
      token = `${prefix}${suffix}`
    }
    const nextPrompt = `${promptDraft.slice(0, mentionStart)}${token} ${promptDraft.slice(caret)}`
    const nextBinding: PromptMentionBinding = {
      token,
      nodeId: option.nodeId,
      kind: option.kind,
      label: option.label,
    }
    const nextMentions = [
      ...promptMentionBindings.filter((mention) => mention.nodeId !== option.nodeId && mention.token !== token),
      nextBinding,
    ]
    setPromptDraft(nextPrompt)
    commitPromptDraft(nextPrompt, nextMentions)
    setMentionMenuOpen(false)
    window.setTimeout(() => {
      const nextCaret = mentionStart + token.length + 1
      promptTextareaRef.current?.focus()
      promptTextareaRef.current?.setSelectionRange(nextCaret, nextCaret)
    }, 0)
  }

  function runGeneration() {
    data.onGenerate?.(nodeId, message => {
      setPromptWarning(message)
      promptTextareaRef.current?.focus({ preventScroll: true })
    })
  }

  const promptEditor = (
    <div className="image-prompt-control nodrag nopan nowheel">
      <span className="image-prompt-heading">
        <span>提示词</span>
        {!isGenerating && !promptWarning && versions && viewedVersion && viewedVersion.prompt !== promptDraft && (
          <button type="button" onClick={() => data.onViewVersion?.(nodeId, versions.viewedIndex, true)}>
            查看本版提示词
          </button>
        )}
        {promptWarning && <span className="prompt-required" role="alert" id={`prompt-warning-${nodeId}`}>{promptWarning}</span>}
      </span>
      <div className="prompt-editor-shell">
        <textarea
          ref={promptTextareaRef}
          aria-label={isVideo ? '视频生成提示词' : isImage ? '图像生成提示词' : '提示词'}
          aria-invalid={promptWarning ? true : undefined}
          aria-describedby={promptWarning ? `prompt-warning-${nodeId}` : undefined}
          value={promptDraft}
          rows={4}
          placeholder={supportsPromptMentions ? '输入提示词，键入 @ 引用已连接素材' : '输入提示词'}
          onCompositionStart={() => {
            isPromptComposingRef.current = true
          }}
          onCompositionEnd={(event) => {
            isPromptComposingRef.current = false
            const nextPrompt = event.currentTarget.value
            setPromptDraft(nextPrompt)
            commitPromptDraft(nextPrompt)
            updatePromptMentionMenu(nextPrompt, event.currentTarget.selectionStart)
          }}
          onKeyDown={(event) => {
            if (mentionMenuOpen && !isPromptComposingRef.current) {
              if (event.key === 'ArrowDown' && filteredPromptMentionOptions.length) {
                event.preventDefault()
                setMentionSelection((current) => (current + 1) % filteredPromptMentionOptions.length)
              } else if (event.key === 'ArrowUp' && filteredPromptMentionOptions.length) {
                event.preventDefault()
                setMentionSelection((current) => (current - 1 + filteredPromptMentionOptions.length) % filteredPromptMentionOptions.length)
              } else if ((event.key === 'Enter' || event.key === 'Tab') && filteredPromptMentionOptions[mentionSelection]) {
                event.preventDefault()
                insertPromptMention(filteredPromptMentionOptions[mentionSelection])
              } else if (event.key === 'Escape') {
                event.preventDefault()
                setMentionMenuOpen(false)
              }
            }
            event.stopPropagation()
          }}
          onClick={(event) => updatePromptMentionMenu(event.currentTarget.value, event.currentTarget.selectionStart)}
          onBlur={() => window.setTimeout(() => setMentionMenuOpen(false), 80)}
          onChange={(event) => {
            const nextPrompt = event.currentTarget.value
            setPromptDraft(nextPrompt)
            if (!isPromptComposingRef.current) {
              commitPromptDraft(nextPrompt)
              updatePromptMentionMenu(nextPrompt, event.currentTarget.selectionStart)
            }
          }}
        />
        {supportsPromptMentions && mentionMenuOpen && (
          <div className="prompt-mention-menu nodrag nopan nowheel" role="listbox" aria-label="可引用素材">
            <div className="prompt-mention-menu-title"><AtSign size={13} /> 引用已连接素材</div>
            {filteredPromptMentionOptions.length ? filteredPromptMentionOptions.map((option, index) => (
              <button
                key={`${option.nodeId}-${option.kind}`}
                className={`prompt-mention-option ${index === mentionSelection ? 'selected' : ''}`}
                type="button"
                role="option"
                aria-selected={index === mentionSelection}
                onPointerDown={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  insertPromptMention(option)
                }}
              >
                <span className="prompt-mention-preview" aria-hidden="true">
                  {option.kind === 'image' && option.previewUrl
                    ? <img src={option.previewUrl} alt="" draggable={false} />
                    : <Video size={15} />}
                </span>
                <span className="prompt-mention-option-copy">
                  <strong>{option.token}</strong>
                  <small>{option.label}</small>
                </span>
                <em>{option.kind === 'image' ? `Image ${option.slotIndex}` : `Video ${option.slotIndex}`}</em>
              </button>
            )) : (
              <div className="prompt-mention-empty">
                {promptMentionOptions.length ? '没有匹配的素材' : '请先把参考图或参考视频连接到当前生成框'}
              </div>
            )}
          </div>
        )}
        {supportsPromptMentions && visiblePromptMentions.length > 0 && (
          <div className="prompt-mention-chips" aria-label="提示词已引用素材">
            {visiblePromptMentions.map((mention) => {
              const available = promptMentionOptions.some((option) => option.nodeId === mention.nodeId)
              return (
                <button
                  key={`${mention.token}-${mention.nodeId}`}
                  className={available ? '' : 'missing'}
                  type="button"
                  title={available ? `定位 ${mention.label}` : `${mention.label} 未连接到当前生成框`}
                  onClick={() => data.onLocatePromptMention?.(mention.nodeId)}
                >
                  {mention.kind === 'image' ? <ImageIcon size={11} /> : <Video size={11} />}
                  {mention.token}
                  {!available && <AlertTriangle size={11} />}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )

  if (isGroup) {
    return (
      <div className={`workflow-group ${selected ? 'selected' : ''}`}>
        <div className="workflow-group-head">
          <GroupIcon size={15} />
          <span className="workflow-group-name" title={data.title}>{data.title}</span>
          <small>{data.memberCount ?? 0} 个节点</small>
          <div className="workflow-group-actions nodrag nopan">
            <button type="button" title="重命名分组" aria-label="重命名分组" onClick={() => data.onRenameGroup?.(nodeId)}>
              <Pencil size={13} />
            </button>
            <button type="button" title="删除整个分组" aria-label="删除整个分组" onClick={() => data.onDelete?.(nodeId)}>
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`workflow-node-shell ${selected ? 'selected' : ''}`}>
    <div
      ref={cardRef}
      className={`workflow-node ${selected ? 'selected' : ''} ${data.kind} ${wires.active.has(nodeId) ? 'wire-active' : ''} ${reference && wires.muted.has(nodeId) ? 'wire-muted' : ''}`}
      style={{ width: cardWidth, minHeight: totalInputSlots > 4 ? expandedPortHeight + 72 : undefined }}
      onPointerEnter={event => {
        if (reference && data.outputConnected && !event.buttons && event.pointerType !== 'touch') wires.trace({ source: nodeId })
      }}
      onPointerLeave={() => { if (reference && data.outputConnected) wires.trace() }}
      onClick={event => {
        // Let the handle finish click-to-connect without selecting its parent card.
        if (event.target instanceof Element && event.target.closest('.node-handle')) event.stopPropagation()
      }}
      title={mediaDataForCopy(data) ? '按住 Alt 并用鼠标左键拖动，可创建保留提示词的独立副本' : undefined}
    >
      {selected && (isVideo || isVideoReference) && !isGenerating && !data.seedancePending && !data.videoPending && (shownVideoUrl || shownJob?.edit) && (
        <div className="image-context-actions nodrag nopan nowheel" role="toolbar" aria-label="视频操作"
          onPointerDown={event => event.stopPropagation()}>
          {shownVideoUrl && <button type="button" onClick={() => data.onVideoEdit?.(nodeId, false)}>
            <Scissors size={14} />片段修改
          </button>}
          {shownJob?.edit && <button type="button" onClick={() => data.onVideoEdit?.(nodeId, true)}>
            <RefreshCw size={14} />{shownVideoUrl ? '对比与调整' : '重新编辑'}
          </button>}
        </div>
      )}
      {selected && !isGenerating && (isImage || ((isReference || isOutpaint || isRepaint) && shownImageUrl)) && (
        <div
          className="image-context-actions nodrag nopan nowheel"
          role="toolbar"
          aria-label="图片操作"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {(isReference || isImage) && (
            <>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => data.onOpenLightDirection?.(nodeId)}
              >
                <Lightbulb size={14} />
                调整灯光
              </button>
              {(shownImageUrl || isLayerSplitResult || isUpscaleResult) && <>
              <button
                type="button"
                disabled={!shownImageUrl || isGenerating}
                title={shownImageUrl ? '打开多角度编辑器' : '请先上传或生成图片'}
                onClick={() => data.onOpenMultiAngle?.(nodeId)}
              >
                <Rotate3D size={14} />
                多角度编辑
              </button>
              <button
                type="button"
                disabled={!shownImageUrl || isGenerating}
                title={shownImageUrl ? '打开元素编辑工作台' : '请先上传或生成图片'}
                onClick={() => data.onOpenElementEdit?.(nodeId)}
              >
                <Wand2 size={14} />
                元素编辑
              </button>
              <button
                type="button"
                disabled={isLayerSplitResult ? false : !shownImageUrl || isGenerating}
                title={isLayerSplitResult ? '查看图层并导出 PSD' : '将画面拆分为透明图层'}
                onClick={() => data.onOpenLayerSplit?.(nodeId)}
              >
                <Layers size={14} />
                {isLayerSplitResult ? '编辑图层 / PSD' : '图层拆分'}
              </button>
              <button type="button" disabled={!isUpscaleResult && (!shownImageUrl || isGenerating)} title={isUpscaleResult ? '查看高清修复与原图对比' : '保真放大与高清修复'} onClick={() => data.onOpenUpscale?.(nodeId)}>
                <ScanSearch size={14} />高清修复
              </button>
              </>}
            </>
          )}
          {shownImageUrl && <>
          <button type="button" disabled={!shownImageUrl || isGenerating} title="扩展图片画布" onClick={() => data.onOpenOutpaint?.(nodeId, shownImageUrl)}>
            <Expand size={14} />AI 扩图
          </button>
          <button type="button" disabled={!shownImageUrl} title={shownImageUrl ? '从当前图片反推提示词' : '请先上传或生成图片'}
            onClick={() => shownImageUrl && data.onOpenReversePrompt?.({ nodeId, imageUrl: shownImageUrl, versionIndex: viewedVersion ? versions?.viewedIndex : undefined })}>
            <ScanText size={14} />提示词反推
          </button>
          </>}
        </div>
      )}
      {(isImage || isVideo || isOutpaint) && (
        <>
          {imageInputSlots.map((slot, index) => inputHandle(slot, index, false))}
          {videoInputSlots.map((slot, index) => inputHandle(slot, imageInputSlots.length + index, true))}
        </>
      )}
      <div className="node-head">
        <div className="node-title">
          {isRepaint ? (
            <Brush size={15} />
          ) : isOutpaint ? (
            <Expand size={15} />
          ) : isImage ? (
            <ImageIcon size={15} />
          ) : isVideo ? (
            <Video size={15} />
          ) : isVideoReference ? (
            <Video size={15} />
          ) : isReference ? (
            <UploadCloud size={15} />
          ) : (
            <Wand2 size={15} />
          )}
          {isVideo && !isGenerating && shownVideoUrl && shownJob?.draft && <b className="seedance-draft-badge" title={draftNotice(shownJob.createdAt)}>样片</b>}
          {isVideo && !isGenerating && shownVideoUrl && shownJob?.draftTaskId && <b className="seedance-draft-badge">{shownJob.resolution === '4k' ? '4K' : '1080p'} 成片</b>}
          <span className={(isReference || isVideoReference) ? 'reference-file-title' : undefined} title={nodeTitle}>
            {nodeTitle}
          </span>
        </div>
        {isReference || isVideoReference ? (
          <div
            className="reference-pixel-ratio"
            title={isVideoReference
              ? (data.videoDurationSeconds ? `参考视频 ${data.videoDurationSeconds.toFixed(1)} 秒` : '参考视频')
              : referencePixelSize ? `原始像素 ${referencePixelSize}` : '正在读取图片比例'}
            aria-label={isVideoReference ? '参考视频' : `上传图片比例 ${referenceImageRatio}`}
          >
            {isVideoReference ? 'VIDEO' : referenceImageRatio}
          </div>
        ) : (isImage || isVideo || isRepaint || isOutpaint) ? (
          <button
            className="node-delete-button nodrag nopan"
            type="button"
            title="删除节点"
            aria-label="删除节点"
            onClick={() => data.onDelete?.(nodeId)}
          >
            <Trash2 size={13} />
          </button>
        ) : (
          <div className={`node-status ${data.status}`}>
            {isGenerating && <Loader2 size={13} />}
            {isDone && <CheckCircle2 size={13} />}
            {isError && <AlertTriangle size={13} />}
            <span>{isGenerating ? '生成中' : isDone ? '完成' : isError ? '失败' : '就绪'}</span>
          </div>
        )}
      </div>

      {(isImage || isReference || isOutpaint) && (
        shownImageUrl && (!isGenerating || isOutpaint) ? (
          isReference && (data.model3DSceneId || data.sketch) ? (
            <button
              className="model3d-reference-preview nodrag nopan nowheel"
              type="button"
              title={data.sketch ? '继续编辑分层手绘' : '继续编辑这个 3D 场景'}
              aria-label={data.sketch ? '继续编辑分层手绘' : '继续编辑这个 3D 场景'}
              onClick={() => data.sketch ? data.onEditSketch?.(nodeId) : data.onEditModel3D?.(nodeId)}
            >
              <img
                className="node-image"
                src={data.imageUrl}
                alt={data.sourceName || data.title}
                draggable={false}
                onLoad={({ currentTarget: img }) => rememberDecodedSize(data.imageUrl, img.naturalWidth, img.naturalHeight)}
              />
              <span className="model3d-reference-badge">{data.sketch ? <><Pencil size={13} /> 继续编辑手绘</> : <><Box size={13} /> 继续编辑 3D</>}</span>
            </button>
          ) : (
            <img
              className={`node-image${showAlpha ? ' node-image-alpha' : ''}`}
              src={shownImageUrl}
              alt={isReference ? (data.sourceName || data.title) : data.title}
              draggable={false}
              style={isImage || isOutpaint ? { aspectRatio: nodeFrameAspectRatio } : undefined}
              onLoad={({ currentTarget: img }) => rememberDecodedSize(shownImageUrl, img.naturalWidth, img.naturalHeight)}
            />
          )
        ) : (
          <div
            className={`node-empty ${isGenerating ? 'generating' : ''}`}
            style={isImage || isOutpaint ? { aspectRatio: nodeFrameAspectRatio } : undefined}
            aria-live="polite"
          >
            {isGenerating ? (
              <div className="node-generation-field" role="status" aria-label={isUpscaleResult ? '正在高清修复' : isLayerSplitResult ? '正在拆分图层' : '正在生成图像'}>
                <span className="node-generation-frame" aria-hidden="true" />
                <span className="node-generation-copy">{isUpscaleResult ? '正在高清修复…' : isLayerSplitResult ? '正在拆分图层…'
                  : data.imagePending?.requestId ? '已受理，等待图像…' : '正在生成…'}</span>
              </div>
            ) : isReference ? (
              <button className="reference-choose nodrag nopan" type="button" onClick={() => replaceImageInputRef.current?.click()}>
                <UploadCloud size={28} />选择参考图
              </button>
            ) : (
              <>
                <ImageIcon size={28} />
                <span>等待图像</span>
              </>
            )}
          </div>
        )
      )}

      {isVideoReference && (
        data.videoUrl ? (
          <video
            className="node-video nodrag nopan nowheel"
            src={data.videoUrl}
            onError={event => tryVideoPreview(event.currentTarget)}
            controls
            playsInline
            preload="metadata"
            style={referencePixels && { aspectRatio: `auto ${referencePixels.width} / ${referencePixels.height}` }}
            onLoadedMetadata={({ currentTarget: video }) => {
              if (!video.videoWidth) return tryVideoPreview(video)
              rememberDecodedSize(data.videoUrl, video.videoWidth, video.videoHeight)
              if (data.videoUrl && data.videoDurationSeconds !== video.duration) {
                data.onResultVideoDuration?.(nodeId, data.videoUrl, video.duration)
              }
            }}
          />
        ) : (
          <div className="node-empty reference-video-empty" aria-live="polite">
            <button className="reference-choose nodrag nopan" type="button" disabled={isGenerating}
              onClick={() => replaceVideoInputRef.current?.click()}>
              <Video size={28} />{isGenerating ? '正在上传…' : '选择参考视频'}
            </button>
            <small>支持 MP4、MOV，最大 100 MB</small>
          </div>
        )
      )}

      {isVideo && (
        shownVideoUrl && !isGenerating ? (
          <video
            ref={resultVideoRef}
            className="node-video nodrag nopan nowheel"
            src={shownVideoUrl}
            onError={event => tryVideoPreview(event.currentTarget)}
            controls
            playsInline
            preload="metadata"
            style={{ aspectRatio: nodeFrameAspectRatio }}
            onLoadedMetadata={({ currentTarget: video }) => {
              if (!video.videoWidth) return tryVideoPreview(video)
              rememberDecodedSize(shownVideoUrl, video.videoWidth, video.videoHeight)
              if (video.duration !== viewedVersion?.videoDurationSeconds ||
                (shownVideoUrl === data.videoUrl && video.duration !== data.videoDurationSeconds)) {
                data.onResultVideoDuration?.(nodeId, shownVideoUrl, video.duration)
              }
            }}
          />
        ) : (
          <div
            className={`node-empty node-video-empty ${isGenerating ? 'generating' : ''}`}
            style={{ aspectRatio: nodeFrameAspectRatio }}
            aria-live="polite"
          >
            {isGenerating ? (
              <div className="node-generation-field" role="status" aria-label="正在生成视频">
                <span className="node-generation-frame" aria-hidden="true" />
                <span className="node-generation-copy">{data.seedanceProgress || (data.videoPending?.requestId ? '已受理，等待视频…' : '正在生成视频…')}</span>
              </div>
            ) : (
              <>
                <Video size={30} />
                <span>等待视频</span>
                <small>{isEditVideo ? '选中节点可重新编辑片段' : '在下方填写提示词，可连接参考素材'}</small>
              </>
            )}
          </div>
        )
      )}

      {data.error && <div className="node-error">{data.error}</div>}
      {isImage && !isGenerating && data.imagePending && !data.error && <div className="node-error">{pendingTaskMessage(data.imagePending)}</div>}
      {isImage && !isGenerating && data.imagePending && <div className="seedance-resume nodrag nopan">
        {data.imagePending.requestId && <button type="button" title="只查询原任务，不重复提交" onClick={() => data.onImageResume?.(nodeId)}>
          <RefreshCw size={13} />继续查询
        </button>}
        <button type="button" onClick={() => data.onImageDismiss?.(nodeId)}>{data.imagePending.requestId ? '停止跟踪' : '已核对，解除锁定'}</button>
      </div>}
      {isVideo && !isGenerating && data.videoPending && !data.error && <div className="node-error">{pendingTaskMessage(data.videoPending)}</div>}
      {isVideo && !isGenerating && (data.seedancePending || data.videoPending) && <div className="seedance-resume nodrag nopan">
        {(data.seedancePending || data.videoPending?.requestId) && <button type="button" onClick={() => data.onVideoResume?.(nodeId)}><RefreshCw size={13} />继续查询</button>}
        <button type="button" onClick={() => data.onVideoDismiss?.(nodeId)}>{data.videoPending && !data.videoPending.requestId ? '已核对，解除锁定' : '停止跟踪'}</button>
      </div>}
      {isVideo && !isGenerating && !data.seedancePending && !data.videoPending && shownVideoUrl && shownJob?.draft && shownJob.taskId &&
        <button className="seedance-final nodrag nopan" type="button" title={draftNotice(shownJob.createdAt)}
          onClick={() => data.onVideoFinal?.(nodeId, shownJob)}>
          <Clapperboard size={14} />生成高清成片
        </button>}
      {downloadError && downloadError.url === downloadSource && <div className="node-error" role="alert">{downloadError.message}</div>}

      {(
        <>
          <div className="node-actions">
            {versions && (
              <ResultVersionPicker versions={versions} modelLabel={versionModelLabel} disabled={isGenerating}
                onCompare={event => openResultPreview(event, true)}
                onView={index => data.onViewVersion?.(nodeId, index)}
                onCopy={index => data.onCopyVersion?.(nodeId, index)}
                onReuse={supportsPromptMentions ? index => data.onReuseVersion?.(nodeId, index) : undefined}
                onDelete={data.onDeleteVersion && (index => data.onDeleteVersion?.(nodeId, index))}
                onUse={() => data.onUseVersion?.(nodeId)} />
            )}
            {isUpscaleResult && <button className="node-layer-edit-button nodrag nopan" type="button" title="查看高清修复任务和前后对比" onClick={() => data.onOpenUpscale?.(nodeId)}><ScanSearch size={14} /><span>{data.imageUrl ? '修复对比' : '查看任务'}</span></button>}
            {isLayerSplitResult && (
              <button
                className="node-layer-edit-button nodrag nopan"
                type="button"
                title="查看图层并导出 PSD"
                onClick={() => data.onOpenLayerSplit?.(nodeId)}
              >
                <Layers size={14} />
                <span>图层 / PSD</span>
              </button>
            )}
            {resultUrl && !isGenerating && (
              <button
                className="nodrag nopan"
                type="button"
                aria-haspopup="dialog"
                aria-label={isVideo ? '放大查看视频' : '放大查看图片'}
                title={isVideo ? '放大查看视频' : '放大查看图片'}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={openResultPreview}
              >
                <Eye size={14} />
              </button>
            )}
            {mediaDataForCopy(data) && (
              <button
                className="nodrag nopan"
                type="button"
                title={data.resultCopied ? '已复制，可按 Ctrl+V 粘贴；副本保留提示词' : '复制结果（Ctrl+C），副本会保留提示词'}
                aria-label={isVideo || isVideoReference ? '复制视频结果' : '复制图像结果'}
                onClick={() => data.onCopyResult?.(nodeId)}
              >
                {data.resultCopied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            )}
            {isReference && (
              <>
                <input
                  ref={replaceImageInputRef}
                  className="node-replace-input nodrag nopan"
                  type="file"
                  accept="image/*"
                  aria-label="替换参考图"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) data.onReplaceImage?.(nodeId, file)
                  }}
                />
                <button
                  className="node-replace-button nodrag nopan"
                  type="button"
                  title={data.imageUrl ? '替换参考图' : '上传参考图'}
                  onClick={() => replaceImageInputRef.current?.click()}
                >
                  {data.imageUrl ? <RefreshCw size={13} /> : <UploadCloud size={13} />}
                  <span>{data.imageUrl ? '替换' : '上传'}</span>
                </button>
              </>
            )}
            {isVideoReference && (
              <>
                <input
                  ref={replaceVideoInputRef}
                  className="node-replace-input nodrag nopan"
                  type="file"
                  accept="video/mp4,video/quicktime,.mp4,.mov"
                  aria-label="替换参考视频"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) data.onReplaceVideo?.(nodeId, file)
                  }}
                />
                <button
                  className="node-replace-button nodrag nopan"
                  type="button"
                  title={data.videoUrl ? '替换参考视频' : '上传参考视频'}
                  onClick={() => replaceVideoInputRef.current?.click()}
                >
                  {data.videoUrl ? <RefreshCw size={13} /> : <UploadCloud size={13} />}
                  <span>{data.videoUrl ? '替换' : '上传'}</span>
                </button>
                {data.videoDurationSeconds ? (
                  <span className="reference-video-duration" title="参考视频时长">
                    {data.videoDurationSeconds.toFixed(1)}s
                  </span>
                ) : null}
              </>
            )}
            {(isVideo ? shownVideoUrl && !isGenerating : shownImageUrl) && (
              <button className="nodrag nopan" type="button" title={isVideo ? '下载视频' : '下载图像'} onClick={() => void saveDisplayedMedia(data.onDownload)}>
                <Download size={14} />
              </button>
            )}
            {(isImage || isOutpaint) && shownImageUrl && (
              <button type="button" title="保存并查看所在文件夹" onClick={() => void saveDisplayedMedia(data.onRevealImage)}>
                <FolderOpen size={14} />
              </button>
            )}
            {isOutpaint ? (
              <button
                className="node-run-button nodrag nopan"
                type="button"
                title={data.outpaintJob || data.outpaintGeneratedUrl ? '继续获取原扩图任务' : '打开扩图编辑器'}
                aria-label={data.outpaintJob || data.outpaintGeneratedUrl ? '继续获取扩图结果' : '编辑扩图'}
                onClick={() => data.onGenerate?.(nodeId)}
                disabled={isGenerating}
              >
                {data.outpaintJob || data.outpaintGeneratedUrl ? '续查' : <Expand size={15}/>}
              </button>
            ) : !isImage && !isVideo && !isRepaint ? (
              <button type="button" title="删除节点" onClick={() => data.onDelete?.(nodeId)}>
                <Trash2 size={14} />
              </button>
            ) : null}
          </div>
        </>
      )}
      <Handle
        id="output"
        type="source"
        position={Position.Right}
        className={`node-handle output-handle ${data.outputConnected ? 'connected' : ''} ${wires.outputs.has(nodeId) ? 'wire-active' : ''}`}
        onPointerEnter={event => {
          if (!reference && data.outputConnected && !event.buttons && event.pointerType !== 'touch') wires.trace({ source: nodeId })
        }}
        onPointerLeave={() => { if (!reference && data.outputConnected) wires.trace() }}
        aria-label={isVideo || isVideoReference ? 'Video 输出' : 'Image 输出'}
        title={
          isVideo || isVideoReference
            ? '拖到空白处创建视频生成框，或连接到 Video 输入'
            : '拖到空白处选择图像生成或视频生成'
        }
      >
        <span className="port-ring" />
      </Handle>
    </div>
    {panelOpen && (
      <section
        ref={generationPanelRef}
        className="generation-panel floating-prompt-control nodrag nopan nowheel"
        aria-label={isVideo ? '视频生成面板' : '图像生成面板'}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        {showVersionPrompt ? (
          <VersionPrompt key={versions.viewedIndex} version={viewedVersion} number={versions.viewedIndex + 1}
            model={versionModelLabel(viewedVersion)}
            onReturn={() => data.onViewVersion?.(nodeId, versions.outputIndex, false)}
            onReuse={() => data.onReuseVersion?.(nodeId, versions.viewedIndex)} />
        ) : <>
        {promptEditor}
        <div className={`generation-panel-settings ${isVideo ? 'video-generation-settings' : 'image-generation-toolbar'}`}>
          {isImage && (
            <div className="generation-setting">
              <span>生图 API</span>
              <GenerationSelect
                label="生图 API" menuLabel="选择生图服务商"
                value={data.imageProvider || 'default'}
                options={[{ value: 'default', label: '跟随顶部' }, { value: 'apimart', label: 'API Mart' }, { value: 'openai', label: 'OpenAI' }, { value: 'fal', label: 'fal' }, { value: 'mock', label: '本地模拟' }]}
                disabled={isGenerating}
                onChange={value => data.onChangeImageProvider?.(nodeId, value === 'default' ? undefined : value as ApiMode)}
                onOpen={() => ensurePanelVisibleRef.current?.(nodeId)}
              />
            </div>
          )}
          <div className="generation-setting generation-model-setting">
            <span>模型</span>
            <GenerationSelect
              label={isVideo ? '视频生成模型' : '图像生成模型'}
              menuLabel={isVideo ? '可选视频模型' : '可选图像模型'}
              value={selectedModelId}
              fallbackLabel={selectedModelLabel}
              options={modelOptions.map((model) => ({ value: model.id, label: model.label }))}
              disabled={isGenerating}
              onChange={selectNodeModel}
              onOpen={() => ensurePanelVisibleRef.current?.(nodeId)}
            />
          </div>
          <div className="generation-setting">
            <span>画面比例</span>
            <GenerationSelect
              label={isVideo ? '视频画面比例' : '图像画面比例'}
              menuLabel="可选画面比例"
              value={happyWanSize ?? (followsReference ? 'reference' : isMuseVideo && data.size === 'auto' ? 'auto' : selectedAspectRatio.size)}
              options={isHappyWan ? happyWanAspectRatios.map(({ size, ratio }) => ({ value: size, label: ratio === 'adaptive' ? '自适应' : ratio })) : [
                ...(isImage ? [{ value: 'reference', label: 'Reference Size' }] : []),
                ...(isMuseVideo ? [{ value: 'auto', label: '自动（跟随参考图）' }] : []),
                ...aspectRatioOptions.map((option) => ({ value: option.size, label: option.label })),
              ]}
              disabled={isGenerating}
              onChange={(value) => data.onChangeSize?.(nodeId, value)}
              onOpen={() => ensurePanelVisibleRef.current?.(nodeId)}
            />
          </div>
          <div className="generation-setting">
            <span>清晰度</span>
            <GenerationSelect
              label={isVideo ? '视频像素大小' : '图像输出清晰度'}
              menuLabel="可选清晰度"
              value={draftMode ? '480p' : isVideo ? selectedVideoResolution : selectedImageSize}
              options={(isVideo ? videoModelConfig.resolutions : imageResolutionOptions.length ? imageResolutionOptions : [selectedImageSize]).map((resolution) => ({ value: resolution, label: resolution }))}
              disabled={isGenerating || draftMode || (isVideo ? videoModelConfig.resolutions.length < 2 : imageResolutionOptions.length < 2)}
              onChange={(value) => isVideo ? data.onChangeVideoResolution?.(nodeId, value as VideoResolutionTier) : data.onChangeImageSize?.(nodeId, value as ImageResolutionTier)}
              onOpen={() => ensurePanelVisibleRef.current?.(nodeId)}
            />
          </div>
          {!isVideo && (
            <button
              className="generation-submit generation-submit-run"
              type="button"
              onClick={runGeneration}
              disabled={isGenerating || !!data.imagePending || (followsReference && !firstReferenceUrl)}
              aria-label={isGenerating ? '正在生成' : '运行生成'}
              title={isGenerating ? '正在生成' : data.imagePending ? '请先核对上一次任务，避免重复计费' : '运行生成'}
            >
              {isGenerating ? <Loader2 size={15} className="export-spinner" /> : 'Run'}
            </button>
          )}
        </div>
        {isImage && supportsTransparentPng(data.apiMode, selectedModelId) && (
          <label className="generation-transparency-setting">
            <input type="checkbox" role="switch" checked={data.transparentBackground === true} disabled={isGenerating}
              onChange={event => data.onChangeTransparentBackground?.(nodeId, event.target.checked)} />
            透明背景 PNG
          </label>
        )}
        {followsReference && (
          <div className="generation-panel-hint reference-size-hint" role="status">
            {!firstReferenceUrl ? '将参考图连接到 Image 1 后即可生成'
              : measurement?.size ? `Image 1 · ${measurement.size.replace('x', ' × ')} px`
              : measurement ? '无法读取 Image 1 的尺寸，请检查参考图' : '正在读取 Image 1 的尺寸…'}
          </div>
        )}
        {isVideo && (
          <div className="generation-panel-footer">
            <label className="generation-duration-setting">
              <span>时长 <strong>{selectedVideoDuration} 秒</strong></span>
              {videoModelConfig.minDuration === videoModelConfig.maxDuration
                ? <span className="generation-panel-hint">固定 · 有声</span>
                : <UnifiedRange min={videoModelConfig.minDuration} max={videoModelConfig.maxDuration} step={1} value={selectedVideoDuration} onValueChange={(duration) => data.onChangeVideoDuration?.(nodeId, duration)} disabled={isGenerating} aria-label={'视频生成时长 ' + selectedVideoDuration + ' 秒'} />}
            </label>
            {isSeedance && <label className="seedance-toggle" title="480p 样片与高清成片分开计费">
              <input type="checkbox" role="switch" checked={draftMode} disabled={isGenerating}
                onChange={event => data.onDraftMode?.(nodeId, event.target.checked)} />
              样片模式
            </label>}
            <button className="generation-submit generation-submit-run" type="button" onClick={runGeneration} disabled={isGenerating || !!data.seedancePending || !!data.videoPending} aria-label={isGenerating ? '正在生成' : '运行视频生成'} title={isGenerating ? '正在生成' : data.videoPending ? '请先核对上一次任务，避免重复计费' : '运行视频生成'}>
              {isGenerating ? <Loader2 size={15} className="export-spinner" /> : 'Run'}
            </button>
          </div>
        )}
        <GenerationCost key={[selectedModelId, data.apiMode, selectedImageSize, data.size, measurement?.size,
          selectedVideoResolution, selectedVideoDuration, draftMode, !!data.onPriceRequest].join('/')}
          provider={data.apiMode} name={selectedModelLabel}
          read={followsReference && !measurement?.size ? undefined : data.onPriceRequest}
          spec={isVideo ? { model: selectedModelId, resolution: draftMode ? '480p' : selectedVideoResolution, duration: selectedVideoDuration }
            : { model: selectedModelId, resolution: selectedImageSize, size: followsReference ? measurement?.size : data.size }} />
        {draftMode && <p className="generation-panel-hint">API Mart · 480p 样片与高清成片分别计费，建议在 3 天内转高清。</p>}
        {isMuseVideo && <p className="generation-panel-hint">最多 9 张参考图 · 原始大小合计 ≤ 11 MiB · 不支持参考视频</p>}
        {isHappyWan && <p className="generation-panel-hint">最多 50 张参考图、10 段参考视频，每段至少 2 秒，合计最多 45 秒。</p>}
        </>}
      </section>
    )}
    </div>
  )
}

const workflowNodeTypes = { workflow: WorkflowCard }
const workflowEdgeTypes = { disconnectible: DisconnectibleEdge } satisfies EdgeTypes

function draftSnapshot(project: ProjectFile): ProjectFile {
  const ids = new Set(project.nodes.map(node => node.id))
  return {
    ...project, nodes: project.nodes.map(cleanNode), edges: project.edges.map(cleanEdge),
    history: project.history.filter(item => ids.has(item.id)),
  }
}

// A separate same-tab snapshot protects in-flight Seedance jobs even if IndexedDB is unavailable.
const videoRecoveryKey = 'canvas:seedance:in-flight:v1'
function readVideoRecovery() {
  try {
    const raw = sessionStorage.getItem(videoRecoveryKey)
    if (raw) {
      const project = normalizeImportedProject(JSON.parse(raw))
      if (project.nodes.some(node => node.data.seedancePending)) return project
    }
  } catch { /* Browser storage may be disabled. */ }
}

export default function App() {
  const [videoRecovery] = useState(readVideoRecovery)
  const importInputRef = useRef<HTMLInputElement>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const referenceVideoInputRef = useRef<HTMLInputElement>(null)
  const openedProjectHandleRef = useRef<ProjectArchiveFileHandle | null>(null)
  const pendingNodePositionRef = useRef<XYPosition | null>(null)
  const pendingInputAnchors = useRef(new Map<string, { position: XYPosition; handleId: string }>())
  const connectingFromNodeIdRef = useRef<string | null>(null)
  const wireDragStartedAt = useRef<number | null>(null)
  const renderConnectionLine = useCallback((props: ConnectionLineComponentProps) => (
    <WorkflowConnectionLine {...props} startedAt={wireDragStartedAt.current ?? undefined} />
  ), [])
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>(videoRecovery?.nodes ?? [])
  const [fitViewOnInit, setFitViewOnInit] = useState(true)
  const [edges, setEdges] = useEdgesState<CanvasEdge>(videoRecovery?.edges ?? [])
  const [, setPrompt] = useState(starterPrompt)
  const [projectName, setProjectName] = useState(videoRecovery?.projectName ?? '未命名项目')
  const [dirty, setDirty] = useState(!!videoRecovery)
  const editNumber = useRef(0)
  const [undoLog] = useState(() => new CanvasUndo())
  const [steps, setSteps] = useState({ undo: false, redo: false })
  const [restoredViewport, setRestoredViewport] = useState<CanvasDraft['viewport']>()
  const deferredScenes = useRef(new Set<string>())
  const [isGenerating, setIsGenerating] = useState(false)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [settingsTab, setSettingsTab] = useState<ApiSettingsTab>('generation')
  const [martKeyDraft, setMartKeyDraft] = useState<string | null>(null)
  const [openAIKeyOnly, setOpenAIKeyOnly] = useState(false)
  const [showModelStudio, setShowModelStudio] = useState(false)
  const [sketchSession, setSketchSession] = useState<{ nodeId: string | null; document?: SketchDocument } | null>(null)
  const [elementEditSession, setElementEditSession] = useState<ImageToolSession & {
    provider: ApiMode
    modelId: string
  } | null>(null)
  const [multiAngleSession, setMultiAngleSession] = useState<ImageToolSession | null>(null)
  const [layerSplitSession, setLayerSplitSession] = useState<ImageToolSession | null>(null)
  const [layerJobProgress, setLayerJobProgress] = useState<Record<string, string>>({})
  const activeLayerRunsRef = useRef(new Map<string, AbortController>())
  const [videoEditSession, setVideoEditSession] = useState<{
    nodeId: string; sourceUrl: string; resultUrl?: string; initial?: SeedanceEditRequest; size: string; duration: number
  } | null>(null)
  const [videoFinal, setVideoFinal] = useState<{ id: string; job: SeedanceJob } | null>(null)
  const imageRuns = useRef(new Map<string, AbortController>())
  const videoRuns = useRef(new Map<string, AbortController>())
  const [outpaintSession, setOutpaintSession] = useState<OutpaintSession | null>(null)
  const [pendingOutpaints, setPendingOutpaints] = useState(0)
  const refreshOutpaints = useCallback(() => { void pendingOutpaintCount().then(setPendingOutpaints).catch(() => {}) }, [])
  useEffect(() => { refreshOutpaints() }, [refreshOutpaints])
  const activeOutpaints = useRef(new Map<string, AbortController>())
  const outpaintOpening = useRef(0)
  const startedOutpaintSession = useRef<OutpaintSession | null>(null)
  useEffect(() => { if (!outpaintSession) startedOutpaintSession.current = null }, [outpaintSession])
  const [upscaleSession, setUpscaleSession] = useState<ImageToolSession | null>(null)
  const [upscaleProgress, setUpscaleProgress] = useState<Record<string, string>>({})
  const activeUpscaleRunsRef = useRef(new Map<string, AbortController>())
  const [model3DEditSession, setModel3DEditSession] = useState<{
    nodeId: string | null
    sceneId: string | null
    scene: SavedModel3DScene | null
  }>({ nodeId: null, sceneId: null, scene: null })
  const [resultPreview, setResultPreview] = useState<ResultMedia | null>(null)
  const [reversePromptTarget, setReversePromptTarget] = useState<ReversePromptTarget | null>(null)
  const [lightDirectionNodeId, setLightDirectionNodeId] = useState<string | null>(null)
  const [showPromptLibrary, setShowPromptLibrary] = useState(false)
  const [showAssistant, setShowAssistant] = useState(false)
  const [assistantProjectId, setAssistantProjectId] = useState(() => videoRecovery?.assistantProjectId ?? assistantId())
  const [assistantProvider, setAssistantProvider] = useState<AssistantProvider>(() => {
    try { return localStorage.getItem('canvas:sol:provider') === 'apimart' ? 'apimart' : 'openai' }
    catch { return 'openai' }
  })
  function changeAssistantProvider(provider: AssistantProvider) {
    setAssistantProvider(provider)
    try { localStorage.setItem('canvas:sol:provider', provider) } catch { /* Session only. */ }
  }
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null)
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<WorkflowNode, Edge> | null>(null)
  const [contextMenu, setContextMenu] = useState<CanvasContextMenu | null>(null)
  const [mediaClipboard, setMediaClipboard] = useState<CanvasMediaClipboard | null>(null)
  const [groupDialog, setGroupDialog] = useState<GroupDialogState | null>(null)
  const [groupNameDraft, setGroupNameDraft] = useState('')
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => readStoredApiConfig())
  const falConfig = useFalConfig()
  const openAISession = useOpenAIConfigured()
  const openAIReady = openAISession.configured
  const openAINotice = openAISession.status === 'checking' ? '正在检查会话'
    : openAISession.status === 'unreachable' ? '会话待确认'
    : openAISession.status === 'ended' ? '会话已失效' : ''
  const generationApiReady = apiConfig.mode === 'openai' ? openAIReady
    : apiConfig.mode === 'fal' ? falConfigReady(falConfig) : Boolean(apiConfig.apiKey.trim())
  const [history, setHistory] = useState<GenerationRecord[]>(videoRecovery?.history ?? [])
  const localMediaCleanup = isLocalCanvas()
  const deleteUnusedAsset = useResultAssetCleanup(nodes, history, mediaClipboard)
  const generationProjectRef = useRef(0)
  const [versionChoices, setVersionChoices] = useState(() => new Map<string, VersionChoice>())
  const [versionDeletion, setVersionDeletion] = useState<{
    nodeId: string; index: number; version: ResultVersion; message: string
    pendingAssets?: string[]; busy?: boolean
  } | null>(null)
  const historyIndex = useMemo(() => indexResultVersions(history), [history])
  const versionsByNode = useMemo(() => {
    const results = new Map<string, NodeResultVersions>()
    for (const node of nodes) {
      const versions = nodeResultVersions(node, historyIndex, versionChoices.get(node.id))
      if (versions) results.set(node.id, versions)
    }
    return results
  }, [historyIndex, nodes, versionChoices])
  const previewVersions = resultPreview ? versionsByNode.get(resultPreview.nodeId) : undefined
  const [isExporting, setIsExporting] = useState(false)
  const [isProjectSaving, setIsProjectSaving] = useState(false)
  const [openedProjectFileName, setOpenedProjectFileName] = useState('')
  const toastRef = useRef<(message: string) => void>(null)
  const setToast = useCallback((message: string) => toastRef.current?.(message), [])

  function openApiSettings(tab?: ApiSettingsTab, provider?: ImageProvider) {
    if (openAISession.status === 'unreachable' || provider === 'openai' || apiConfig.mode === 'openai' || tab === 'assistant') {
      recheckOpenAISession()
    }
    setOpenAIKeyOnly(provider === 'openai' && apiConfig.mode !== 'openai')
    setMartKeyDraft(provider === 'apimart' && apiConfig.mode !== 'apimart' ? readStoredApiProfile('apimart')?.apiKey ?? '' : null)
    if (tab) setSettingsTab(tab)
    setShowSettings(true)
  }

  const imageGenerationModelOptions = useMemo<MultiAngleModelOption[]>(() => (
    providerImageModels(apiConfig.mode) ?? [{ id: apiConfig.model, label: '本地模拟' }]
  ), [apiConfig.mode, apiConfig.model])

  const markDirty = useCallback(() => { editNumber.current++; setDirty(true) }, [])
  const draftSource = useMemo<ProjectFile>(() => ({
    version: 3, assistantProjectId, projectName, nodes, edges, history,
  }), [assistantProjectId, projectName, nodes, edges, history])
  const drafts = useCanvasDraft(draftSource, dirty, videoRecovery, draftSnapshot, draft => {
    const recovered = videoRecovery ? mergePendingVideos(draft, videoRecovery) : draft
    loadProject(normalizeImportedProject(recovered), recovered)
  }, setToast, flowInstance?.getViewport)

  useLayoutEffect(() => {
    if (!drafts.ready || nodes.some(node => !node.measured?.width && pendingInputAnchors.current.has(node.id))) return
    if (undoLog.observe({ nodes, edges })) setSteps({ undo: true, redo: false })
  }, [drafts.ready, edges, nodes, undoLog])

  useEffect(() => {
    if (!flowInstance || !restoredViewport) return
    void flowInstance.setViewport(restoredViewport)
    setRestoredViewport(undefined)
  }, [flowInstance, restoredViewport])

  // Deleted 3D references must stay editable while undo, redo or another draft still owns them.
  useEffect(() => {
    if (!deferredScenes.current.size || drafts.state.phase !== 'saved') return
    const retained = new Set<string | undefined>()
    for (const graph of [{ nodes }, ...undoLog.past, ...undoLog.future]) {
      for (const node of graph.nodes) {
        retained.add(node.data.model3DSceneId)
        sketchSceneIds(node.data.sketch).forEach(sceneId => retained.add(sceneId))
      }
    }
    let stale = false
    for (const sceneId of deferredScenes.current) {
      if (retained.has(sceneId)) continue
      void isDraftSceneInUse(sceneId).then(used => {
        if (stale || used) return
        deferredScenes.current.delete(sceneId)
        return deleteModel3DScene(sceneId)
      }).catch(() => {})
    }
    return () => { stale = true }
  }, [drafts.state, nodes, undoLog])

  useEffect(() => {
    void removeRetiredModel3DData().catch(() => setToast('旧 3D 数据暂未清理，打开模型时会重新处理。'))
  }, [setToast])

  useEffect(() => {
    const migrated = migrateLegacyPromptNodes(nodes, edges)
    if (migrated.nodes !== nodes) {
      setNodes(migrated.nodes)
      markDirty()
    }
    setEdges(normalizeImageInputEdges(migrated.edges, migrated.nodes))
  }, [nodes, edges, setNodes, setEdges, markDirty])

  const handleNodesChange = useCallback(
    (changes: NodeChange<WorkflowNode>[]) => {
      const positions: NodeChange<WorkflowNode>[] = []
      for (const change of changes) {
        if (change.type === 'remove') pendingInputAnchors.current.delete(change.id)
        if (change.type !== 'dimensions') continue
        const anchor = pendingInputAnchors.current.get(change.id)
        if (!anchor) continue
        // Align the measured input socket with the release point, for every aspect ratio and zoom.
        const handle = flowInstance?.getInternalNode(change.id)?.internals.handleBounds?.target?.find(input => input.id === anchor.handleId)
        if (!handle) continue
        positions.push({ type: 'position', id: change.id, position: {
          x: anchor.position.x - handle.x - handle.width / 2,
          y: anchor.position.y - handle.y - handle.height / 2,
        } })
        pendingInputAnchors.current.delete(change.id)
      }
      onNodesChange(positions.length ? [...changes, ...positions] : changes)
      if (positions.length || changes.some(change => change.type !== 'select' && change.type !== 'dimensions')) markDirty()
    },
    [flowInstance, markDirty, onNodesChange],
  )

  const handleEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) => {
      setEdges((current) => normalizeImageInputEdges(applyEdgeChanges(changes, current), nodes))
      if (changes.some(change => change.type !== 'select')) markDirty()
    },
    [markDirty, nodes, setEdges],
  )

  const nodeIndex = useMemo(() => {
    const byId = new Map<string, WorkflowNode>()
    const childCounts = new Map<string, number>()
    for (const node of nodes) {
      byId.set(node.id, node)
      if (node.parentId) childCounts.set(node.parentId, 1 + (childCounts.get(node.parentId) ?? 0))
    }
    return { byId, childCounts }
  }, [nodes])
  const wireIndex = useMemo(() => {
    const incoming = new Map<string, CanvasEdge[]>()
    const outputs = new Set<string>()
    for (const edge of edges) {
      const entries = incoming.get(edge.target) ?? []
      entries.push(edge)
      incoming.set(edge.target, entries)
      outputs.add(edge.source)
    }
    return { incoming, outputs }
  }, [edges])

  const wireCancelled = useRef(false)
  const cancelWireDrag = useCallback(() => { wireCancelled.current = true }, [])
  const imageLimitIssue = useCallback((data: WorkflowNodeData, handle?: string | null) => {
    if (data.kind !== 'image') return null
    const config = nodeImageConfig(apiConfig, data)
    const model = providerImageModels(config.mode)?.find(option => option.id === config.model)
    return model && (imageInputHandleIndex(handle) ?? 0) > model.maxReferenceImages
      ? `${model.label} 最多支持 ${model.maxReferenceImages} 张参考图。` : null
  }, [apiConfig])
  const connectionIssue = useCallback((connection: WirePair) => {
    const source = nodeIndex.byId.get(connection.source)
    const target = nodeIndex.byId.get(connection.target)
    const incoming = wireIndex.incoming.get(connection.target) ?? []
    const handle = connection.targetHandle
    const media = isImageInputHandle(handle) ? 'image' : isVideoInputHandle(handle) ? 'video' : null
    const error = wireError(connection, source?.data, target?.data, incoming, media)
    if (error || !target) return error
    if (target.data.kind === 'video') {
      return videoInputLimitError(target.id, handle, incoming, findApiMartVideoModel(target.data.model || apiConfig.videoModel))
    }
    return imageLimitIssue(target.data, handle)
  }, [apiConfig.videoModel, imageLimitIssue, nodeIndex, wireIndex])

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (wireCancelled.current) return
      const error = connectionIssue(connection)
      if (error) { setToast(error); return }
      const sourceNode = nodeIndex.byId.get(connection.source)
      const targetNode = nodeIndex.byId.get(connection.target)
      const targetsImageInput = isImageInputHandle(connection.targetHandle)
      const edge = { ...connection, transferStartedAt: settleWireDrag(wireDragStartedAt.current) ?? performance.now() }
      setEdges(current => normalizeImageInputEdges(addEdge(edge, current.map(item => item.selected ? { ...item, selected: false } : item)), nodes))
      const fromReference = sourceNode?.data.kind === 'reference' || sourceNode?.data.kind === 'video-reference'
      if (fromReference) {
        setSelectedNodeId(sourceNode.id)
        setNodes(current => current.map(node => Boolean(node.selected) === (node.id === sourceNode.id)
          ? node : { ...node, selected: node.id === sourceNode.id }))
      }
      setToast(`已连接 ${sourceNode?.data.sourceName || sourceNode?.data.title || '素材'} → ${portName(connection.targetHandle)}。`)
      if (targetNode?.data.kind === 'outpaint' && targetsImageInput) {
        setNodes(current => current.map(node => node.id === targetNode.id ? { ...node, data: { ...node.data,
          sourceImageUrl: sourceNode?.data.imageUrl, outpaintInsets: undefined, outpaintCommittedInsets: undefined,
          sourceWidth: undefined, sourceHeight: undefined, error: undefined,
        } } : node))
      }
      markDirty()
    },
    [connectionIssue, nodeIndex, markDirty, nodes, setEdges, setNodes, setToast],
  )

  const updateNodeData = useCallback(
    (nodeId: string, patch: Partial<WorkflowNodeData>) => {
      const changes = 'imageUrl' in patch || 'videoUrl' in patch ? { outputVersion: undefined, ...patch } : patch
      setNodes((current) =>
        current.map((node) =>
          node.id === nodeId ? { ...node, data: { ...node.data, ...changes } } : node,
        ),
      )
      markDirty()
    },
    [markDirty, setNodes],
  )

  function viewVersion(nodeId: string, index: number, inspectPrompt?: boolean) {
    const versions = versionsByNode.get(nodeId)
    if (!versions?.items[index]) return
    const inspect = inspectPrompt ?? index !== versions.outputIndex
    setVersionChoices(current => new Map(current).set(nodeId, { index, count: versions.items.length, inspectPrompt: inspect }))
    // The version menu also works on an inactive card. Reveal its prompt without changing the output.
    if (inspect && selectedNodeId !== nodeId && !resultPreview) {
      setSelectedNodeId(nodeId)
      setNodes(current => current.map(node => Boolean(node.selected) === (node.id === nodeId)
        ? node : { ...node, selected: node.id === nodeId }))
    }
  }

  function useVersionAsOutput(nodeId: string) {
    const node = nodes.find(item => item.id === nodeId)
    const versions = versionsByNode.get(nodeId)
    if (!node || node.data.status === 'generating' || !versions || versions.viewedIndex === versions.outputIndex) return
    const version = versions.items[versions.viewedIndex]
    setHistory(current => includeCurrentResults(current, [node]))
    updateNodeData(nodeId, { ...versionMedia(version), outputVersion: versions.viewedIndex + 1,
      ...(node.data.kind === 'outpaint' && { outpaintCommittedInsets: undefined }) })
  }

  function askDeleteVersion(nodeId: string, index: number) {
    const versions = versionsByNode.get(nodeId)
    const version = versions?.items[index]
    if (!versions || !version || isExporting || isProjectSaving || nodes.find(node => node.id === nodeId)?.data.status === 'generating') return
    let message = localMediaCleanup
      ? '将删除这条生成记录，并清理仅此版本使用的本地素材文件。'
      : '将从当前项目删除这条生成记录，服务器会保留共享素材文件。'
    if (versions.items.length === 1) message += '生成框将回到待生成状态。'
    else if (versions.outputIndex === index) message += '最新的剩余版本将成为当前输出。'
    setVersionDeletion({ nodeId, index, version, message })
  }

  async function confirmDeleteVersion() {
    if (!versionDeletion || versionDeletion.busy) return
    const { nodeId, index, version } = versionDeletion
    const project = generationProjectRef.current
    let candidates = versionDeletion.pendingAssets
    let remainingNodes = nodes
    let remainingHistory = history
    let clipboard = mediaClipboard
    if (!candidates) {
      const node = nodes.find(item => item.id === nodeId)
      const versions = versionsByNode.get(nodeId)
      const selected = versions?.items[index]
      if (!node || node.data.status === 'generating' || !versions || selected?.url !== version.url || selected.createdAt !== version.createdAt) {
        setVersionDeletion(null)
        return
      }
      const remaining = versionsAfterDeletion(versions, index)
      const output = remaining.items[remaining.outputIndex]
      const patch: Partial<WorkflowNodeData> = { outputVersion: output ? remaining.outputIndex + 1 : undefined }
      const removedMedia: unknown[] = [version.url, version.seedance]
      if (index === versions.outputIndex && output) Object.assign(patch, versionMedia(output), { status: 'done', error: undefined })
      if (!remaining.items.length) {
        Object.assign(patch, { imageUrl: undefined, videoUrl: undefined, videoDurationSeconds: undefined, seedance: undefined, seedanceEditNode: undefined, error: undefined, status: 'idle' })
      }
      const layerDrafts = node.data.fineLayerDraft
      if (layerDrafts?.version === 2) {
        removedMedia.push(layerDrafts.byVersion[index + 1])
        patch.fineLayerDraft = withoutFineDraftVersion(layerDrafts, index + 1)
      }
      if (index === versions.outputIndex && output?.url !== version.url) {
        if (node.data.kind === 'outpaint') patch.outpaintCommittedInsets = undefined
        removedMedia.push(node.data.layerDocument)
        patch.layerDocument = undefined
        if (layerDrafts?.version === 1) {
          removedMedia.push(layerDrafts)
          patch.fineLayerDraft = undefined
        }
        if (node.data.layerDocument || node.data.layerSplitJob || node.data.upscaleJob) {
          removedMedia.push(node.data.sourceImageUrl)
          Object.assign(patch, { layerSplitJob: undefined, upscaleJob: undefined, sourceImageUrl: undefined })
        }
      }
      const applyPatch = (items: WorkflowNode[]) => items.map(item => item.id === nodeId ? { ...item, data: { ...item.data, ...patch } } : item)
      remainingNodes = applyPatch(nodes)
      remainingHistory = withoutVersionRecord(history, nodeId, version.type, index)
      setNodes(applyPatch)
      setHistory(records => withoutVersionRecord(records, nodeId, version.type, index))
      setVersionChoices(current => {
        const choices = new Map(current)
        if (remaining.items.length) choices.set(nodeId, {
          index: remaining.viewedIndex, count: remaining.items.length, inspectPrompt: remaining.inspectPrompt,
        })
        else choices.delete(nodeId)
        return choices
      })
      if (clipboard && !remaining.items.some(item => item.url === version.url)) {
        const items = clipboard.items.filter(item => item.sourceId !== nodeId || (item.data.imageUrl ?? item.data.videoUrl) !== version.url)
        if (items.length !== clipboard.items.length) {
          clipboard = items.length ? { ...clipboard, items } : null
          setMediaClipboard(clipboard)
        }
      }
      if (resultPreview?.nodeId === nodeId && resultPreview.url === version.url) setResultPreview(null)
      markDirty()
      candidates = [...collectResultAssets(removedMedia, location.origin)]
        .filter(asset => localMediaCleanup || asset.startsWith('blob:'))
    }
    if (candidates.length) {
      const retained = collectResultAssets([remainingNodes.map(node => node.data), remainingHistory, clipboard, undoLog.detachedMedia(remainingNodes),
        sketchSession, elementEditSession, multiAngleSession, layerSplitSession, upscaleSession, videoEditSession, videoFinal], location.origin)
      const shared = new Set([...retained].map(asset => asset.toLowerCase()))
      const unused = candidates.filter(asset => !shared.has(asset.toLowerCase()))
      setVersionDeletion({ ...versionDeletion, pendingAssets: unused, busy: true, message: '正在清理本地素材文件…' })
      const results = await Promise.allSettled(unused.map(async asset => {
        if (!asset.startsWith('blob:') && await isDraftAssetInUse(asset, drafts.activeId)) return
        await deleteUnusedAsset(asset)
      }))
      if (project !== generationProjectRef.current) return
      const failed = unused.filter((_, i) => results[i].status === 'rejected')
      if (failed.length) {
        setVersionDeletion({ ...versionDeletion, pendingAssets: failed, busy: false, message: `版本记录已删除，还有 ${failed.length} 个本地缓存文件清理失败。` })
        return
      }
    }
    setVersionDeletion(null)
  }

  const rememberResultVideoDuration = useCallback((nodeId: string, videoUrl: string, seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return
    setHistory(records => records.map(record =>
      record.id === nodeId && record.status === '成功' && record.videoUrl === videoUrl && record.videoDurationSeconds !== seconds
        ? { ...record, videoDurationSeconds: seconds } : record,
    ))
    setNodes(current => current.map(node =>
      node.id === nodeId && node.data.videoUrl === videoUrl && node.data.videoDurationSeconds !== seconds
        ? { ...node, data: { ...node.data, videoDurationSeconds: seconds } } : node,
    ))
  }, [setNodes])

  function viewAdjacentResult(index: number) {
    const version = previewVersions?.items[index]
    if (!resultPreview || !version) return
    const { width, height } = parseImageSize(version.size)
    viewVersion(resultPreview.nodeId, index)
    setResultPreview({ nodeId: resultPreview.nodeId, type: version.type, url: version.url, initialRatio: width / height })
  }

  const viewedMediaData = useCallback((node: WorkflowNode) => {
    const versions = versionsByNode.get(node.id)
    if (!versions) return node.data
    return { ...node.data, ...versionCopyFields(versions.items[versions.viewedIndex]) }
  }, [versionsByNode])

  const deleteNodesByIds = useCallback(
    (nodeIds: string[]) => {
      const idsToDelete = collectNodeFamilyIds(nodeIds, nodes)
      if (!idsToDelete.size) return
      if (nodes.some(node => idsToDelete.has(node.id) && (node.data.status === 'generating' || node.data.imagePending || node.data.videoPending || node.data.seedancePending))
        && !window.confirm('所选节点还有未完成的任务。删除节点会停止本地跟踪，服务商仍可能继续生成并计费。确认删除？')) return
      for (const nodeId of idsToDelete) {
        imageRuns.current.get(nodeId)?.abort()
        imageRuns.current.delete(nodeId)
        videoRuns.current.get(nodeId)?.abort()
        videoRuns.current.delete(nodeId)
      }
      setOutpaintSession(current => current && (idsToDelete.has(current.ownerId) || idsToDelete.has(current.resultId || '')) ? null : current)
      for (const node of nodes) {
        if (!idsToDelete.has(node.id) || node.data.kind !== 'outpaint') continue
        activeOutpaints.current.get(node.id)?.abort()
        if (node.data.outpaintJob) void forgetOutpaint(node.data.outpaintJob).then(refreshOutpaints).catch(() => {})
      }
      setReversePromptTarget(current => current && idsToDelete.has(current.nodeId) ? null : current)

      const remainingSceneIds = new Set(
        nodes
          .filter((node) => !idsToDelete.has(node.id))
          .flatMap((node) => [node.data.model3DSceneId, ...sketchSceneIds(node.data.sketch)])
          .filter((sceneId): sceneId is string => Boolean(sceneId)),
      )
      const sceneIdsToDelete = new Set(
        nodes
          .filter((node) => idsToDelete.has(node.id))
          .flatMap((node) => [node.data.model3DSceneId, ...sketchSceneIds(node.data.sketch)])
          .filter((sceneId): sceneId is string => Boolean(sceneId))
          .filter((sceneId) => !remainingSceneIds.has(sceneId)),
      )

      setNodes((current) => current.filter((node) => !idsToDelete.has(node.id)))
      setVersionChoices(current => {
        const remaining = new Map(current)
        idsToDelete.forEach(id => remaining.delete(id))
        return remaining
      })
      setEdges(current => normalizeImageInputEdges(
        current.filter(edge => !idsToDelete.has(edge.source) && !idsToDelete.has(edge.target)), nodes,
      ))
      setSelectedNodeId((current) => (current && idsToDelete.has(current) ? null : current))
      setLightDirectionNodeId((current) => (current && idsToDelete.has(current) ? null : current))
      setElementEditSession((current) => (current && idsToDelete.has(current.nodeId) ? null : current))
      setMultiAngleSession((current) => (current && idsToDelete.has(current.nodeId) ? null : current))
      setLayerSplitSession((current) => (current && idsToDelete.has(current.nodeId) ? null : current))
      sceneIdsToDelete.forEach((sceneId) => deferredScenes.current.add(sceneId))
      markDirty()
      setToast(idsToDelete.size > 1 ? `已删除 ${idsToDelete.size} 个画布节点。` : '已删除选中的画布节点。')
    },
    [markDirty, nodes, refreshOutpaints, setEdges, setNodes, setToast],
  )

  const deleteNode = useCallback(
    (nodeId: string) => {
      deleteNodesByIds([nodeId])
    },
    [deleteNodesByIds],
  )

  const openCreateGroupDialog = useCallback(() => {
    const selectedNodes = nodes.filter((node) => node.selected)
    const groupableNodes = selectedNodes.filter((node) => !node.parentId && node.data.kind !== 'group')
    if (groupableNodes.length < 2 || groupableNodes.length !== selectedNodes.length) {
      setToast('请选择至少两个尚未分组的节点。')
      return
    }

    setGroupNameDraft(`分组 ${nodes.filter((node) => node.data.kind === 'group').length + 1}`)
    setGroupDialog({ mode: 'create', nodeIds: groupableNodes.map((node) => node.id) })
  }, [nodes, setToast])

  const openRenameGroupDialog = useCallback(
    (groupId: string) => {
      const groupNode = nodes.find((node) => node.id === groupId && node.data.kind === 'group')
      if (!groupNode) return
      setGroupNameDraft(groupNode.data.title)
      setGroupDialog({ mode: 'rename', groupId })
    },
    [nodes],
  )

  const closeGroupDialog = useCallback(() => {
    setGroupDialog(null)
    setGroupNameDraft('')
  }, [])

  const submitGroupDialog = useCallback(() => {
    if (!groupDialog) return
    const groupName = groupNameDraft.trim()
    if (!groupName) {
      setToast('请输入分组名称。')
      return
    }

    if (groupDialog.mode === 'rename') {
      setNodes((current) =>
        current.map((node) =>
          node.id === groupDialog.groupId ? { ...node, data: { ...node.data, title: groupName } } : node,
        ),
      )
      markDirty()
      setToast(`分组已重命名为“${groupName}”。`)
      closeGroupDialog()
      return
    }

    const candidateIds = new Set(groupDialog.nodeIds)
    const members = nodes.filter(
      (node) => candidateIds.has(node.id) && !node.parentId && node.data.kind !== 'group',
    )
    if (members.length < 2) {
      setToast('可分组的节点不足两个，请重新框选。')
      closeGroupDialog()
      return
    }

    const bounds = members.reduce(
      (result, node) => {
        const size = getWorkflowNodeSize(node)
        return {
          minX: Math.min(result.minX, node.position.x),
          minY: Math.min(result.minY, node.position.y),
          maxX: Math.max(result.maxX, node.position.x + size.width),
          maxY: Math.max(result.maxY, node.position.y + size.height),
        }
      },
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    )
    const paddingX = 36
    const paddingTop = 58
    const paddingBottom = 34
    const groupId = id('group')
    const groupPosition = { x: bounds.minX - paddingX, y: bounds.minY - paddingTop }
    const groupNode: WorkflowNode = {
      id: groupId,
      type: 'workflow',
      position: groupPosition,
      selected: true,
      zIndex: 0,
      style: {
        width: Math.max(320, bounds.maxX - bounds.minX + paddingX * 2),
        height: Math.max(220, bounds.maxY - bounds.minY + paddingTop + paddingBottom),
      },
      data: {
        kind: 'group',
        title: groupName,
        status: 'idle',
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }

    setNodes((current) => [
      groupNode,
      ...current.map((node) => {
        if (!candidateIds.has(node.id)) return { ...node, selected: false }
        return {
          ...node,
          parentId: groupId,
          extent: 'parent' as const,
          position: {
            x: node.position.x - groupPosition.x,
            y: node.position.y - groupPosition.y,
          },
          selected: false,
          selectable: false,
          draggable: false,
          zIndex: 1,
        }
      }),
    ])
    setSelectedNodeId(groupId)
    markDirty()
    setToast(`已创建分组“${groupName}”，包含 ${members.length} 个节点。`)
    closeGroupDialog()
  }, [closeGroupDialog, groupDialog, groupNameDraft, markDirty, nodes, setNodes, setToast])

  const pickWire = useCallback((id: string) => {
    setSelectedNodeId(null)
    setNodes(current => current.map(node => node.selected ? { ...node, selected: false } : node))
    setEdges(current => current.map(edge => Boolean(edge.selected) === (edge.id === id)
      ? edge : { ...edge, selected: edge.id === id }))
  }, [setEdges, setNodes])

  const disconnectEdges = useCallback((ids: string[]) => {
    const cuts = new Set(ids)
    const removed = edges.filter(edge => cuts.has(edge.id))
    if (!removed.length) return
    const remaining = normalizeImageInputEdges(edges.filter(edge => !cuts.has(edge.id)), nodes)
    setEdges(remaining)
    markDirty()
    setToast(disconnectNotice(removed, edges, remaining, nodeIndex.byId))
  }, [edges, markDirty, nodeIndex, nodes, setEdges, setToast])
  const disconnectEdge = useCallback((id: string) => disconnectEdges([id]), [disconnectEdges])

  const handleDeleteKey = useCallback(
    (event: KeyboardEvent) => {
      if (document.querySelector('.draft-dialog[open]')) return
      if (event.key !== 'Delete' || showSettings || showModelStudio || sketchSession || elementEditSession || multiAngleSession || layerSplitSession || upscaleSession || videoEditSession || videoFinal || outpaintSession || reversePromptTarget || groupDialog || resultPreview || versionDeletion || lightDirectionNodeId || isKeyboardControlTarget(event.target)) return

      const selectedNodeIds = nodes.filter((node) => node.selected).map((node) => node.id)
      if (selectedNodeId && !selectedNodeIds.includes(selectedNodeId)) selectedNodeIds.push(selectedNodeId)
      if (!selectedNodeIds.length) {
        const selectedWires = edges.filter(edge => edge.selected).map(edge => edge.id)
        if (!selectedWires.length) return
        event.preventDefault()
        disconnectEdges(selectedWires)
        return
      }

      event.preventDefault()
      deleteNodesByIds(selectedNodeIds)
    },
    [deleteNodesByIds, disconnectEdges, edges, elementEditSession, groupDialog, resultPreview, reversePromptTarget, versionDeletion, lightDirectionNodeId, multiAngleSession, layerSplitSession, upscaleSession, videoEditSession, videoFinal, outpaintSession, nodes, selectedNodeId, showModelStudio, sketchSession, showSettings],
  )

  useEffect(() => {
    window.addEventListener('keydown', handleDeleteKey, true)
    return () => window.removeEventListener('keydown', handleDeleteKey, true)
  }, [handleDeleteKey])

  const historyBlocked = !!(showSettings || showModelStudio || sketchSession || elementEditSession || multiAngleSession ||
    layerSplitSession || upscaleSession || videoEditSession || videoFinal || outpaintSession || reversePromptTarget ||
    groupDialog || resultPreview || versionDeletion || lightDirectionNodeId || contextMenu || showPromptLibrary)
  const changeLayout = useCallback((direction: 'undo' | 'redo') => {
    const result = undoLog.step(direction, { nodes, edges })
    if (!result) return
    if (result === 'busy') { setToast('此操作会移除未完成的任务，请等待完成或先核对任务状态。'); return }
    pendingInputAnchors.current.clear()
    setNodes(result.nodes)
    setEdges(result.edges)
    setSelectedNodeId(null)
    setSteps({ undo: !!undoLog.past.length, redo: !!undoLog.future.length })
    markDirty()
    setToast(direction === 'undo' ? '已撤销画布操作。' : '已重做画布操作。')
  }, [edges, markDirty, nodes, setEdges, setNodes, setToast, undoLog])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const action = undoShortcut(event)
      if (!action || historyBlocked || document.querySelector('dialog[open]')) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [role="textbox"], [contenteditable="true"], #canvas-assistant')) return
      event.preventDefault()
      changeLayout(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [changeLayout, historyBlocked])

  useEffect(() => {
    if (!lightDirectionNodeId) return

    const handleLightDirectionEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightDirectionNodeId(null)
    }

    window.addEventListener('keydown', handleLightDirectionEscape, true)
    return () => window.removeEventListener('keydown', handleLightDirectionEscape, true)
  }, [lightDirectionNodeId])

  const downloadNodeMedia = useCallback(
    async (nodeId: string, preview?: HTMLImageElement | null) => {
      const node = nodes.find((item) => item.id === nodeId)
      if (!node) return
      const data = viewedMediaData(node)
      const versions = versionsByNode.get(nodeId)
      const fileName = imageBaseName(projectName, nodeId, versions)
      if (data.kind === 'video' && data.videoUrl) {
        await downloadMediaFile(data.videoUrl, `${fileName}.mp4`)
        setToast('视频已下载到浏览器下载目录。')
      } else if (data.imageUrl) {
        await downloadCanvasImage(data.imageUrl, fileName, preview)
      }
    },
    [nodes, projectName, versionsByNode, viewedMediaData, setToast],
  )

  const revealNodeImage = useCallback(
    async (nodeId: string, preview?: HTMLImageElement | null) => {
      const node = nodes.find((item) => item.id === nodeId)
      const imageUrl = node && viewedMediaData(node).imageUrl
      if (!imageUrl) {
        setToast('这个节点还没有可查看的图像。')
        return
      }

      const fileBaseName = imageBaseName(projectName, nodeId, versionsByNode.get(nodeId))

      if (isLocalCanvas()) {
        try {
          const result = await saveImageAndOpenFolder(imageUrl, fileBaseName)
          setToast(`已保存并打开所在文件夹：${result?.folderPath || 'generated-images'}`)
          return
        } catch { /* Fall back to downloading from the current node. */ }
      }
      await downloadCanvasImage(imageUrl, fileBaseName, preview)
    },
    [nodes, projectName, versionsByNode, viewedMediaData, setToast],
  )

  const useNodePrompt = useCallback((value: string) => {
    setPrompt(value)
    setToast('已复制节点提示词到生成面板。')
  }, [setToast])

  const changeNodeSize = useCallback(
    (nodeId: string, size: string) => {
      if (size === 'reference') {
        updateNodeData(nodeId, { followReferenceSize: true })
        return
      }
      updateNodeData(nodeId, { size, followReferenceSize: undefined })
    },
    [updateNodeData],
  )

  const changeNodeImageProvider = (nodeId: string, imageProvider?: ApiMode) => {
    const node = nodes.find(item => item.id === nodeId)
    if (!node || node.data.kind !== 'image') return
    const config = nodeImageConfig(apiConfig, { ...node.data, imageProvider })
    updateNodeData(nodeId, { imageProvider, model: config.model, imageSize: config.imageSize, error: undefined })
  }

  const changeNodeImageModel = useCallback(
    (nodeId: string, modelId: string) => {
      const model = findCanvasImageModel(modelId)
      updateNodeData(nodeId, {
        model: model.id,
        imageSize: model.defaultResolution,
        error: undefined,
      })
    },
    [updateNodeData],
  )

  const changeNodeImageSize = useCallback(
    (nodeId: string, imageSize: ImageResolutionTier) => {
      const node = nodes.find((item) => item.id === nodeId)
      const model = findCanvasImageModel(nodeImageConfig(apiConfig, node?.data).model)
      const nextImageSize = model.resolutions.includes(imageSize) ? imageSize : model.defaultResolution
      updateNodeData(nodeId, { imageSize: nextImageSize, error: undefined })
    },
    [apiConfig, nodes, updateNodeData],
  )

  const changeNodeVideoModel = useCallback(
    (nodeId: string, modelId: string) => {
      const model = findApiMartVideoModel(modelId)
      const node = nodes.find((item) => item.id === nodeId)
      const requirements = node?.data.referenceRequirements
      const limitedEdges = limitVideoInputEdges(edges, nodes, nodeId, model)
      const removedCount = edges.length - limitedEdges.length
      setEdges((current) => limitVideoInputEdges(current, nodes, nodeId, model))
      updateNodeData(nodeId, {
        model: model.id,
        seedanceDraft: false,
        videoResolution: model.defaultResolution,
        videoDuration: model.defaultDuration,
        size: videoCanvasSize(model.id, node?.data.size || apiConfig.size),
        ...(requirements && (requirements.images > model.maxReferenceImages || requirements.videos > model.maxReferenceVideos)
          ? { referenceRequirements: undefined } : {}),
        error: undefined,
      })
      if (removedCount) setToast(`${model.label} 已断开 ${removedCount} 条超限或不支持的连线，原素材节点保留。`)
    },
    [apiConfig.size, edges, nodes, setEdges, updateNodeData, setToast],
  )

  const changeNodeVideoResolution = useCallback(
    (nodeId: string, videoResolution: VideoResolutionTier) => {
      updateNodeData(nodeId, { videoResolution, error: undefined })
    },
    [updateNodeData],
  )

  const changeNodeVideoDuration = useCallback(
    (nodeId: string, videoDuration: number) => {
      const node = nodes.find((item) => item.id === nodeId)
      const videoModel = findApiMartVideoModel(node?.data.model || apiConfig.videoModel)
      const duration = Math.min(videoModel.maxDuration, Math.max(videoModel.minDuration, Math.round(videoDuration)))
      updateNodeData(nodeId, { videoDuration: duration, error: undefined })
    },
    [apiConfig.videoModel, nodes, updateNodeData],
  )

  const changeNodeLightDirection = useCallback(
    (nodeId: string, lightDirection: LightDirection) => {
      updateNodeData(nodeId, {
        lightDirection: normalizeLightDirection(lightDirection),
        error: undefined,
      })
    },
    [updateNodeData],
  )

  const changeNodePrompt = useCallback(
    (nodeId: string, value: string, mentions?: PromptMentionBinding[]) => {
      updateNodeData(nodeId, {
        prompt: value,
        generationPrompt: value,
        ...(mentions !== undefined ? { promptMentions: mentions } : {}),
      })
    },
    [updateNodeData],
  )

  const locatePromptMention = useCallback(
    (referenceNodeId: string) => {
      const referenceNode = nodes.find((node) => node.id === referenceNodeId)
      if (!referenceNode) {
        setToast('这个引用素材已经不在画布中。')
        return
      }
      setNodes((current) => current.map((node) => ({ ...node, selected: node.id === referenceNodeId })))
      setSelectedNodeId(referenceNodeId)
      window.setTimeout(() => {
        void flowInstance?.fitView({ nodes: [{ id: referenceNodeId }], padding: 0.42, maxZoom: 1, duration: 220 })
      }, 0)
    },
    [flowInstance, nodes, setNodes, setToast],
  )

  const openLightDirectionEditor = useCallback(
    (nodeId: string) => {
      const node = nodes.find((item) => item.id === nodeId)
      if (!node || (node.data.kind !== 'reference' && node.data.kind !== 'image')) return
      setLightDirectionNodeId(nodeId)
    },
    [nodes],
  )

  const imageToolOpening = useRef(0)
  async function openImageTool(nodeId: string, tool: ImageTool) {
    const node = nodes.find(item => item.id === nodeId)
    if (!node) return
    const source = imageToolSource(node, versionsByNode.get(nodeId), tool)
    if (!source.sourceUrl) {
      setToast('请先上传或生成图片。')
      return
    }
    const sequence = ++imageToolOpening.current
    const project = generationProjectRef.current
    const current = () => sequence === imageToolOpening.current && project === generationProjectRef.current
    try {
      const sourceImageUrl = await imageAsDataUrl(source.sourceUrl)
      if (!current()) return
      const session = { ...source, nodeId, sourceImageUrl }
      if (tool === 'element') {
        const { mode, model } = nodeImageConfig(apiConfig, node.data)
        setElementEditSession({ ...session, provider: mode, modelId: model })
      } else if (tool === 'angle') setMultiAngleSession(session)
      else if (tool === 'layers') setLayerSplitSession(session)
      else setUpscaleSession(session)
    } catch (error) {
      if (current()) setToast(error instanceof Error ? error.message : '编辑原图读取失败。')
    }
  }

  useEffect(() => {
    const ids = new Set(nodes.map(node => node.id))
    for (const [nodeId, controller] of activeUpscaleRunsRef.current) {
      if (!ids.has(nodeId)) { controller.abort(); activeUpscaleRunsRef.current.delete(nodeId) }
    }
  }, [nodes])
  useEffect(() => {
    const active = activeUpscaleRunsRef.current
    return () => { for (const controller of active.values()) controller.abort(); active.clear() }
  }, [])

  async function finishUpscale(nodeId: string, job: UpscaleJob) {
    if (activeUpscaleRunsRef.current.has(nodeId)) return
    const controller = new AbortController()
    activeUpscaleRunsRef.current.set(nodeId, controller)
    setUpscaleProgress(current => ({ ...current, [nodeId]: '正在获取高清修复任务…' }))
    setNodes(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, status: 'generating', error: undefined } } : node))
    try {
      const result = await collectUpscale(job, text => setUpscaleProgress(current => ({ ...current, [nodeId]: text })), controller.signal)
      if (controller.signal.aborted) return
      setNodes(current => current.map(node => node.id === nodeId && node.data.upscaleJob?.requestId === job.requestId ? {
        ...node, data: { ...node.data, imageUrl: result.imageUrl, size: `${result.width}x${result.height}`, status: 'done', error: undefined },
      } : node))
      const mode = upscaleModes.find(item => item.id === job.mode)!
      setHistory(current => [{ id: nodeId, prompt: `${mode.label} · ${job.factor}×`, model: `Topaz ${mode.model}`, size: `${result.width}x${result.height}`, imageUrl: result.imageUrl, status: '成功', createdAt: new Date().toLocaleString('zh-CN') }, ...current.filter(item => item.id !== nodeId)])
      markDirty()
      setToast(`高清修复完成：${result.width} × ${result.height}，可打开“修复对比”查看细节。`)
    } catch (error) {
      if (controller.signal.aborted) return
      setNodes(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, status: 'error', error: error instanceof Error ? error.message : '高清修复失败，可继续获取结果。' } } : node))
      markDirty()
    } finally {
      if (activeUpscaleRunsRef.current.get(nodeId) === controller) {
        activeUpscaleRunsRef.current.delete(nodeId)
        setUpscaleProgress(current => { const next = { ...current }; delete next[nodeId]; return next })
      }
    }
  }

  async function submitUpscale(input: UpscaleInput) {
    const source = nodes.find(node => node.id === upscaleSession?.nodeId)
    if (!source || source.data.upscaleJob) throw new Error('请从原图打开高清修复。')
    const output = upscaleDimensions(input.width, input.height, input.factor)
    const sourceImageUrl = await cacheCanvasImage(input.imageUrl)
    const result = await upscaleRequest<{ requestId: string; width: number; height: number }>('submit', input)
    const { imageUrl: _imageUrl, ...settings } = input
    void _imageUrl
    const job: UpscaleJob = { ...settings, requestId: result.requestId, width: result.width, height: result.height }
    const nodeId = id('upscale-result')
    const mode = upscaleModes.find(item => item.id === input.mode)!
    const resultNode: WorkflowNode = {
      id: nodeId, type: 'workflow', selected: true,
      position: findImageResultPosition(source, nodes, output, 500),
      data: { kind: 'image', title: '高清修复', model: `Topaz ${mode.model}`, status: 'generating', sourceImageUrl,
        upscaleJob: job, sourceWidth: input.width, sourceHeight: input.height, size: `${output.width}x${output.height}`,
        prompt: upscaleSession?.sourcePrompt ?? source.data.prompt, generationPrompt: upscaleSession?.sourcePrompt ?? source.data.generationPrompt,
        sourceName: source.data.sourceName || source.data.title, createdAt: new Date().toLocaleString('zh-CN') },
    }
    setNodes(current => [...current.map(node => ({ ...node, selected: false })), resultNode])
    setEdges(current => [...current, {
      id: id('edge'), source: source.id, sourceHandle: 'output', target: nodeId, targetHandle: `${imageInputHandlePrefix}1`,
    }])
    setSelectedNodeId(nodeId)
    setUpscaleSession({ nodeId, sourceImageUrl: input.imageUrl })
    markDirty()
    void finishUpscale(nodeId, job)
    window.setTimeout(() => { void flowInstance?.fitView({ nodes: [{ id: source.id }, { id: nodeId }], padding: 0.2, maxZoom: 0.92, duration: 180 }) }, 0)
  }

  useEffect(() => {
    const ids = new Set(nodes.map(node => node.id))
    for (const [nodeId, controller] of imageRuns.current) {
      if (!ids.has(nodeId)) { controller.abort(); imageRuns.current.delete(nodeId) }
    }
    for (const [nodeId, controller] of videoRuns.current) {
      if (!ids.has(nodeId)) { controller.abort(); videoRuns.current.delete(nodeId) }
    }
    for (const [nodeId, controller] of activeOutpaints.current) {
      if (!ids.has(nodeId)) { controller.abort(); activeOutpaints.current.delete(nodeId) }
    }
    for (const [nodeId, controller] of activeLayerRunsRef.current) {
      if (!ids.has(nodeId)) { controller.abort(); activeLayerRunsRef.current.delete(nodeId) }
    }
  }, [nodes])
  useEffect(() => {
    const videos = videoRuns.current
    const images = imageRuns.current
    const outpaints = activeOutpaints.current
    const active = activeLayerRunsRef.current
    return () => {
      for (const runs of [active, outpaints, images, videos]) {
        for (const controller of runs.values()) controller.abort()
        runs.clear()
      }
    }
  }, [])

  function apiMartLayerAccess() {
    const { endpoint, apiKey } = nodeImageConfig(apiConfig, { kind: 'image', imageProvider: 'apimart' })
    return { endpoint, apiKey }
  }

  async function finishLayerSplit(nodeId: string, job: LayerSplitJob, sourceImageUrl: string) {
    if (activeLayerRunsRef.current.has(nodeId)) return
    const controller = new AbortController()
    activeLayerRunsRef.current.set(nodeId, controller)
    setLayerJobProgress(current => ({ ...current, [nodeId]: '正在获取分层任务…' }))
    setNodes(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, status: 'generating', error: undefined } } : node))
    try {
      const layerDocument = await collectLayerSplit(job, text => {
        setLayerJobProgress(current => ({ ...current, [nodeId]: text }))
      }, controller.signal, sourceImageUrl, job.model === apiMartNanoBanana3Model.id ? apiMartLayerAccess() : undefined)
      const canvas = await renderLayerDocument(layerDocument)
      const imageUrl = await cacheCanvasImage(canvas.toDataURL('image/png'))
      if (controller.signal.aborted) return
      setNodes(current => current.map(node => node.id === nodeId && node.data.layerSplitJob?.requestId === job.requestId ? {
        ...node, data: { ...node.data, layerDocument, imageUrl, status: 'done', error: undefined },
      } : node))
      markDirty()
      setToast(`已拆分为 ${layerDocument.layers.length} 个图层，可打开“图层 / PSD”导出。`)
    } catch (error) {
      if (controller.signal.aborted) return
      setNodes(current => current.map(node => node.id === nodeId ? {
        ...node, data: { ...node.data, status: 'error', error: error instanceof Error ? error.message : '图层拆分失败，可继续获取结果。' },
      } : node))
      markDirty()
    } finally {
      activeLayerRunsRef.current.delete(nodeId)
      setLayerJobProgress(current => { const next = { ...current }; delete next[nodeId]; return next })
    }
  }

  async function submitLayerSplit(input: LayerSplitInput) {
    const source = nodes.find(node => node.id === layerSplitSession?.nodeId)
    if (!source) throw new Error('原图已不在画布中，请重新打开。')
    const sourceImageUrl = await cacheCanvasImage(input.imageUrl)
    const mart = input.provider === 'apimart'
    const job = await submitNanoLayerSplit(input, mart ? apiMartLayerAccess() : undefined)
    const nodeId = id('layer-result')
    const resultNode: WorkflowNode = {
      id: nodeId, type: 'workflow', selected: true,
      position: findImageResultPosition(source, nodes, input, 450),
      data: {
        kind: 'image', title: '分层结果', model: mart ? apiMartNanoBanana3Model.id : nanoBanana3Model.id,
        imageProvider: input.provider, imageSize: '2K', status: 'generating', sourceImageUrl,
        layerSplitJob: job, sourceWidth: input.width, sourceHeight: input.height, size: `${input.width}x${input.height}`,
        sourceName: source.data.sourceName || source.data.title, createdAt: new Date().toLocaleString('zh-CN'),
      },
    }
    setNodes(current => [...current.map(node => ({ ...node, selected: false })), resultNode])
    setEdges(current => [...current, {
      id: id('edge'), source: source.id, sourceHandle: 'output', target: nodeId, targetHandle: `${imageInputHandlePrefix}1`,
    }])
    setSelectedNodeId(nodeId)
    setLayerSplitSession({ nodeId, sourceImageUrl })
    markDirty()
    void finishLayerSplit(nodeId, job, sourceImageUrl)
  }

  async function saveLayerSplit(doc: LayerDocument) {
    const nodeId = layerSplitSession?.nodeId
    if (!nodes.some(node => node.id === nodeId)) throw new Error('分层结果节点已不存在。')
    const canvas = await renderLayerDocument(doc)
    const imageUrl = await cacheCanvasImage(canvas.toDataURL('image/png'))
    const mediaRevision = id('media')
    setNodes(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, mediaRevision, layerDocument: doc, imageUrl, status: 'done' } } : node))
    markDirty()
  }

  function layerFillOptions(node: WorkflowNode): LayerFillOptions {
    const effective = nodeImageConfig(apiConfig, node.data)
    const mart = apiMartLayerAccess()
    const initial = node.data.layerDocument?.lastFill ?? (effective.mode === 'mock'
      ? { provider: 'fal' as const, model: 'gpt-image-2.5-flare' }
      : { provider: effective.mode, model: effective.model })
    return {
      initial,
      services: [
        { value: 'apimart', label: 'API Mart', ready: Boolean(mart.apiKey.trim()), models: referenceEditModels('apimart') },
        { value: 'openai', label: 'OpenAI', ready: openAIReady, models: referenceEditModels('openai') },
        { value: 'fal', label: 'fal', ready: falConfigReady(falConfig), models: referenceEditModels('fal') },
      ],
      apiMart: mart,
      ratioFor: (width, height) => nearestAspectRatioOption(width, height).value,
    }
  }

  function saveFineLayerDraft(draft?: FineLayerDraft) {
    if (!layerSplitSession) return
    const { nodeId, sourceVersion } = layerSplitSession
    setNodes(current => current.map(node => node.id === nodeId ? {
      ...node, data: { ...node.data, fineLayerDraft: withFineDraft(node.data.fineLayerDraft, sourceVersion, draft) },
    } : node))
    markDirty()
  }

  async function createFineLayerResult(doc: LayerDocument) {
    const source = nodes.find(node => node.id === layerSplitSession?.nodeId)
    if (!source || !layerSplitSession) throw new Error('原图已不在画布中。')
    const sourceImageUrl = await cacheCanvasImage(layerSplitSession.sourceImageUrl)
    const canvas = await renderLayerDocument(doc)
    const imageUrl = await cacheCanvasImage(canvas.toDataURL('image/png'))
    const nodeId = id('layer-result')
    const resultNode: WorkflowNode = {
      id: nodeId, type: 'workflow', selected: true,
      position: findImageResultPosition(source, nodes, doc, 450),
      data: { kind: 'image', title: '精细分层结果', model: doc.lastFill?.model ?? '精细分层', imageProvider: doc.lastFill?.provider, status: 'done', sourceImageUrl, imageUrl,
        layerDocument: doc, sourceWidth: doc.width, sourceHeight: doc.height, size: `${doc.width}x${doc.height}`,
        sourceName: source.data.sourceName || source.data.title, createdAt: new Date().toLocaleString('zh-CN') },
    }
    const { sourceVersion } = layerSplitSession
    setNodes(current => [...current.map(node => ({
      ...node, selected: false, data: node.id === source.id ? {
        ...node.data, fineLayerDraft: sourceVersion ? withFineDraft(node.data.fineLayerDraft, sourceVersion) : undefined,
      } : node.data,
    })), resultNode])
    setEdges(current => [...current, {
      id: id('edge'), source: source.id, sourceHandle: 'output', target: nodeId, targetHandle: `${imageInputHandlePrefix}1`,
    }])
    setSelectedNodeId(nodeId)
    setLayerSplitSession({ nodeId, sourceImageUrl })
    markDirty(); setToast('精细分层已保存并连接原图，可查看图层或导出 PSD。')
  }

  async function extractLayerToCanvas(layer: RasterLayer, doc: LayerDocument) {
    const source = nodes.find(node => node.id === layerSplitSession?.nodeId)
    if (!source) throw new Error('分层结果节点已不存在。')
    // Keep the original canvas and offsets so extracted elements line up when reused as references.
    const canvas = await renderLayerDocument({ ...doc, layers: [{ ...layer, visible: true }] })
    const imageUrl = await cacheCanvasImage(canvas.toDataURL('image/png'))
    const nodeId = id('layer-element')
    const node: WorkflowNode = {
      id: nodeId, type: 'workflow', selected: true,
      position: findImageResultPosition(source, nodes, doc, 450, 0, 90),
      data: { kind: 'image', title: layer.name, layerElementName: layer.name, model: '图层提取', imageUrl, status: 'done', size: `${doc.width}x${doc.height}`, sourceName: layer.name, createdAt: new Date().toLocaleString('zh-CN') },
    }
    setNodes(current => [...current.map(item => ({ ...item, selected: false })), node])
    setEdges(current => [...current, {
      id: id('edge'), source: source.id, sourceHandle: 'output', target: nodeId, targetHandle: `${imageInputHandlePrefix}1`,
    }])
    setSelectedNodeId(nodeId)
    markDirty()
  }

  const generateRelitImageFromNode = useCallback(
    async (sourceNodeId: string) => {
      const sourceNode = nodes.find((item) => item.id === sourceNodeId)
      const viewed = sourceNode && viewedMediaData(sourceNode)
      if (!sourceNode || !viewed?.imageUrl) {
        setToast('请先上传或生成图片，再调整灯光并生成。')
        return
      }

      const lightDirection = normalizeLightDirection(sourceNode.data.lightDirection)
      if (!lightDirection.enabled) {
        setToast('请先开启灯光或拖动灯光图标设置方向。')
        return
      }

      const outputNodeId = id('image')
      const createdAt = new Date().toLocaleString('zh-CN')
      const outputSize = viewed.size || sourceNode.data.size || apiConfig.size || defaultApiConfig.size
      const configForNode = { ...nodeImageConfig(apiConfig, sourceNode.data), size: outputSize }
      const { model: selectedModel, imageSize } = configForNode
      const adjustedPrompt = promptWithLightDirection(relightGenerationPrompt, lightDirection)
      const outputPosition = findImageResultPosition(sourceNode, nodes, parseImageSize(outputSize), 480)
      const outputNode: WorkflowNode = {
        id: outputNodeId,
        type: 'workflow',
        position: outputPosition,
        selected: true,
        data: {
          kind: 'image',
          title: '灯光调整图像',
          imageProvider: imageProviderForMode(configForNode.mode),
          prompt: relightGenerationPrompt,
          generationPrompt: relightGenerationPrompt,
          status: 'generating',
          model: selectedModel,
          imageSize,
          lightDirection,
          size: outputSize,
          createdAt,
        },
      }

      setNodes((current) => [
        ...current.map((node) => ({ ...node, selected: false })),
        outputNode,
      ])
      setEdges((current) => [
        ...current,
        {
          id: id('edge'),
          source: sourceNode.id,
          sourceHandle: 'output',
          target: outputNodeId,
          targetHandle: `${imageInputHandlePrefix}1`,
        },
      ])
      setSelectedNodeId(outputNodeId)
      setLightDirectionNodeId(null)
      setIsGenerating(true)
      markDirty()
      setToast('已创建灯光调整图像框，正在按设置的方向生成。')
      window.setTimeout(() => {
        void flowInstance?.fitView({
          nodes: [{ id: sourceNode.id }, { id: outputNodeId }],
          padding: 0.22,
          maxZoom: 0.95,
          duration: 180,
        })
      }, 0)

      try {
        const recipe = imageGenerationRecipe(outputNode, configForNode.mode, imageSize, lightDirection, [{ sourceNode }], versionsByNode, true)
        const imageUrl = await requestGeneratedImage(adjustedPrompt, configForNode, [viewed.imageUrl])
        updateNodeData(outputNodeId, {
          imageUrl,
          status: 'done',
          error: undefined,
          model: selectedModel,
          imageSize,
          size: outputSize,
        })
        setHistory((current) => [
          {
            id: outputNodeId,
            prompt: relightGenerationPrompt,
            recipe,
            model: selectedModel,
            size: outputSize,
            createdAt,
            imageUrl,
            status: '成功',
          },
          ...current,
        ])
        setToast(`灯光方向图像已生成：${lightDirectionMetadata(lightDirection).label}。`)
      } catch (error) {
        const message = error instanceof Error ? error.message : '灯光方向图像生成失败'
        updateNodeData(outputNodeId, { status: 'error', error: message })
        setHistory((current) => [
          {
            id: outputNodeId,
            prompt: adjustedPrompt,
            model: selectedModel,
            size: outputSize,
            createdAt,
            status: '失败',
          },
          ...current,
        ])
        setToast(message)
      } finally {
        setIsGenerating(false)
      }
    },
    [apiConfig, flowInstance, markDirty, nodes, setEdges, setNodes, updateNodeData, versionsByNode, viewedMediaData, setToast],
  )

  const createInputNodeFromTarget = useCallback(
    (targetNode: WorkflowNode, targetHandleId: string | null, dropPosition: XYPosition, transferStartedAt?: number) => {
      const createsReference = isImageInputHandle(targetHandleId)
      const createsReferenceVideo = isVideoInputHandle(targetHandleId)
      if (!createsReference && !createsReferenceVideo) return
      if (targetNode.data.kind === 'video') {
        const error = videoInputLimitError(targetNode.id, targetHandleId, edges, findApiMartVideoModel(targetNode.data.model || apiConfig.videoModel))
        if (error) { setToast(error); return }
      }

      const createdAt = new Date().toLocaleString('zh-CN')
      const inputNodeId = id(createsReferenceVideo ? 'video-ref' : 'ref')
      const nodeWidth = 312
      const node: WorkflowNode = {
        id: inputNodeId,
        type: 'workflow',
        position: {
          x: dropPosition.x - nodeWidth,
          y: dropPosition.y - 150,
        },
        selected: true,
        data: createsReferenceVideo
          ? {
              kind: 'video-reference',
              title: '参考视频',
              status: 'idle',
              model: '上传',
              size: targetNode.data.size || apiConfig.size,
              createdAt,
            }
          : {
              kind: 'reference',
              title: '参考图像',
              status: 'idle',
              model: '上传',
              size: targetNode.data.size || apiConfig.size,
              createdAt,
            },
      }
      const edge: CanvasEdge = {
        id: id('edge'),
        source: inputNodeId,
        sourceHandle: 'output',
        target: targetNode.id,
        targetHandle: targetHandleId,
        transferStartedAt,
      }

      setNodes((current) => [
        ...current.map((currentNode) => ({ ...currentNode, selected: false })),
        node,
      ])
      setEdges((current) => normalizeImageInputEdges([...current, edge], [...nodes, node]))
      setSelectedNodeId(inputNodeId)
      markDirty()
      setToast(
        createsReferenceVideo
          ? '已拖出并连接空白参考视频节点，请上传视频。'
          : '已拖出并连接空白参考图节点，请上传图片。',
      )
    },
    [apiConfig.size, apiConfig.videoModel, edges, markDirty, nodes, setEdges, setNodes, setToast],
  )

  const handleConnectStart = useCallback<OnConnectStart>((_, params) => {
    setContextMenu(null)
    wireCancelled.current = false
    connectingFromNodeIdRef.current = params.handleType === 'source' ? params.nodeId : null
    wireDragStartedAt.current = performance.now()
  }, [])

  const handleConnectEnd = useCallback<OnConnectEnd>(
    (event, connectionState) => {
      const fromHandle = connectionState.fromHandle
      const fromNodeId = connectionState.fromNode?.id ?? fromHandle?.nodeId
      const sourceId = fromNodeId ?? connectingFromNodeIdRef.current
      const startedAt = wireDragStartedAt.current
      wireDragStartedAt.current = null
      connectingFromNodeIdRef.current = null
      // The native pointer-up can still arrive after Escape cancelled a snapped wire.
      if (wireCancelled.current) { wireCancelled.current = false; return }
      const toHandle = connectionState.toHandle
      if (toHandle || connectionState.toNode) {
        if (fromHandle && toHandle && !connectionState.isValid) {
          const pair = wirePair(fromHandle, toHandle)
          const error = pair ? connectionIssue(pair) : null
          if (error) setToast(error)
        }
        return
      }

      const clientPosition = getClientPosition(event)
      if (!clientPosition || !flowInstance) return
      if (!document.elementFromPoint(clientPosition.x, clientPosition.y)?.matches('.react-flow__pane')) return

      if (fromHandle?.type === 'target') {
        const targetNode = nodeIndex.byId.get(fromHandle.nodeId)
        if (!targetNode) return
        const error = wireInputError(targetNode.data, fromHandle.id, wireIndex.incoming.get(targetNode.id) ?? [])
          ?? imageLimitIssue(targetNode.data, fromHandle.id)
        if (error) { setToast(error); return }
        const dropPosition = flowInstance.screenToFlowPosition(clientPosition, { snapToGrid: true, snapGrid: [24, 24] })
        createInputNodeFromTarget(targetNode, fromHandle.id ?? null, dropPosition, settleWireDrag(startedAt))
        return
      }

      const sourceNode = sourceId && nodeIndex.byId.get(sourceId)
      if (!sourceNode || !connectionState.from || sourceNode.data.kind === 'group' || sourceNode.data.kind === 'prompt') return
      if (sourceNode.data.kind === 'outpaint' && !sourceNode.data.imageUrl) {
        setToast('请先完成扩图，再从右侧拖出连线。')
        return
      }
      setContextMenu(canvasMenuAt(clientPosition, flowInstance.screenToFlowPosition(clientPosition), {
        sourceId: sourceNode.id, from: connectionState.from, startedAt,
      }))
    },
    [connectionIssue, createInputNodeFromTarget, flowInstance, imageLimitIssue, nodeIndex, wireIndex, setToast],
  )

  const closeContextMenu = useCallback(() => {
    setContextMenu(null)
  }, [])

  useEffect(() => {
    if (!contextMenu) return
    if (contextMenu.wire) {
      document.querySelector<HTMLButtonElement>('.canvas-context-menu button:enabled')?.focus({ preventScroll: true })
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.canvas-context-menu')) closeContextMenu()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeContextMenu()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', closeContextMenu)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', closeContextMenu)
    }
  }, [contextMenu, closeContextMenu])

  const handlePaneContextMenu = useCallback(
    (event: MouseEvent | ReactMouseEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('.canvas-context-menu')) return

      event.preventDefault()
      if (target?.closest('.workflow-node-shell, .workflow-node, .workflow-group, .react-flow__controls')) return

      const clientPosition = { x: event.clientX, y: event.clientY }
      const flowPosition =
        flowInstance?.screenToFlowPosition(clientPosition, {
          snapToGrid: true,
          snapGrid: [24, 24],
        }) ?? clientPosition

      setSelectedNodeId(null)
      setContextMenu(canvasMenuAt(clientPosition, flowPosition))
    },
    [flowInstance],
  )

  const handlePaneClick = useCallback(() => {
    setSelectedNodeId(null)
    closeContextMenu()
  }, [closeContextMenu])

  function ensureGenerationPanelVisible(nodeId: string, starterReferenceId?: string) {
    if (!flowInstance) return
    const element = document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
    const panel = element?.querySelector<HTMLElement>('.generation-panel')
    const tools = element?.querySelector<HTMLElement>('.image-context-actions')
    const card = element?.querySelector('.workflow-node')?.getBoundingClientRect()
    const canvas = element?.closest('.react-flow')?.getBoundingClientRect()
    if (!canvas || !card || (!panel && !tools)) return
    const menu = panel?.querySelector<HTMLElement>('.node-model-menu')
    if (panel && menu) {
      // Keep the dropdown opening downwards without moving or zooming the canvas.
      panel.style.setProperty('--menu-rise', '0px')
      const trigger = menu.previousElementSibling?.getBoundingClientRect()
      if (trigger) panel.style.setProperty('--menu-rise', Math.min(0, canvas.bottom - 84 - trigger.bottom - menu.offsetHeight) + 'px')
      return
    }
    const reference = starterReferenceId && document.querySelector(`.react-flow__node[data-id="${CSS.escape(starterReferenceId)}"] .workflow-node`)?.getBoundingClientRect()
    const rail = reference && element?.closest('.flow-shell')?.querySelector('.canvas-side-tools')?.getBoundingClientRect()
    const viewport = flowInstance.getViewport()
    const panelBox = panel?.getBoundingClientRect()
    let height = card.height
    if (panel && panelBox) {
      // An empty copy has no version toolbar yet. At low zoom its fixed-width editor
      // can extend under the neighbouring result, so clear that row of controls.
      const origin = flowInstance.getInternalNode(nodeId)?.internals.positionAbsolute
      const overhang = (panelBox.width - card.width) / (2 * viewport.zoom)
      if (origin && overhang > 0) {
        for (const id of versionsByNode.keys()) {
          const other = flowInstance.getInternalNode(id)
          if (!other || other.hidden || id === nodeId) continue
          const { x, y } = other.internals.positionAbsolute
          const gap = origin.x - x - (other.measured.width ?? 0)
          if (gap < 0 || gap > overhang || Math.abs(y - origin.y) > 1) continue
          const bottom = (other.measured.height ?? 0) * viewport.zoom
          if (bottom - card.height <= 80 * viewport.zoom) height = Math.max(height, bottom)
        }
      }
      panel.style.marginTop = (height - card.height) / viewport.zoom + 'px'
    }
    const next = frameActiveTools(viewport, canvas, { left: card.left, top: card.top, width: card.width, height }, panelBox, tools?.getBoundingClientRect(),
      reference ? { reference, rail: rail ? rail.right - canvas.left : 0 } : undefined)
    if (next) void flowInstance.setViewport(next, { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 })
  }

  const captureSelectedMedia = useCallback((nodeIds?: string[]) => {
    const selectedIds = collectNodeFamilyIds(nodeIds ?? nodes.filter((node) => node.selected).map((node) => node.id), nodes)
    return createCanvasMediaClipboard(nodes.filter((node) => selectedIds.has(node.id)).map((node) => ({
      ...node, data: viewedMediaData(node), position: getAbsoluteNodePosition(node, nodes),
    })))
  }, [nodes, viewedMediaData])

  const copyNodeResults = useCallback(async (nodeIds?: string[]) => {
    const clipboard = captureSelectedMedia(nodeIds)
    if (!clipboard) return
    setMediaClipboard(clipboard)
    try {
      await navigator.clipboard.writeText(serializeCanvasMediaClipboard(clipboard))
    } catch {
      // The explicit canvas paste command remains available when system clipboard access is blocked.
    }
  }, [captureSelectedMedia])

  const pasteNodeResults = useCallback((clipboard: CanvasMediaClipboard, position?: XYPosition, besideNodeId?: string) => {
    // React Flow otherwise fits the first measured node, even after the user has panned or zoomed.
    if (!nodes.length) setFitViewOnInit(false)
    const center = flowInstance?.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
    const origin = position || (center ? { x: center.x - 156, y: center.y - 180 } : { x: 120, y: 140 })
    const copies: WorkflowNode[] = createPastedMediaNodes(clipboard, origin, () => id('media-copy'), new Date().toLocaleString('zh-CN'))
    setNodes((current) => {
      const next: WorkflowNode[] = current.map((node) => ({ ...node, selected: false }))
      for (const copy of copies) {
        const freePosition = findFreeWorkflowNodePosition(copy.position, getWorkflowNodeSize(copy), next, besideNodeId ? 'right' : 'nearby')
        next.push({ ...copy, position: freePosition })
      }
      return next
    })
    setSelectedNodeId(copies.at(-1)?.id || null)
    setContextMenu(null)
    markDirty()
  }, [flowInstance, markDirty, nodes.length, setNodes])

  function reuseVersion(nodeId: string, index: number) {
    const source = nodes.find(node => node.id === nodeId)
    const version = versionsByNode.get(nodeId)?.items[index]
    if (!source || !version || source.data.status === 'generating') return
    const { type: kind, recipe } = version
    const size = version.size || apiConfig.size
    const prompt = version.prompt || ''
    const createdAt = new Date().toLocaleString('zh-CN')
    const target: WorkflowNode = {
      id: id(kind), type: 'workflow', position: { x: 0, y: 0 }, selected: true,
      data: { kind, title: kind === 'image' ? 'AI 生成图像' : 'AI 视频生成', prompt, generationPrompt: prompt,
        model: version.model, size, createdAt, status: 'idle' },
    }
    const warnings: string[] = []
    if (!recipe) warnings.push('旧版本只恢复已记录的参数，请核对模型并手动连接参考素材。')
    if (kind === 'image') {
      const preferred = source.data.imageProvider ?? apiConfig.mode
      const imageProvider = recipe?.provider ?? (version.model === defaultApiConfig.model ? 'mock'
        : [preferred, ...apiModeOptions.map(item => item.value)].find(mode =>
            providerImageModels(mode)?.some(item => item.id === version.model)) ?? preferred)
      const config = nodeImageConfig(apiConfig, { ...target.data, imageProvider, imageSize: recipe?.imageSize })
      if (config.model !== version.model || config.mode !== imageProvider || (recipe && config.imageSize !== recipe.imageSize)) {
        warnings.push('原模型或清晰度不可用，请确认生图 API 和模型。')
      }
      Object.assign(target.data, {
        imageProvider, model: config.model, imageSize: config.imageSize, fixedLighting: !!recipe,
        lightDirection: normalizeLightDirection(recipe?.lightDirection),
        transparentBackground: !!recipe?.transparentBackground && supportsTransparentPng(config.mode, config.model),
        followReferenceSize: !!recipe?.followReferenceSize,
      })
    } else {
      const model = findApiMartVideoModel(version.model)
      const resolution = recipe?.videoResolution ?? version.seedance?.resolution
      const duration = recipe?.videoDuration ?? version.seedance?.duration ?? version.videoDurationSeconds ?? model.defaultDuration
      if (model.id !== version.model || (resolution && !model.resolutions.includes(resolution))) {
        warnings.push('当前视频生成框不支持原模型或清晰度，请重新选择。')
      }
      Object.assign(target.data, {
        model: model.id, videoResolution: resolution && model.resolutions.includes(resolution) ? resolution : model.defaultResolution,
        videoDuration: Math.max(model.minDuration, Math.min(model.maxDuration, Math.round(duration))),
        seedanceDraft: recipe?.seedanceDraft ?? version.seedance?.draft,
      })
    }

    const stored = recipe && resolveRecipeInputs(recipe, nodes, versionsByNode)
    if (stored?.missing.length) warnings.push(stored.missing.join('、') + ' 已失效，请按原顺序重新连接全部参考素材。')
    const copies: WorkflowNode[] = []
    const refs: CanvasEdge[] = []
    const remap = new Map<string, string>()
    const anchor = getAbsoluteNodePosition(source, nodes)
    // Include the external Image / Video labels in the free space, even on an empty input.
    const labels = 72
    const targetSize = getWorkflowNodeSize(target)
    const right = anchor.x + getWorkflowNodeSize(source).width + 38
    const free = findFreeWorkflowNodePosition({ x: right, y: anchor.y },
      { width: targetSize.width + labels, height: targetSize.height }, nodes, 'right')
    target.position = { x: free.x + labels, y: free.y }
    for (const input of stored?.inputs ?? []) {
      const original = input.source
      let fromId = original.id
      if (input.snapshot) {
        // Preserve the upstream output for its existing consumers. Reference only the original version.
        const item = input.snapshot
        const videoSize = item.type === 'video' && item.size && item.size !== 'auto' ? parseImageSize(item.size) : undefined
        const copy: WorkflowNode = {
          id: id('ref'), type: 'workflow', position: { x: 0, y: 0 },
          data: { kind: item.type === 'video' ? 'video-reference' : 'reference',
            title: item.type === 'video' ? '参考视频' : '参考图像', status: 'done', createdAt,
            sourceName: '版本 ' + input.version + ' · ' + original.data.title, size: item.size,
            ...(videoSize && { sourceWidth: videoSize.width, sourceHeight: videoSize.height }),
            ...(item.type === 'video' ? { videoUrl: item.url, videoDurationSeconds: item.videoDurationSeconds } : { imageUrl: item.url }),
          },
        }
        copies.push(copy)
        fromId = copy.id
      }
      remap.set(original.id, fromId)
      refs.push({ id: id('edge'), source: fromId, sourceHandle: 'output', target: target.id, targetHandle: input.handle })
    }
    if (refs.length) target.data.promptMentions = recipe?.promptMentions?.map(({ token, kind, nodeId, label }) => ({
      token, kind, label, nodeId: remap.get(nodeId) ?? nodeId,
    }))
    // Stack snapshots in input order above the source, clear of the floating prompt panel.
    let bottom = anchor.y - 76
    for (let i = copies.length - 1; i >= 0; i--) {
      const copy = copies[i]
      const bounds = getWorkflowNodeSize(copy)
      copy.position = findFreeWorkflowNodePosition({
        x: target.position.x - 150 - bounds.width, y: bottom - bounds.height,
      }, bounds, nodes, 'above')
      bottom = copy.position.y - 58
    }
    if (warnings.length) target.data.error = warnings.join('')
    setNodes(current => [...current.map(node => node.selected ? { ...node, selected: false } : node), ...copies, target])
    if (refs.length) setEdges(current => [...current, ...refs])
    setSelectedNodeId(target.id)
    markDirty()
    setToast('已按版本 ' + (index + 1) + ' 新建生成框，尚未运行。' + warnings.join(''))
  }

  function copyVersionToCanvas(nodeId: string, index: number) {
    const source = nodes.find(node => node.id === nodeId)
    const version = versionsByNode.get(nodeId)?.items[index]
    if (!source || !version || source.data.status === 'generating') return
    const sourceName = `版本 ${index + 1} · ${source.data.sourceName || source.data.title}`
    const clipboard = createCanvasMediaClipboard([{
      ...source, data: { ...source.data, ...versionCopyFields(version), sourceName },
    }])
    if (!clipboard) return
    const { x, y } = getAbsoluteNodePosition(source, nodes)
    const right = x + getWorkflowNodeSize(source).width
    pasteNodeResults(clipboard, { x: right + 76, y }, source.id)
  }

  function handleAltMediaDragStart(event: MouseEvent | TouchEvent, node: WorkflowNode, draggedNodes: WorkflowNode[]) {
    activeAltMediaDrag = null
    if (!(event instanceof MouseEvent) || !event.altKey || event.button !== 0 || !mediaDataForCopy(node.data)) return

    const clipboard = createCanvasMediaClipboard(draggedNodes.map((item) => ({
      ...item,
      data: viewedMediaData(item),
      position: getAbsoluteNodePosition(item, nodes),
    })))
    if (!clipboard?.items.some((item) => item.sourceId === node.id)) return

    activeAltMediaDrag = {
      anchorNodeId: node.id,
      anchorStart: getAbsoluteNodePosition(node, nodes),
      clipboard,
      sourcePositions: new Map(draggedNodes.map((item) => [item.id, { ...item.position }])),
    }
  }

  function handleAltMediaDragStop(_event: MouseEvent | TouchEvent, node: WorkflowNode, draggedNodes: WorkflowNode[]) {
    const drag = activeAltMediaDrag
    activeAltMediaDrag = null
    if (!drag || drag.anchorNodeId !== node.id) return

    const movedById = new Map(draggedNodes.map((item) => [item.id, item]))
    const movedNodeValues = nodes.map((item) => {
      const moved = movedById.get(item.id)
      return moved ? { ...item, position: { ...moved.position } } : item
    })
    const movedAnchor = movedNodeValues.find((item) => item.id === drag.anchorNodeId)
    if (!movedAnchor) return

    const anchorEnd = getAbsoluteNodePosition(movedAnchor, movedNodeValues)
    const copies: WorkflowNode[] = createDraggedMediaNodes(
      drag.clipboard,
      { x: anchorEnd.x - drag.anchorStart.x, y: anchorEnd.y - drag.anchorStart.y },
      () => id('media-copy'),
      new Date().toLocaleString('zh-CN'),
    )
    if (!copies.length) return

    setNodes((current) => [
      ...current.map((item) => {
        const sourcePosition = drag.sourcePositions.get(item.id)
        return {
          ...item,
          ...(sourcePosition ? { position: { ...sourcePosition } } : {}),
          selected: false,
        }
      }),
      ...copies,
    ])
    setSelectedNodeId(copies.at(-1)?.id || null)
    markDirty()
    const mediaLabel = copies.every((copy) => copy.data.kind === 'video-reference')
      ? '视频'
      : copies.every((copy) => copy.data.kind === 'reference')
        ? '图像'
        : '媒体'
    setToast(`已拖出${copies.length > 1 ? ` ${copies.length} 个` : ''}${mediaLabel}副本，提示词已保留。`)
  }

  const nodesWithActions = nodes.map((node) => {
    const resultVersions = versionsByNode.get(node.id)
    const displayed = resultVersions?.items[resultVersions.viewedIndex]
    const displayedUrl = displayed?.url ?? node.data.videoUrl ?? node.data.imageUrl
    const incomingEdges = wireIndex.incoming.get(node.id) ?? []
    const imageInputEdges = incomingEdges.filter(
      (edge) => isImageInputHandle(edge.targetHandle) || (
        !edge.targetHandle &&
        nodeIndex.byId.get(edge.source)?.data.kind !== 'prompt' &&
        nodeIndex.byId.get(edge.source)?.data.kind !== 'video-reference'
      ),
    )
    const videoInputEdges = incomingEdges.filter(
      (edge) => isVideoInputHandle(edge.targetHandle) || (!edge.targetHandle && nodeIndex.byId.get(edge.source)?.data.kind === 'video-reference'),
    )
    const connectedImageIndexes = new Set(
      imageInputEdges.map((edge, index) => imageInputHandleIndex(edge.targetHandle) ?? index + 1),
    )
    const usesOrderedImageSlots = node.data.kind === 'image' || node.data.kind === 'video'
    const videoModel = node.data.kind === 'video'
      ? findApiMartVideoModel(node.data.model || apiConfig.videoModel)
      : null
    const imageConfig = node.data.kind === 'image' ? nodeImageConfig(apiConfig, node.data) : apiConfig
    const nodeModels = providerImageModels(imageConfig.mode)
    const imageModel = nodeModels?.find(model => model.id === imageConfig.model)
    const imageInputLimit = (imageConfig.mode === 'openai' || imageConfig.mode === 'fal' || imageConfig.model === apiMartNanoBanana3Model.id) && node.data.kind === 'image'
      ? Math.max(imageModel?.maxReferenceImages ?? 1, ...connectedImageIndexes)
      : videoModel?.maxReferenceImages
    const imageInputSlots = usesOrderedImageSlots
      ? referenceInputSlots(connectedImageIndexes, imageInputHandlePrefix, node.data.layerSplitJob || node.data.layerDocument || node.data.upscaleJob ? 1 : imageInputLimit)
      : [{ id: 'image', index: 1, connected: connectedImageIndexes.has(1) }]
    const connectedVideoIndexes = new Set(
      videoInputEdges.map((edge, index) => videoInputHandleIndex(edge.targetHandle) ?? index + 1),
    )
    const videoInputSlots = referenceInputSlots(connectedVideoIndexes, videoInputHandlePrefix, videoModel?.maxReferenceVideos ?? 0)
    const promptMentionOptions = node.data.kind === 'image' || node.data.kind === 'video'
      ? promptMentionOptionsForNode(node.id, nodes, incomingEdges, nodeIndex.byId)
      : undefined

    return {
      ...node,
      data: {
        ...node.data,
        apiMode: imageConfig.mode,
        generationPanelOpen: selectedNodeId === node.id,
        onPriceRequest: selectedNodeId === node.id && !showSettings && imageConfig.mode === 'apimart' &&
          imageConfig.apiKey.trim() && imageConfig.endpoint.trim() === apiMartApiConfig.endpoint &&
          (videoModel || imageConfig.model !== 'midjourney-v8.2')
          ? ((spec, signal) => {
            if (videoModel) return readQuote(spec, signal, imageConfig.apiKey.trim())
            const pixels = parseImageSize(spec.size)
            const size = node.data.followReferenceSize ? referenceRequestSize(imageConfig, pixels.width, pixels.height) : spec.size
            const ratio = size?.includes(':') ? size : getAspectRatioOption(size).value
            return readQuote({ ...spec, size: ratio }, signal, imageConfig.apiKey.trim())
          }) satisfies PriceReader : undefined,
        referenceSizeInputUrl: node.data.followReferenceSize ? referenceSizeInputUrl(node.id, nodes, incomingEdges) : undefined,
        onEnsureGenerationPanelVisible: ensureGenerationPanelVisible,
        generationModelOptions: node.data.kind === 'video' ? apiMartVideoModels : nodeModels ?? [{ id: imageConfig.model, label: '本地模拟' }],
        imageResolutionOptions: imageModel?.resolutions ?? [],
        model: node.data.upscaleJob ? node.data.model : node.data.kind === 'video'
          ? (node.data.model || apiConfig.videoModel)
          : node.data.kind === 'image'
            ? imageConfig.model
            : node.data.kind === 'repaint'
            ? apiConfig.model
            : node.data.model,
        imageSize: node.data.kind === 'image' ? imageConfig.imageSize : node.data.imageSize,
        imageInputConnected: imageInputEdges.length > 0,
        imageInputSlots,
        videoInputConnected: videoInputEdges.length > 0,
        videoInputSlots,
        promptMentionOptions,
        outputConnected: wireIndex.outputs.has(node.id),
        memberCount: node.data.kind === 'group' ? nodeIndex.childCounts.get(node.id) ?? 0 : undefined,
        onDelete: deleteNode,
        onDownload: downloadNodeMedia,
        resultVersions,
        onViewVersion: viewVersion,
        onCopyVersion: copyVersionToCanvas,
        onReuseVersion: reuseVersion,
        onDeleteVersion: isExporting || isProjectSaving ? undefined : askDeleteVersion,
        onUseVersion: useVersionAsOutput,
        onResultVideoDuration: rememberResultVideoDuration,
        onDraftMode: (id: string, draft: boolean) => updateNodeData(id, { seedanceDraft: draft }),
        onVideoEdit: openVideoEdit,
        onVideoFinal: (id: string, job: SeedanceJob) => setVideoFinal({ id, job }),
        onVideoResume: resumeVideo,
        onVideoDismiss: dismissVideo,
        onImageResume: resumeImage,
        onImageDismiss: dismissImage,
        onPreviewResult: setResultPreview,
        onCopyResult: (nodeId: string) => void copyNodeResults([nodeId]),
        resultCopied: mediaClipboard?.items.some(item => item.sourceId === node.id && (item.data.videoUrl || item.data.imageUrl) === displayedUrl),
        onRevealImage: revealNodeImage,
        onReplaceImage: replaceReferenceImage,
        onReplaceVideo: (nodeId: string, file: File) => void replaceReferenceVideo(nodeId, file),
        onGenerate: generateFromNode,
        onChangeImageProvider: changeNodeImageProvider,
        onChangeImageModel: nodeModels ? changeNodeImageModel : (_nodeId: string, model: string) => updateApiConfig({ model }),
        onChangeImageSize: nodeModels ? changeNodeImageSize : (_nodeId: string, imageSize: ImageResolutionTier) => updateApiConfig({ imageSize }),
        onChangeVideoModel: changeNodeVideoModel,
        onChangeTransparentBackground: (id: string, enabled: boolean) => updateNodeData(id, { transparentBackground: enabled }),
        onChangeSize: changeNodeSize,
        onChangeVideoResolution: changeNodeVideoResolution,
        onChangeVideoDuration: changeNodeVideoDuration,
        onOpenLightDirection: openLightDirectionEditor,
        onEditModel3D: (nodeId: string) => void openModel3DFromNode(nodeId),
        onEditSketch: (nodeId: string) => {
          const source = nodes.find(node => node.id === nodeId)
          if (source?.data.sketch) {
            setSketchSession({ nodeId, document: source.data.sketch })
          }
        },
        onOpenElementEdit: (nodeId: string) => void openImageTool(nodeId, 'element'),
        onOpenMultiAngle: (nodeId: string) => void openImageTool(nodeId, 'angle'),
        onOpenLayerSplit: (nodeId: string) => void openImageTool(nodeId, 'layers'),
        onOpenUpscale: (nodeId: string) => void openImageTool(nodeId, 'upscale'),
        onOpenReversePrompt: setReversePromptTarget,
        onChangePrompt: changeNodePrompt,
        onLocatePromptMention: locatePromptMention,
        onOpenOutpaint: (nodeId: string, url?: string) => void openOutpaint(nodeId, url),
        onUsePrompt: useNodePrompt,
        onRenameGroup: openRenameGroupDialog,
      },
    }
  })

  const renderedEdges = useMemo(
    () =>
      edges.map((edge) => ({
        ...edge,
        type: 'disconnectible',
        animated: false, // Older project files enabled React Flow's dashed animation.
        data: { ...edge.data, onDisconnect: disconnectEdge, playOnConnect: !edge.restored, transferStartedAt: edge.transferStartedAt },
      })),
    [disconnectEdge, edges],
  )

  async function generateImageInNode(nodeId: string, onMissingPrompt = setToast) {
    const node = nodes.find((item) => item.id === nodeId)
    if (!node || node.data.kind !== 'image' || node.data.status === 'generating') return
    if (node.data.imagePending) { setToast(pendingTaskMessage(node.data.imagePending)); return }

    const incomingInputs = edges
      .filter((edge) => edge.target === nodeId)
      .map((edge, edgeOrder) => ({
        edge,
        edgeOrder,
        sourceNode: nodes.find((item) => item.id === edge.source),
      }))
      .filter(
        (item): item is { edge: Edge; edgeOrder: number; sourceNode: WorkflowNode } => Boolean(item.sourceNode),
      )
    const referenceImageSources = incomingInputs
      .filter(
        ({ edge, sourceNode }) =>
          Boolean(sourceNode.data.imageUrl) &&
          (isImageInputHandle(edge.targetHandle) || (!edge.targetHandle && sourceNode.data.kind !== 'prompt')),
      )
      .sort((left, right) => {
        const leftIndex = imageInputHandleIndex(left.edge.targetHandle)
        const rightIndex = imageInputHandleIndex(right.edge.targetHandle)
        if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) return leftIndex - rightIndex
        if (leftIndex !== null && rightIndex === null) return -1
        if (leftIndex === null && rightIndex !== null) return 1
        return left.edgeOrder - right.edgeOrder
      })
    const referenceImageUrls = referenceImageSources.map(({ sourceNode }) => sourceNode.data.imageUrl as string)
    const trimmed = generationPromptText(node.data)

    if (!trimmed) {
      onMissingPrompt('请填写图像生成提示词。')
      return
    }

    const followsReference = node.data.followReferenceSize === true
    const sizeSource = followsReference ? referenceSizeInputUrl(nodeId, nodes, edges) : undefined
    if (followsReference && !sizeSource) {
      setToast('请先将参考图连接到 Image 1，再使用 Reference Size。')
      return
    }
    const config = nodeImageConfig(apiConfig, node.data)
    const outputSize = node.data.size || config.size || defaultApiConfig.size
    const { model: selectedModel, imageSize } = config
    const imageModel = providerImageModels(config.mode)?.find(option => option.id === selectedModel)
    if (imageModel && referenceImageUrls.length > imageModel.maxReferenceImages) {
      const message = `${imageModel.label}${imageModel.id === 'midjourney-v8.2' ? ' 在本网站' : ''}最多支持 ${imageModel.maxReferenceImages} 张参考图。`
      updateNodeData(nodeId, { status: 'error', error: message })
      setToast(message)
      return
    }
    let compiledPrompt = trimmed
    try {
      compiledPrompt = compilePromptMentions(
        trimmed,
        node.data.promptMentions || [],
        referenceImageSources.map(({ sourceNode }) => sourceNode.id),
        [],
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '提示词引用校验失败'
      updateNodeData(nodeId, { status: 'error', error: message })
      setToast(message)
      return
    }
    const orderedPrompt = promptWithReferenceImageOrder(compiledPrompt, referenceImageUrls.length)
    const connectedLightDirection = incomingInputs
      .filter(({ edge, sourceNode }) => isImageInputHandle(edge.targetHandle) || (!edge.targetHandle && sourceNode.data.kind !== 'prompt'))
      .map(({ sourceNode }) => sourceNode.data.lightDirection)
      .find(direction => normalizeLightDirection(direction).enabled)
    const ownLightDirection = normalizeLightDirection(node.data.lightDirection)
    const lighting = ownLightDirection.enabled || node.data.fixedLighting ? ownLightDirection : normalizeLightDirection(connectedLightDirection)
    const recipe = imageGenerationRecipe(node, config.mode, imageSize, lighting, referenceImageSources, versionsByNode)
    return executeImageJob(node, config, {
      model: selectedModel, imageSize, size: outputSize, prompt: trimmed, edit: !!referenceImageUrls.length,
      createdAt: new Date().toLocaleString('zh-CN'), recipe,
    }, { prompt: promptWithLightDirection(orderedPrompt, lighting), referenceImageUrls, sizeSource })
  }

  async function executeImageJob(node: WorkflowNode, config: ApiConfig, job: Omit<PendingImage, 'mode'>,
    input?: { prompt: string; referenceImageUrls: string[]; sizeSource?: string }) {
    const nodeId = node.id
    if (imageRuns.current.has(nodeId)) return
    if (input ? node.data.imagePending : !job.requestId || node.data.imagePending?.requestId !== job.requestId) return
    const project = generationProjectRef.current
    const controller = new AbortController()
    imageRuns.current.set(nodeId, controller)
    const current = () => !controller.signal.aborted && project === generationProjectRef.current
    const { model, imageSize, prompt, createdAt, recipe } = job
    let outputSize = job.size
    let pending = node.data.imagePending
    const configForNode = { ...config, model, imageSize, size: outputSize }
    setIsGenerating(true)
    updateNodeData(nodeId, { status: 'generating', error: undefined, ...(input && { model, imageSize, size: outputSize }) })
    try {
      const reference = input?.sizeSource ? await readReferenceDimensions(input.sizeSource) : job.exact
      if (!current()) return
      if (reference) {
        outputSize = `${reference.width}x${reference.height}`
        if (input) configForNode.size = referenceRequestSize(configForNode, reference.width, reference.height)
      }
      // Checkpoint only non-secret metadata. Absence of a receipt means the submit outcome is unknown.
      if (input && config.mode !== 'mock') {
        pending = { ...job, mode: config.mode, size: outputSize, exact: reference }
        updateNodeData(nodeId, { imagePending: pending })
      }
      const tracking: TaskTracking | undefined = pending && {
        signal: controller.signal, resume: input ? undefined : pending,
        accepted(requestId) {
          if (!current() || !pending) return
          pending = { ...pending, requestId }
          updateNodeData(nodeId, { imagePending: pending })
        },
      }
      const generatedUrl = await requestGeneratedImage(input?.prompt ?? '', configForNode, input?.referenceImageUrls ?? [], undefined, node.data.transparentBackground, tracking)
      if (!current()) return
      const imageUrl = reference ? await fitImageToExactSize(generatedUrl, reference.width, reference.height, 'cover') : generatedUrl
      if (!current()) return
      updateNodeData(nodeId, {
        imageUrl, status: 'done', error: undefined, imagePending: undefined, ...(input && { model, imageSize, size: outputSize }),
      })
      setHistory(history => [
        { id: nodeId, prompt, model, size: outputSize, createdAt, imageUrl, status: '成功', recipe },
        ...includeCurrentResults(history, [node]),
      ])
      const count = input?.referenceImageUrls.length ?? 0
      const references = count > 1 ? `，已按 Image 1–${count} 顺序读取参考图` : ''
      setToast(!input ? '已取回原任务的图像。'
        : `已在图像框内生成 ${outputSize} ${config.mode === 'mock' ? '模拟图' : '图像'}${references}。`)
    } catch (error) {
      if (!current()) return
      const message = error instanceof Error ? error.message : '生成失败'
      if (pending && taskMayBePending(error, pending)) {
        const warning = pendingTaskMessage(pending)
        updateNodeData(nodeId, { status: 'error', error: warning + (message === 'Failed to fetch' ? '' : ' ' + message), imagePending: pending })
        setToast(warning)
        return
      }
      updateNodeData(nodeId, { status: 'error', error: message, imagePending: undefined })
      setHistory(history => [{ id: nodeId, prompt, model, size: outputSize, createdAt, status: '失败' }, ...history])
      setToast(message)
    } finally {
      if (imageRuns.current.get(nodeId) === controller) imageRuns.current.delete(nodeId)
      if (project === generationProjectRef.current && !imageRuns.current.size) setIsGenerating(false)
    }
  }

  function resumeImage(nodeId: string) {
    const node = nodes.find(item => item.id === nodeId)
    const job = node?.data.imagePending
    if (!node || !job?.requestId || (job.mode !== 'apimart' && job.mode !== 'fal')) return
    const config = nodeImageConfig(apiConfig, { kind: 'image', imageProvider: job.mode, model: job.model, imageSize: job.imageSize })
    return executeImageJob(node, config, job)
  }

  function dismissImage(nodeId: string) {
    const node = nodes.find(item => item.id === nodeId)
    if (!node?.data.imagePending || imageRuns.current.has(nodeId)) return
    if (!window.confirm('停止跟踪不会取消服务商的任务。再次运行可能重复扣费，确定已核对并解除锁定？')) return
    updateNodeData(nodeId, { status: node.data.imageUrl ? 'done' : 'idle', imagePending: undefined, error: undefined })
  }

  async function executeVideoJob(node: WorkflowNode, initial: SeedanceJob, inputs?: SeedanceInputs) {
    const nodeId = node.id
    if (videoRuns.current.has(nodeId) || node.data.videoPending || (inputs && node.data.seedancePending)) return
    const config = apiMartLayerAccess()
    if (!config.apiKey.trim()) {
      updateNodeData(nodeId, { status: 'error', error: '请在顶部 API 设置中填写 API Mart 密钥。' })
      return
    }

    const project = generationProjectRef.current
    const controller = new AbortController()
    videoRuns.current.set(nodeId, controller)
    const current = () => !controller.signal.aborted && project === generationProjectRef.current
    let pending = initial
    updateNodeData(nodeId, { status: 'generating', error: undefined, seedancePending: pending,
      seedanceProgress: inputs ? '正在准备任务…' : '正在恢复任务…' })
    try {
      const result = await runSeedance(config, initial, inputs, controller.signal, accepted => {
        pending = accepted
        if (current()) updateNodeData(nodeId, { seedancePending: accepted })
      }, seedanceProgress => {
        if (current()) setNodes(items => items.map(item => item.id === nodeId
          ? { ...item, data: { ...item.data, seedanceProgress } } : item))
      })
      if (!current()) return
      const { job, url } = result
      const videoDurationSeconds = result.duration ?? job.duration
      updateNodeData(nodeId, {
        status: 'done', error: undefined, seedance: job, seedancePending: undefined, seedanceProgress: undefined,
        videoUrl: url, videoDurationSeconds, generationPrompt: job.prompt,
        ...(job.edit && { size: job.size, prompt: job.prompt }),
      })
      setHistory(records => [{
        id: nodeId, status: '成功', mediaType: 'video', videoUrl: url, videoDurationSeconds,
        recipe: job.recipe,
        prompt: job.prompt, size: job.size, model: 'seedance-2.5', createdAt: new Date().toLocaleString('zh-CN'), seedance: job,
      }, ...includeCurrentResults(records, [node])])
    } catch (error) {
      if (!current()) return
      const message = error instanceof Error ? error.message : '未能获取视频任务'
      const rejected = error instanceof SeedanceRejected
      updateNodeData(nodeId, {
        status: 'error', seedanceProgress: undefined, seedancePending: rejected ? undefined : pending,
        error: rejected ? message : message + '。可继续查询原任务，请勿重复提交。' + (pending.taskId ? ' 任务 ' + pending.taskId : ''),
      })
    } finally {
      if (videoRuns.current.get(nodeId) === controller) videoRuns.current.delete(nodeId)
    }
  }

  function resumeVideo(nodeId: string) {
    const node = nodes.find(item => item.id === nodeId)
    if (node?.data.videoPending?.requestId) return executeMartVideoJob(node, node.data.videoPending)
    if (node?.data.seedancePending) void executeVideoJob(node, node.data.seedancePending)
  }

  function dismissVideo(nodeId: string) {
    if (videoRuns.current.has(nodeId)) return
    if (!window.confirm('停止跟踪后，API Mart 已接收的任务仍可能继续运行和计费。确认停止跟踪？')) return
    const node = nodes.find(item => item.id === nodeId)
    updateNodeData(nodeId, { status: node?.data.videoUrl ? 'done' : 'idle', seedancePending: undefined, videoPending: undefined, error: undefined })
  }

  function openVideoEdit(nodeId: string, compare: boolean) {
    const node = nodes.find(item => item.id === nodeId)
    if (!node || node.data.status === 'generating' || node.data.seedancePending || node.data.videoPending) return
    const versions = versionsByNode.get(nodeId)
    const version = versions?.items[versions.viewedIndex]
    const job = version ? version.seedance : node.data.seedance
    const currentUrl = version?.url ?? node.data.videoUrl
    const sourceUrl = compare ? job?.edit?.sourceUrl : currentUrl
    if (!sourceUrl) return
    const player = document.querySelector<HTMLVideoElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"] video.node-video`)
    player?.pause()
    const { sourceWidth, sourceHeight } = node.data
    const size = player?.videoWidth && player.videoHeight ? player.videoWidth + 'x' + player.videoHeight
      : sourceWidth && sourceHeight ? sourceWidth + 'x' + sourceHeight : version?.size ?? node.data.size ?? 'auto'
    setVideoEditSession({
      nodeId, sourceUrl, size, duration: version?.videoDurationSeconds ?? node.data.videoDurationSeconds ?? 0,
      ...(compare && job?.edit && {
        resultUrl: currentUrl,
        initial: { edit: job.edit, prompt: job.prompt, referenceImageUrls: job.referenceImageUrls ?? [],
          resolution: job.resolution, draft: job.draft },
      }),
    })
  }

  function submitVideoEdit(request: SeedanceEditRequest) {
    const session = videoEditSession
    if (!session) return
    const source = nodes.find(node => node.id === session.nodeId)
    if (!source || videoRuns.current.has(source.id)) return
    if (!apiMartLayerAccess().apiKey.trim()) {
      openApiSettings('generation', 'apimart')
      return
    }
    const job: SeedanceJob = {
      ...request, resolution: request.draft ? '480p' : request.resolution, size: session.size,
      duration: session.duration, clientRequestId: assistantId(), createdAt: new Date().toISOString(),
    }
    const inputs = { prompt: job.prompt, referenceImageUrls: job.referenceImageUrls }
    setVideoEditSession(null)
    if (session.initial) {
      void executeVideoJob(source, job, inputs)
      return
    }
    const origin = getAbsoluteNodePosition(source, nodes)
    const position = { x: origin.x + getWorkflowNodeSize(source).width + 220, y: origin.y }
    const output: WorkflowNode = {
      id: id('video-edit'), type: 'workflow', position, selected: true,
      data: {
        kind: 'video', status: 'idle', title: '片段修改', model: 'seedance-2.5', size: job.size,
        seedanceEditNode: true, seedance: job, prompt: job.prompt, createdAt: new Date().toLocaleString('zh-CN'),
      },
    }
    output.position = findFreeWorkflowNodePosition(position, getWorkflowNodeSize(output), nodes, 'right')
    setNodes(items => [...items.map(item => item.selected ? { ...item, selected: false } : item), output])
    setEdges(items => [...items, {
      id: id('edge'), source: source.id, sourceHandle: 'output', target: output.id, targetHandle: videoInputHandlePrefix + '1',
    }])
    setSelectedNodeId(output.id)
    void executeVideoJob(output, job, inputs)
    // The new card has no React Flow measurements yet. Frame both cards using
    // their known bounds so the result doesn't start off the right edge.
    const bounds = document.querySelector('.flow-shell')?.getBoundingClientRect()
    if (flowInstance && bounds) {
      const width = getWorkflowNodeSize(output).width
      const pixels = parseImageSize(job.size)
      const height = Math.max(getWorkflowNodeSize(source).height, (width - 24) * pixels.height / pixels.width + 150)
      const frame = { x: origin.x, y: origin.y - 60, width: output.position.x + width - origin.x, height: height + 120 }
      const viewport = getViewportForBounds(frame, bounds.width, bounds.height, .12, 1, .18)
      void flowInstance.setViewport(viewport, { duration: 200 })
    }
  }

  function submitVideoFinal(resolution: '1080p' | '4k') {
    if (!videoFinal?.job.draft || !videoFinal.job.taskId) return
    const node = nodes.find(item => item.id === videoFinal.id)
    if (!node) return
    const { job } = videoFinal
    setVideoFinal(null)
    void executeVideoJob(node, {
      ...job, taskId: undefined, clientRequestId: assistantId(), createdAt: new Date().toISOString(),
      draftTaskId: job.taskId, draft: false, resolution,
      recipe: job.recipe && { ...job.recipe, id: assistantId(), videoResolution: resolution, seedanceDraft: false },
    }, { prompt: '' })
  }

  const pendingVideoIds = nodes.flatMap(node => {
    const job = node.data.seedancePending
    return job ? [job.clientRequestId + '/' + (job.taskId ?? '')] : []
  }).join(',')
  const snapshotVideos = useEffectEvent(() => {
    if (!pendingVideoIds) {
      try { sessionStorage.removeItem(videoRecoveryKey) } catch { /* unavailable */ }
      return
    }
    const project = {
      version: 3, assistantProjectId, projectName, nodes: nodes.map(cleanNode), edges: edges.map(cleanEdge), history,
    }
    try {
      sessionStorage.setItem(videoRecoveryKey, JSON.stringify(project))
    } catch {
      // Older projects sometimes embed large data URLs. Prioritize retaining the paid tasks.
      const pending = project.nodes.filter(node => node.data.seedancePending)
      const ids = new Set(pending.map(node => node.id))
      const compact = pending.map(node => ({
        ...node, parentId: undefined, extent: undefined, position: getAbsoluteNodePosition(node, nodes),
      }))
      try {
        sessionStorage.setItem(videoRecoveryKey, JSON.stringify({
          ...project, nodes: compact, edges: [], history: history.filter(item => ids.has(item.id)),
        }))
      } catch {
        try { sessionStorage.removeItem(videoRecoveryKey) } catch { /* unavailable */ }
      }
    }
  })
  useEffect(() => {
    snapshotVideos()
    if (!pendingVideoIds) return
    const save = () => snapshotVideos()
    window.addEventListener('pagehide', save)
    return () => window.removeEventListener('pagehide', save)
  }, [pendingVideoIds])

  // Resume only this tab's own interrupted requests. Imported projects offer
  // a manual lookup so that opening a file never starts a network request here.
  const restoreVideoQueries = useEffectEvent(() => {
    for (const node of videoRecovery?.nodes ?? []) {
      if (node.data.seedancePending) resumeVideo(node.id)
    }
  })
  useEffect(() => { if (drafts.ready) restoreVideoQueries() }, [drafts.ready])

  async function generateVideoInNode(nodeId: string, onMissingPrompt = setToast) {
    const node = nodes.find((item) => item.id === nodeId)
    if (!node || node.data.kind !== 'video' || node.data.status === 'generating' || node.data.seedancePending) return
    if (node.data.videoPending) { setToast(pendingTaskMessage(node.data.videoPending)); return }

    const incomingSources = edges
      .filter((edge) => edge.target === nodeId)
      .map((edge, edgeOrder) => ({
        edge,
        edgeOrder,
        sourceNode: nodes.find((item) => item.id === edge.source),
      }))
      .filter(
        (item): item is { edge: Edge; edgeOrder: number; sourceNode: WorkflowNode } => Boolean(item.sourceNode),
      )
    const referenceImageSources = incomingSources
      .filter(
        ({ edge, sourceNode }) =>
          Boolean(sourceNode.data.imageUrl) &&
          (isImageInputHandle(edge.targetHandle) || (!edge.targetHandle && sourceNode.data.kind !== 'prompt')),
      )
      .sort((left, right) => {
        const leftIndex = imageInputHandleIndex(left.edge.targetHandle)
        const rightIndex = imageInputHandleIndex(right.edge.targetHandle)
        if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) return leftIndex - rightIndex
        if (leftIndex !== null && rightIndex === null) return -1
        if (leftIndex === null && rightIndex !== null) return 1
        return left.edgeOrder - right.edgeOrder
      })
    const referenceImageUrls = referenceImageSources.map(({ sourceNode }) => sourceNode.data.imageUrl as string)
    const referenceVideoSources = incomingSources
      .filter(
        ({ edge, sourceNode }) =>
          Boolean(sourceNode.data.videoUrl) &&
          (isVideoInputHandle(edge.targetHandle) || sourceNode.data.kind === 'video-reference'),
      )
      .sort((left, right) => {
        const leftIndex = videoInputHandleIndex(left.edge.targetHandle)
        const rightIndex = videoInputHandleIndex(right.edge.targetHandle)
        if (leftIndex !== null && rightIndex !== null && leftIndex !== rightIndex) return leftIndex - rightIndex
        if (leftIndex !== null && rightIndex === null) return -1
        if (leftIndex === null && rightIndex !== null) return 1
        return left.edgeOrder - right.edgeOrder
      })
    const referenceVideoUrls = referenceVideoSources.map(({ sourceNode }) => sourceNode.data.videoUrl as string)
    const trimmed = generationPromptText(node.data)
    const videoModel = findApiMartVideoModel(node.data.model || apiConfig.videoModel)
    const isHappyWan = videoModel.id === 'happywan-prime'

    if (!trimmed && !(isHappyWan && (referenceImageUrls.length || referenceVideoUrls.length))) {
      onMissingPrompt(isHappyWan ? '请填写提示词，或连接至少一个参考素材。' : '请填写视频生成提示词。')
      return
    }

    if (apiConfig.mode !== 'apimart') {
      updateNodeData(nodeId, { status: 'error', error: '请在 API 设置中选择“API Mart 图像 / 视频”并填写 API Key。' })
      return
    }

    const requirements = node.data.referenceRequirements
    if (requirements && (referenceImageUrls.length < requirements.images || referenceVideoUrls.length < requirements.videos)) {
      const message = `此视频节点至少需要 ${requirements.images} 张参考图和 ${requirements.videos} 个参考视频，请连接所需素材后再生成。`
      updateNodeData(nodeId, { status: 'error', error: message })
      setToast(message)
      return
    }

    const outputSize = videoCanvasSize(videoModel.id, node.data.size || apiConfig.size || defaultApiConfig.size)
    const videoResolution = node.data.videoResolution && videoModel.resolutions.includes(node.data.videoResolution)
      ? node.data.videoResolution
      : videoModel.defaultResolution
    const requestedVideoDuration = Number(node.data.videoDuration)
    const videoDuration = Number.isFinite(requestedVideoDuration)
      ? Math.min(videoModel.maxDuration, Math.max(videoModel.minDuration, Math.round(requestedVideoDuration)))
      : videoModel.defaultDuration
    if (referenceImageUrls.length > videoModel.maxReferenceImages) {
      updateNodeData(nodeId, { status: 'error', error: `${videoModel.label} 最多支持 ${videoModel.maxReferenceImages} 张参考图。` })
      return
    }
    if (referenceVideoUrls.length > videoModel.maxReferenceVideos) {
      updateNodeData(nodeId, {
        status: 'error',
        error: `${videoModel.label} 最多支持 ${videoModel.maxReferenceVideos} 个参考视频。`,
      })
      return
    }
    const referenceVideoDuration = referenceVideoSources.reduce(
      (total, { sourceNode }) => total + (sourceNode.data.videoDurationSeconds || 0),
      0,
    )
    if (isHappyWan && referenceVideoSources.some(({ sourceNode }) => sourceNode.data.videoDurationSeconds !== undefined && sourceNode.data.videoDurationSeconds < 2)) {
      updateNodeData(nodeId, { status: 'error', error: 'HappyWan Prime 的每段参考视频至少需要 2 秒。' })
      return
    }
    const maxReferenceDuration = videoModel.maxDuration
    if (referenceVideoDuration > maxReferenceDuration + 0.05) {
      updateNodeData(nodeId, {
        status: 'error',
        error: `${videoModel.label} 的参考视频总时长不能超过 ${maxReferenceDuration} 秒。`,
      })
      return
    }
    let compiledPrompt = trimmed
    try {
      compiledPrompt = compilePromptMentions(
        trimmed,
        node.data.promptMentions || [],
        referenceImageSources.map(({ sourceNode }) => sourceNode.id),
        referenceVideoSources.map(({ sourceNode }) => sourceNode.id),
        isHappyWan ? (kind, index) => `${kind === 'image' ? '图' : '视频'}${index}` : undefined,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '提示词引用校验失败'
      updateNodeData(nodeId, { status: 'error', error: message })
      setToast(message)
      return
    }
    const orderedPrompt = isHappyWan ? compiledPrompt : promptWithReferenceVideoOrder(
      promptWithReferenceImageOrder(compiledPrompt, referenceImageUrls.length), referenceVideoUrls.length,
    )
    const draft = videoModel.id === 'seedance-2.5' && !!node.data.seedanceDraft
    const recipe = videoGenerationRecipe(node, videoResolution, videoDuration, referenceImageSources, referenceVideoSources, versionsByNode, draft)
    if (videoModel.id === 'seedance-2.5') {
      if (node.data.seedancePending || node.data.seedanceEditNode) return
      await executeVideoJob(node, {
        clientRequestId: assistantId(), createdAt: new Date().toISOString(), draft, recipe,
        resolution: draft ? '480p' : videoResolution as SeedanceResolution,
        prompt: trimmed, size: outputSize, duration: videoDuration,
      }, { prompt: orderedPrompt, referenceImageUrls, referenceVideoUrls })
      return
    }
    return executeMartVideoJob(node, {
      mode: 'apimart', mediaType: 'video', model: videoModel.id, prompt: trimmed, size: outputSize,
      createdAt: new Date().toLocaleString('zh-CN'), videoResolution, videoDuration, recipe,
    }, { prompt: orderedPrompt, referenceImageUrls, referenceVideoUrls })
  }

  async function executeMartVideoJob(node: WorkflowNode, initial: PendingVideo,
    input?: { prompt: string; referenceImageUrls: string[]; referenceVideoUrls: string[] }) {
    const nodeId = node.id
    if (videoRuns.current.has(nodeId) || node.data.seedancePending || initial.model === 'seedance-2.5') return
    if (input ? node.data.videoPending : !initial.requestId || node.data.videoPending?.requestId !== initial.requestId) return
    const project = generationProjectRef.current
    const { model, videoDuration, videoResolution, size, prompt, createdAt, recipe } = initial
    const config = { ...apiConfig, ...(!input && apiMartLayerAccess()), mode: 'apimart' as const,
      videoModel: model, size, videoResolution, videoDuration }
    const controller = new AbortController()
    videoRuns.current.set(nodeId, controller)
    const current = () => !controller.signal.aborted && project === generationProjectRef.current
    let pending = initial
    const settings = input ? { model, size, videoResolution, videoDuration } : {}
    setIsGenerating(true)
    updateNodeData(nodeId, { ...settings, status: 'generating', error: undefined, videoPending: pending })
    try {
      const videoUrl = await requestGeneratedVideo(input?.prompt ?? '', config,
        input?.referenceImageUrls ?? [], input?.referenceVideoUrls ?? [], {
          signal: controller.signal, resume: input ? undefined : initial,
          accepted(requestId) {
            if (!current()) return
            pending = { ...initial, requestId }
            updateNodeData(nodeId, { videoPending: pending })
          },
        })
      if (!current()) return
      updateNodeData(nodeId, {
        ...settings, videoUrl, seedance: undefined, videoPending: undefined, status: 'done', error: undefined,
        videoDurationSeconds: videoDuration,
      })
      setHistory(history => [
        { id: nodeId, prompt, model, size, createdAt, mediaType: 'video', videoUrl, recipe,
          videoDurationSeconds: videoDuration, status: '成功' },
        ...includeCurrentResults(history, [node]),
      ])
      const images = input?.referenceImageUrls.length ?? 0
      const videos = input?.referenceVideoUrls.length ?? 0
      const refs = (images ? `，已读取 ${images} 张参考图` : '') + (videos ? `，已读取 ${videos} 个参考视频` : '')
      setToast(input ? `已使用 ${findApiMartVideoModel(model).label} 生成 ${videoDuration} 秒·${videoResolution} 视频${refs}。` : '已取回原任务的视频。')
    } catch (error) {
      if (!current()) return
      const message = error instanceof Error ? error.message : '视频生成失败'
      if (taskMayBePending(error, pending)) {
        const warning = pendingTaskMessage(pending)
        updateNodeData(nodeId, { status: 'error', error: warning + (message === 'Failed to fetch' ? '' : ' ' + message), videoPending: pending })
        setToast(warning)
        return
      }
      updateNodeData(nodeId, { status: 'error', error: message, videoPending: undefined })
      setHistory(history => [{ id: nodeId, prompt, model, size, createdAt, mediaType: 'video', status: '失败' }, ...history])
      setToast(message)
    } finally {
      if (videoRuns.current.get(nodeId) === controller) videoRuns.current.delete(nodeId)
      if (project === generationProjectRef.current) setIsGenerating(false)
    }
  }

  async function executeElementEditGeneration(
    node: WorkflowNode,
    sourceImageUrl: string,
    operations: ElementEditOperation[],
    configForNode: ApiConfig,
  ) {
    const nodeId = node.id
    const validOperations = operations.filter((operation) => operation.maskUrl && operation.prompt.trim())
    if (!validOperations.length) {
      updateNodeData(nodeId, { status: 'error', error: '没有可执行的局部标记，请重新打开元素编辑。' })
      return
    }

    const requestSize = configForNode.size
    const outputSize = node.data.size || requestSize
    const createdAt = new Date().toLocaleString('zh-CN')
    const summaryPrompt = validOperations.map((operation) => `${operation.label}：${operation.prompt.trim()}`).join('\n')

    setIsGenerating(true)
    updateNodeData(nodeId, {
      status: 'generating',
      error: undefined,
      prompt: summaryPrompt,
      elementEditOperations: validOperations,
      elementEditRequestSize: requestSize,
      model: configForNode.model,
      size: outputSize,
    })

    try {
      let workingImageUrl = sourceImageUrl
      for (let index = 0; index < validOperations.length; index += 1) {
        const operation = validOperations[index]
        const referenceImageUrl = await imageAsDataUrl(workingImageUrl)
        if (configForNode.mode === 'openai' || (configForNode.mode === 'fal' && configForNode.model === nanoBanana3Model.id)) {
          const edited = await editMaskedElement(referenceImageUrl, await imageAsDataUrl(operation.maskUrl),
            async (imageUrl, maskUrl, size, transparent) => {
              const generated = await requestGeneratedImage(operation.prompt.trim(), { ...configForNode, size }, [imageUrl], maskUrl, transparent)
              return imageAsDataUrl(generated)
            }, { provider: configForNode.mode, model: configForNode.model })
          workingImageUrl = await cacheCanvasImage(edited).catch(() => edited)
          continue
        }
        const coloredMaskUrl = await recolorRepaintMask(operation.maskUrl, 'blue')
        const stepPrompt = repaintPromptWithColor(
          `${operation.label}附近的局部修改：${operation.prompt.trim()}。只处理蓝色蒙版覆盖范围，保持其它区域的内容、构图、光影和细节不变。`,
          'blue',
        )
        const generatedImageUrl = await requestGeneratedImage(stepPrompt, configForNode, [referenceImageUrl, coloredMaskUrl])
        workingImageUrl = await compositeRepaintResult(workingImageUrl, generatedImageUrl, coloredMaskUrl)
      }

      updateNodeData(nodeId, {
        imageUrl: workingImageUrl,
        status: 'done',
        error: undefined,
        prompt: summaryPrompt,
        elementEditOperations: validOperations,
        elementEditRequestSize: requestSize,
        model: configForNode.model,
        size: outputSize,
      })
      setHistory((current) => [
        {
          id: nodeId,
          prompt: summaryPrompt,
          model: configForNode.model,
          size: outputSize,
          createdAt,
          imageUrl: workingImageUrl,
          status: '成功',
        },
        ...current,
      ])
      setToast(
        configForNode.mode === 'mock'
          ? `已按 ${validOperations.length} 处局部描述生成模拟结果，结果已写入新图片节点。`
          : `已按 ${validOperations.length} 处局部描述完成元素编辑，结果已写入新图片节点。`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '元素编辑生成失败'
      updateNodeData(nodeId, { status: 'error', error: message })
      setHistory((current) => [
        {
          id: nodeId,
          prompt: summaryPrompt,
          model: configForNode.model,
          size: outputSize,
          createdAt,
          status: '失败',
        },
        ...current,
      ])
      setToast(message)
    } finally {
      setIsGenerating(false)
    }
  }

  function changeElementEditProvider(value: string) {
    if (!isApiMode(value)) return
    setElementEditSession(session => {
      if (!session) return session
      const models = referenceEditModels(value)
      const selected = imageModelForProvider(session.modelId, value)
      const modelId = models.find(model => model.id === selected)?.id ?? models[0]?.id ?? ''
      return { ...session, provider: value, modelId }
    })
  }

  async function submitElementEdit(result: ElementEditResult) {
    const session = elementEditSession
    if (!session) return
    const sourceNode = nodes.find((item) => item.id === session.nodeId)
    const sourceImageUrl = session.sourceImageUrl || sourceNode?.data.imageUrl
    if (!sourceNode || !sourceImageUrl) throw new Error('原图已不在画布中，请重新打开元素编辑。')
    const { provider, modelId } = session
    if (!referenceEditModels(provider).some(model => model.id === modelId)) throw new Error('请选择该 API 支持的生图模型。')
    const config = nodeImageConfig(provider === 'mock' ? defaultApiConfig : apiConfig, {
      kind: 'image', imageProvider: imageProviderForMode(provider), model: modelId, imageSize: sourceNode.data.imageSize,
    })
    if (provider === 'openai' && !openAIReady) throw new Error('请先在顶部 API 设置中填写 OpenAI API Key。')
    if (provider === 'apimart' && !config.apiKey.trim()) throw new Error('请先在顶部 API 设置中填写 API Mart Key。')
    if (provider === 'fal' && !falConfigReady(falConfig)) throw new Error('请先在顶部 API 设置的 fal 专项服务中配置可用密钥。')

    const sourceWidth = Math.max(1, Math.round(result.sourceWidth))
    const sourceHeight = Math.max(1, Math.round(result.sourceHeight))
    const outputSize = `${sourceWidth}x${sourceHeight}`
    const requestSize = nearestAspectRatioOption(sourceWidth, sourceHeight).size
    const resultNodeId = id('element-edit-result')
    const createdAt = new Date().toLocaleString('zh-CN')
    const sourcePosition = getAbsoluteNodePosition(sourceNode, nodes)
    const position = {
      x: sourcePosition.x + Math.max(410, getWorkflowNodeSize(sourceNode).width + 80),
      y: sourcePosition.y + 36,
    }
    const resultNode: WorkflowNode = {
      id: resultNodeId,
      type: 'workflow',
      position,
      data: {
        kind: 'image',
        title: '元素编辑结果',
        imageProvider: imageProviderForMode(config.mode),
        prompt: result.prompt,
        sourceImageUrl: session.sourceUrl || sourceImageUrl,
        maskUrl: result.maskUrl,
        elementEditOperations: result.operations,
        elementEditRequestSize: requestSize,
        sourceWidth,
        sourceHeight,
        status: 'generating',
        model: config.model,
        imageSize: config.imageSize,
        lightDirection: { ...defaultLightDirection },
        size: outputSize,
        createdAt,
      },
    }

    setNodes((current) => [...current.map((item) => ({ ...item, selected: false })), { ...resultNode, selected: true }])
    setEdges((current) => normalizeImageInputEdges([
      ...current,
      {
        id: id('edge'),
        source: sourceNode.id,
        sourceHandle: 'output',
        target: resultNodeId,
        targetHandle: `${imageInputHandlePrefix}1`,
      },
    ], [...nodes, resultNode]))
    setSelectedNodeId(resultNodeId)
    setElementEditSession(null)
    markDirty()
    setToast(`已创建并连接结果图片节点，正在处理 ${result.operations.length} 处局部描述…`)
    window.setTimeout(() => {
      void flowInstance?.fitView({
        nodes: [{ id: sourceNode.id }, { id: resultNodeId }],
        padding: 0.2,
        maxZoom: 0.92,
        duration: 180,
      })
    }, 0)
    void executeElementEditGeneration(resultNode, sourceImageUrl, result.operations, { ...config, size: requestSize })
  }

  async function executeMultiAngleGeneration(
    node: WorkflowNode,
    sourceImageUrl: string,
    result: MultiAngleResult,
  ) {
    const nodeId = node.id
    const outputSize = `${result.sourceWidth}x${result.sourceHeight}`
    const requestSize = nearestAspectRatioOption(result.sourceWidth, result.sourceHeight).size
    const configForNode = { ...nodeImageConfig(apiConfig, node.data), size: requestSize }
    const createdAt = new Date().toLocaleString('zh-CN')

    setIsGenerating(true)
    updateNodeData(nodeId, {
      status: 'generating',
      error: undefined,
      prompt: result.prompt,
      generationPrompt: result.prompt,
      multiAngleSettings: result,
      sourceWidth: result.sourceWidth,
      sourceHeight: result.sourceHeight,
      size: outputSize,
    })

    try {
      const generatedImageUrl = await requestGeneratedImage(result.prompt, configForNode, [sourceImageUrl])
      const imageUrl = await fitImageToExactSize(generatedImageUrl, result.sourceWidth, result.sourceHeight)
      updateNodeData(nodeId, {
        imageUrl,
        status: 'done',
        error: undefined,
        prompt: result.prompt,
        generationPrompt: result.prompt,
        multiAngleSettings: result,
        model: configForNode.model,
        imageSize: configForNode.imageSize,
        sourceWidth: result.sourceWidth,
        sourceHeight: result.sourceHeight,
        size: outputSize,
      })
      setHistory((current) => [
        {
          id: nodeId,
          prompt: result.prompt,
          model: configForNode.model,
          size: outputSize,
          createdAt,
          imageUrl,
          status: '成功',
        },
        ...current,
      ])
      setToast(
        configForNode.mode === 'mock'
          ? `已生成“${result.presetLabel}”模拟结果，并保持 ${result.sourceWidth} × ${result.sourceHeight}px。`
          : `“${result.presetLabel}”生成完成，并保持 ${result.sourceWidth} × ${result.sourceHeight}px。`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : '多角度画面生成失败'
      updateNodeData(nodeId, { status: 'error', error: message })
      setHistory((current) => [
        {
          id: nodeId,
          prompt: result.prompt,
          model: configForNode.model,
          size: outputSize,
          createdAt,
          status: '失败',
        },
        ...current,
      ])
      setToast(message)
    } finally {
      setIsGenerating(false)
    }
  }

  async function submitMultiAngle(result: MultiAngleResult) {
    const session = multiAngleSession
    if (!session) return
    const sourceNode = nodes.find((item) => item.id === session.nodeId)
    if (!sourceNode || !session.sourceImageUrl) throw new Error('原图已不在画布中，请重新打开多角度编辑器。')

    const outputSize = `${result.sourceWidth}x${result.sourceHeight}`
    const config = nodeImageConfig(apiConfig, sourceNode.data)
    const providerModels = providerImageModels(config.mode)
    const chosenModel = (providerModels ?? imageGenerationModelOptions).find(model => model.id === result.modelId)
    if (!chosenModel) throw new Error('所选生图模型已不可用，请重新选择。')
    const imageModel = providerModels?.find(model => model.id === chosenModel.id)
    const selectedModel = imageModel?.id || chosenModel.id
    const imageSize = imageModel
      ? (sourceNode.data.imageSize && imageModel.resolutions.includes(sourceNode.data.imageSize)
          ? sourceNode.data.imageSize
          : imageModel.defaultResolution)
      : config.imageSize
    const resultNodeId = id('multi-angle-result')
    const resultNode: WorkflowNode = {
      id: resultNodeId,
      type: 'workflow',
      position: findImageResultPosition(sourceNode, nodes, { width: result.sourceWidth, height: result.sourceHeight }, 500, 20),
      selected: true,
      data: {
        kind: 'image',
        title: '多角度结果',
        imageProvider: imageProviderForMode(config.mode),
        prompt: result.prompt,
        generationPrompt: result.prompt,
        sourceImageUrl: session.sourceUrl || session.sourceImageUrl,
        multiAngleSettings: result,
        sourceWidth: result.sourceWidth,
        sourceHeight: result.sourceHeight,
        status: 'generating',
        model: selectedModel,
        imageSize,
        lightDirection: { ...defaultLightDirection },
        size: outputSize,
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }

    setNodes((current) => [
      ...current.map((item) => ({ ...item, selected: false })),
      resultNode,
    ])
    setEdges((current) => normalizeImageInputEdges([
      ...current,
      {
        id: id('edge'),
        source: sourceNode.id,
        sourceHandle: 'output',
        target: resultNodeId,
        targetHandle: `${imageInputHandlePrefix}1`,
      },
    ], [...nodes, resultNode]))
    setSelectedNodeId(resultNodeId)
    setMultiAngleSession(null)
    markDirty()
    setToast(`已创建并连接“${result.presetLabel}”结果节点，正在使用 ${result.modelLabel} 生成…`)
    window.setTimeout(() => {
      void flowInstance?.fitView({
        nodes: [{ id: sourceNode.id }, { id: resultNodeId }],
        padding: 0.2,
        maxZoom: 0.92,
        duration: 180,
      })
    }, 0)
    void executeMultiAngleGeneration(resultNode, session.sourceImageUrl, result)
  }

  async function restoreOutpaints(owner?: WorkflowNode, existing?: WorkflowNode) {
    const project = generationProjectRef.current, sequence = ++outpaintOpening.current
    const saved = await readPendingOutpaints().catch(() => [] as PendingOutpaint[])
    if (project !== generationProjectRef.current || sequence !== outpaintOpening.current) return true
    const records = owner ? saved.filter(r => existing ? r.nodeId === existing.id : r.ownerId === owner.id).slice(0, 1) : saved
    if (!records.length) { refreshOutpaints(); return false }
    const added: WorkflowNode[] = [], links: Edge[] = [], owners = new Map<string, WorkflowNode>()
    const lastVersions: GenerationRecord[] = []
    for (const record of records) {
      const d = record.settings
      let source = owner || (record.ownerId && owners.get(record.ownerId))
      if (!source) {
        source = { id: id('ref'), type: 'workflow', position: { x: 0, y: added.length * 260 },
          data: { kind: 'reference', title: record.sourceName || '扩图原图', imageUrl: record.sourceUrl, status: 'done', createdAt: record.createdAt } }
        added.push(source)
        if (record.ownerId) owners.set(record.ownerId, source)
      }
      const size = outpaintTargetSize(record.source.width, record.source.height, d.insets)
      const nodeId = existing?.id || ([...nodes, ...added].some(n => n.id === record.nodeId) ? id('outpaint') : record.nodeId)
      const recovered: WorkflowNode = {
        id: nodeId, type: 'workflow', position: existing?.position || findImageResultPosition(source, [...nodes, ...added], size, 430),
        data: { ...existing?.data, kind: 'outpaint', title: 'AI 扩图', status: 'idle', error: '已找回任务，点击续查获取结果。',
          createdAt: record.createdAt, model: record.job.model, prompt: d.prompt, size: size.width + 'x' + size.height,
          imageUrl: existing?.data.imageUrl || record.lastImageUrl, sourceImageUrl: record.sourceUrl,
          sourceWidth: record.source.width, sourceHeight: record.source.height, outpaintProvider: record.job.provider,
          outpaintInsets: d.insets, outpaintPreset: d.preset, outpaintJob: record.job, outpaintCommittedInsets: record.committedInsets,
          outpaintSide: d.side, outpaintBaseImageUrl: d.side ? record.lastImageUrl : undefined },
      }
      added.push(recovered)
      if (record.lastImageUrl && record.lastVersion) lastVersions.push({ ...record.lastVersion, id: nodeId, imageUrl: record.lastImageUrl, status: '成功' })
      if (!existing) links.push({ id: id('edge'), source: source.id, sourceHandle: 'output', target: nodeId, targetHandle: 'image' })
    }
    setNodes(current => [...current.filter(n => n.id !== existing?.id), ...added])
    setHistory(current => [...lastVersions.filter(v => !current.some(r => r.id === v.id && r.imageUrl === v.imageUrl)), ...current])
    setEdges(current => [...current, ...links])
    setSelectedNodeId(added[added.length - 1].id)
    markDirty()
    if (!owner) requestAnimationFrame(() => void flowInstance?.fitView({ padding: .15, maxZoom: 1, duration: 180 }))
    return true
  }

  async function openOutpaint(nodeId: string, viewedUrl?: string) {
    const node = nodes.find(item => item.id === nodeId)
    if (!node) return
    const isResult = node.data.kind === 'outpaint'
    const linked = edges.filter(edge => isResult ? edge.target === nodeId : edge.source === nodeId)
      .map(edge => nodes.find(item => item.id === (isResult ? edge.source : edge.target)))
    const owner = isResult ? linked.find(item => item?.data.kind !== 'prompt') : node
    const outputs = linked.filter(item => item?.data.kind === 'outpaint')
    const result = isResult ? node : outputs.find(item => item?.data.sourceImageUrl === viewedUrl) ?? outputs[0]
    if (result && activeOutpaints.current.has(result.id)) { setToast('扩图任务正在进行中。'); return }
    if (result && (result.data.outpaintJob || result.data.outpaintGeneratedUrl)) {
      setSelectedNodeId(result.id)
      void finishOutpaint(result)
      return
    }
    if (pendingOutpaints && owner && await restoreOutpaints(owner, result)) return
    const url = isResult ? node.data.sourceImageUrl || owner?.data.imageUrl : viewedUrl || node.data.imageUrl
    if (!url) { setToast('请先连接或上传需要扩展的原图。'); return }
    const sequence = ++outpaintOpening.current
    const project = generationProjectRef.current
    try {
      const image = await readOutpaintRaster(url)
      if (project !== generationProjectRef.current || sequence !== outpaintOpening.current) return
      const source = rasterSize(image)
      const saved = result?.data
      const sameSource = url === saved?.sourceImageUrl && source.width === saved.sourceWidth && source.height === saved.sourceHeight
      const savedInsets = url === saved?.sourceImageUrl ? restoreInsets(saved.outpaintInsets, { width: saved.sourceWidth || 0, height: saved.sourceHeight || 0 }, source) : undefined
      const storedProvider = saved?.outpaintProvider
      const provider = storedProvider && (storedProvider === apiConfig.mode || storedProvider === 'apimart' || storedProvider === 'fal' || storedProvider === 'openai')
        ? storedProvider : (owner?.data.imageProvider || apiConfig.mode)
      const native = provider !== 'mock'
      const initial: OutpaintSettings = {
        provider, model: native ? (saved?.model === 'gpt-image-2.6-sunburst' ? saved.model : flareModel) : apiConfig.model,
        insets: savedInsets || defaultOutpaintInsets(source.width, source.height),
        preset: savedInsets ? saved?.outpaintPreset || 'free' : 'free', prompt: saved?.prompt || '',
      }
      setOutpaintSession({ ownerId: owner?.id || nodeId, resultId: result?.id, sourceUrl: url, previewUrl: image.src, source, initial,
        previous: sameSource && saved.imageUrl && saved.outpaintCommittedInsets
          ? { url: saved.imageUrl, insets: saved.outpaintCommittedInsets } : undefined })
    } catch (error) {
      if (project === generationProjectRef.current) setToast(error instanceof Error ? error.message : '无法读取扩图原图。')
    }
  }

  function outpaintConfig(provider: OutpaintProvider, model: string) {
    return provider !== 'mock'
      ? nodeImageConfig(apiConfig, { kind: 'image', imageProvider: provider, model })
      : defaultApiConfig
  }

  function runOutpaintFromStudio(settings: OutpaintSettings): string | undefined {
    const session = outpaintSession
    if (!session || startedOutpaintSession.current === session) return
    const owner = nodes.find(node => node.id === session.ownerId)
    const existing = session.resultId ? nodes.find(node => node.id === session.resultId) : undefined
    if (!owner || (session.resultId && !existing)) return '画布节点已移除，请重新选择原图。'
    const config = outpaintConfig(settings.provider, settings.model)
    if (settings.provider !== config.mode) return '生成服务已切换，请重新打开扩图。'
    if (config.mode === 'fal' && !falConfigReady(falConfig)) return '请先在顶部 API 设置的 fal 专项服务中配置密钥。'
    if (config.mode === 'openai' && !openAIReady) return '请先在顶部 API 设置中填写 OpenAI API Key。'
    if (config.mode === 'apimart' && !config.apiKey.trim()) return '请先在顶部 API 设置中配置所选服务的密钥。'
    const invalid = geometryError(session.source, settings.insets)
    if (invalid) return invalid
    if (settings.side && (!session.previous || session.previous.url !== existing?.data.imageUrl)) return '当前输出版本已变更，请重新打开扩图。'
    const target = outpaintTargetSize(session.source.width, session.source.height, settings.insets)
    const nodeId = existing?.id || id('outpaint')
    if (activeOutpaints.current.has(nodeId) || existing?.data.outpaintJob || existing?.data.outpaintGeneratedUrl) return '请先取回当前任务。'
    startedOutpaintSession.current = session
    const patch: Partial<WorkflowNodeData> = {
      sourceImageUrl: session.sourceUrl, sourceWidth: session.source.width, sourceHeight: session.source.height,
      sourceName: owner.data.sourceName || owner.data.title,
      outpaintInsets: settings.insets, outpaintPreset: settings.preset, outpaintProvider: settings.provider,
      outpaintSide: settings.side, outpaintBaseImageUrl: settings.side ? session.previous?.url : undefined,
      outpaintCommittedInsets: session.previous?.insets,
      model: settings.model, prompt: settings.prompt, status: 'generating', error: undefined,
      ...(!existing?.data.imageUrl && { size: String(target.width) + 'x' + target.height }),
    }
    const result: WorkflowNode = existing ? { ...existing, data: { ...existing.data, ...patch } } : {
      id: nodeId, type: 'workflow', position: findImageResultPosition(owner, nodes, target, 420),
      data: { kind: 'outpaint', title: 'AI 扩图', status: 'generating', createdAt: new Date().toLocaleString('zh-CN'), ...patch },
    }
    if (existing) {
      setHistory(current => includeCurrentResults(current, [existing]))
      updateNodeData(existing.id, patch)
    } else {
      setNodes(current => [...current.map(node => ({ ...node, selected: false })), { ...result, selected: true }])
      setEdges(current => [...current, { id: id('edge'), source: owner.id, sourceHandle: 'output', target: nodeId, targetHandle: 'image' }])
    }
    setSelectedNodeId(nodeId)
    setOutpaintSession(null)
    markDirty()
    void finishOutpaint(result, session.previewUrl, owner.id)
  }

  async function finishOutpaint(node: WorkflowNode, previewUrl?: string, ownerId?: string) {
    if (activeOutpaints.current.has(node.id)) return
    const controller = new AbortController(), signal = controller.signal
    activeOutpaints.current.set(node.id, controller)
    const data = node.data
    let job = data.outpaintJob, generatedUrl = job ? undefined : data.outpaintGeneratedUrl
    let submitting = false
    try {
      if (!data.sourceImageUrl || !data.outpaintInsets) throw new Error('扩图缺少原图或范围。')
      const provider = job?.provider || data.outpaintProvider || apiConfig.mode
      const model = job?.model || data.model || flareModel
      const config = outpaintConfig(provider, model)
      const settings = { provider, model, side: job?.side || data.outpaintSide, prompt: data.prompt || '', insets: data.outpaintInsets, preset: data.outpaintPreset || 'free' }
      updateNodeData(node.id, { status: 'generating', error: undefined })
      const [source, previous] = await Promise.all([readOutpaintRaster(previewUrl || data.sourceImageUrl, signal),
        settings.side && data.outpaintBaseImageUrl ? readOutpaintRaster(data.outpaintBaseImageUrl, signal) : undefined])
      signal.throwIfAborted()
      const pixels = rasterSize(source)
      if (pixels.width !== data.sourceWidth || pixels.height !== data.sourceHeight) throw new Error('原图尺寸已改变，请重新设置扩图范围。')
      const invalid = geometryError(pixels, settings.insets)
      if (invalid) throw new Error(invalid)
      const target = outpaintTargetSize(pixels.width, pixels.height, settings.insets)
      const storedSize = String(target.width) + 'x' + target.height
      // An already generated image from a retired provider used a preset-aspect work frame.
      const previousFrame = generatedUrl && !job && !data.outpaintProvider
        ? parseImageSize(nearestAspectRatioOption(target.width, target.height).size) : undefined
      const frame = outpaintWorkFrame(target, previousFrame && previousFrame.width / previousFrame.height)
      const workConfig = { ...config, size: String(frame.width) + 'x' + frame.height }
      const prompt = outpaintPrompt(pixels, settings)
      if (!job && !generatedUrl) {
        const rect = protectedRect(pixels, settings.insets, settings.side)
        if (settings.side && (!previous || previous.naturalWidth !== target.width || previous.naturalHeight !== target.height)) throw new Error('请重新选择上一次扩图结果。')
        const inputs = outpaintInputs(previous || source, rect, settings.side, frame, provider === 'fal')
        submitting = true
        if (provider === 'apimart' || provider === 'fal') {
          const receipt = await submitOutpaint(workConfig, prompt, frame, inputs, signal)
          signal.throwIfAborted()
          if (receipt.requestId) {
            job = { requestId: receipt.requestId, provider, model, side: settings.side }
            updateNodeData(node.id, { outpaintJob: job })
            const versions = versionsByNode.get(node.id)
            const last = versions?.items[versions.outputIndex]
            await keepOutpaint({ job, nodeId: node.id, ownerId, source: pixels, sourceUrl: source.src,
              sourceName: data.sourceName, lastImageUrl: previous?.src || data.imageUrl,
              lastVersion: last && { prompt: last.prompt, model: last.model, size: last.size, createdAt: last.createdAt },
              committedInsets: data.outpaintCommittedInsets, settings, createdAt: data.createdAt })
              .then(refreshOutpaints).catch(() => {
                if (!signal.aborted) setToast('浏览器未能保存恢复记录，可保存项目以保留扩图任务号。')
              })
            signal.throwIfAborted()
          }
          generatedUrl = receipt.imageUrl
        } else if (provider === 'openai') {
          generatedUrl = await requestOpenAIImage({
            model: workConfig.model, prompt, size: workConfig.size, imageSize: workConfig.imageSize,
            workSize: { width: frame.width, height: frame.height }, referenceImageUrls: [inputs.referenceImageUrl],
            maskUrl: inputs.maskUrl, background: 'opaque',
          }, signal)
        } else {
          generatedUrl = await requestGeneratedImage(prompt, workConfig, [inputs.referenceImageUrl], inputs.maskUrl)
        }
        submitting = false
      }
      if (!generatedUrl && job) generatedUrl = await collectOutpaint(job, workConfig, signal)
      signal.throwIfAborted()
      if (!generatedUrl) throw new Error('服务未返回扩图结果。')
      updateNodeData(node.id, { outpaintGeneratedUrl: generatedUrl })
      const generated = await readOutpaintRaster(generatedUrl, signal)
      signal.throwIfAborted()
      const output = compositeOutpaint(source, generated, settings.insets, frame, settings.side, previous)
      const png = output.toDataURL('image/png')
      output.width = 0
      if (!png.startsWith('data:image/png;')) throw new Error('浏览器未能编码完整尺寸的 PNG。')
      const imageUrl = await cacheCanvasImage(png).catch(() => png)
      signal.throwIfAborted()
      const createdAt = new Date().toLocaleString('zh-CN')
      updateNodeData(node.id, { imageUrl, size: storedSize, generationPrompt: prompt, createdAt, model, status: 'done', error: undefined,
        outpaintJob: undefined, outpaintSide: undefined, outpaintBaseImageUrl: undefined, outpaintGeneratedUrl: undefined,
        outpaintCommittedInsets: settings.insets })
      setHistory(current => [{ id: node.id, prompt, model, size: storedSize, createdAt, imageUrl, status: '成功' }, ...current])
      if (job) void forgetOutpaint(job).then(refreshOutpaints).catch(() => {})
      setToast((provider === 'mock' ? '模拟扩图完成，' : '扩图完成，') + target.width + ' × ' + target.height + ' px。')
    } catch (error) {
      if (signal.aborted) return
      const terminal = error instanceof FinishedOutpaintError || error instanceof OutpaintGeometryError
      if (terminal && job) void forgetOutpaint(job).then(refreshOutpaints).catch(() => {})
      const message = error instanceof Error ? error.message : '扩图失败。'
      const next = !terminal && (job || generatedUrl) ? ' 点击续查可继续取回同一任务。'
        : submitting && (error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError')) ? ' 提交回执未收到，请先在服务商的请求记录中核对。' : ''
      updateNodeData(node.id, { status: 'error', error: message + next,
        ...(terminal && { outpaintJob: undefined, outpaintBaseImageUrl: undefined, outpaintSide: undefined, outpaintGeneratedUrl: undefined }) })
      setToast(message + next)
    } finally {
      if (activeOutpaints.current.get(node.id) === controller) activeOutpaints.current.delete(node.id)
    }
  }

  function generateFromNode(nodeId: string, onMissingPrompt = setToast) {
    const node = nodes.find((item) => item.id === nodeId)
    if (node?.data.upscaleJob) { void openImageTool(nodeId, 'upscale'); return }
    if (node?.data.kind === 'image') {
      void generateImageInNode(node.id, onMissingPrompt)
      return
    }
    if (node?.data.kind === 'video') {
      void generateVideoInNode(node.id, onMissingPrompt)
      return
    }
    if (node?.data.kind === 'outpaint') {
      void openOutpaint(node.id)
      return
    }
  }

  const menuWire = contextMenu?.wire
  const menuSource = menuWire && nodes.find(node => node.id === menuWire.sourceId)
  const menuSourceIsVideo = menuSource?.data.kind === 'video' || menuSource?.data.kind === 'video-reference'

  function addGenerationFromMenu(kind: 'image' | 'video') {
    if (!contextMenu) return
    closeContextMenu()
    if (menuWire && (!menuSource || (menuSourceIsVideo && kind === 'image'))) return

    const versions = menuSource && versionsByNode.get(menuSource.id)
    const size = versions?.items[versions.outputIndex]?.size || menuSource?.data.size || apiConfig.size || defaultApiConfig.size
    const configuredVideoModel = findApiMartVideoModel(apiConfig.videoModel)
    const videoModel = menuSourceIsVideo && !configuredVideoModel.maxReferenceVideos
      ? findApiMartVideoModel(defaultApiConfig.videoModel)
      : configuredVideoModel
    const node: WorkflowNode = {
      id: id(kind),
      type: 'workflow',
      position: contextMenu.flowPosition,
      selected: true,
      data: {
        kind,
        title: kind === 'image' ? 'AI 生成图像' : 'AI 视频生成',
        prompt: '',
        status: 'idle',
        size,
        ...(kind === 'image'
          ? { imageProvider: imageProviderForMode(apiConfig.mode), model: apiConfig.model, imageSize: apiConfig.imageSize, lightDirection: { ...defaultLightDirection } }
          : { model: videoModel.id, size: videoCanvasSize(videoModel.id, size), videoResolution: videoModel.defaultResolution, videoDuration: videoModel.defaultDuration }),
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }
    if (menuWire && menuSource) {
      const targetHandle = `${menuSourceIsVideo ? videoInputHandlePrefix : imageInputHandlePrefix}1`
      pendingInputAnchors.current.set(node.id, { handleId: targetHandle, position: contextMenu.flowPosition })
      const edge: CanvasEdge = {
        id: id('edge'), source: menuSource.id, sourceHandle: 'output', target: node.id, targetHandle,
        transferStartedAt: settleWireDrag(menuWire.startedAt),
      }
      setEdges(current => [...current, edge])
    }
    setNodes(current => [...current.map(item => item.selected ? { ...item, selected: false } : item), node])
    setSelectedNodeId(node.id)
    markDirty()
    if (videoModel !== configuredVideoModel) setToast(`已连接参考视频，此生成框使用 ${videoModel.label}。`)
  }

  function addCanvasStarter(options: {
    outputKind: 'image' | 'video'
    initialPrompt?: string
    lightDirectionEnabled?: boolean
  }) {
    const canvasCenter = flowInstance?.screenToFlowPosition(
      { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      { snapToGrid: true, snapGrid: [24, 24] },
    ) ?? { x: 720, y: 460 }
    const createdAt = new Date().toLocaleString('zh-CN')
    const referenceNodeId = id('ref')
    const outputNodeId = id(options.outputKind)
    const videoDefaults = options.outputKind === 'video' ? findApiMartVideoModel(apiConfig.videoModel) : undefined
    const referenceNode: WorkflowNode = {
      id: referenceNodeId,
      type: 'workflow',
      position: { x: canvasCenter.x - 560, y: canvasCenter.y - 278 },
      data: {
        kind: 'reference',
        title: '参考图像',
        status: 'idle',
        model: '上传',
        lightDirection: options.outputKind === 'image'
          ? { ...defaultLightDirection, enabled: Boolean(options.lightDirectionEnabled) }
          : undefined,
        size: apiConfig.size || defaultApiConfig.size,
        createdAt,
      },
    }
    const outputNode: WorkflowNode = {
      id: outputNodeId,
      type: 'workflow',
      position: { x: canvasCenter.x - 40, y: canvasCenter.y - 250 },
      selected: true,
      data: {
        kind: options.outputKind,
        title: options.outputKind === 'video' ? 'AI 视频生成' : 'AI 生成图像',
        prompt: options.initialPrompt || '',
        status: 'idle',
        model: options.outputKind === 'video' ? apiConfig.videoModel : apiConfig.model,
        imageProvider: options.outputKind === 'image' ? imageProviderForMode(apiConfig.mode) : undefined,
        imageSize: options.outputKind === 'image' ? apiConfig.imageSize : undefined,
        lightDirection: options.outputKind === 'image' ? { ...defaultLightDirection } : undefined,
        size: apiConfig.size || defaultApiConfig.size,
        ...(videoDefaults && {
          size: videoCanvasSize(videoDefaults.id, apiConfig.size || defaultApiConfig.size),
          videoResolution: videoDefaults.defaultResolution,
          videoDuration: videoDefaults.defaultDuration,
        }),
        createdAt,
      },
    }
    const workflowNodes: WorkflowNode[] = [referenceNode, outputNode]
    const edge: Edge = {
      id: id('edge'),
      source: referenceNodeId,
      sourceHandle: 'output',
      target: outputNodeId,
      targetHandle: `${imageInputHandlePrefix}1`,
    }

    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      ...workflowNodes,
    ])
    setEdges((current) => [...current, edge])
    setSelectedNodeId(outputNodeId)
    setShowPromptLibrary(false)
    markDirty()
    window.setTimeout(() => {
      void flowInstance?.fitView({
        nodes: workflowNodes.map((node) => ({ id: node.id })),
        padding: 0.18,
        maxZoom: 0.92,
        duration: 0,
      })?.then(() => window.requestAnimationFrame(() => ensureGenerationPanelVisible(outputNodeId, referenceNodeId)))
    }, 0)
  }

  function addReferenceImageStarter() {
    addCanvasStarter({
      outputKind: 'image',
    })
  }

  function addVideoStarter() {
    addCanvasStarter({
      outputKind: 'video',
    })
  }

  function addProductRetouchStarter() {
    addCanvasStarter({
      outputKind: 'image',
      initialPrompt: productRetouchPrompt,
      lightDirectionEnabled: true,
    })
  }

  function addOutpaintNodeAt(position: XYPosition) {
    const sourceWidth = 1024
    const sourceHeight = 1024
    const outpaintInsets = defaultOutpaintInsets(sourceWidth, sourceHeight)
    const target = outpaintTargetSize(sourceWidth, sourceHeight, outpaintInsets)
    const node: WorkflowNode = {
      id: id('outpaint'),
      type: 'workflow',
      position,
      data: {
        kind: 'outpaint',
        title: 'AI 扩图',
        prompt: '',
        sourceWidth,
        sourceHeight,
        outpaintInsets,
        outpaintPreset: 'free',
        status: 'idle',
        model: apiConfig.model,
        size: `${target.width}x${target.height}`,
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }
    setNodes((current) => [...current, node])
    setSelectedNodeId(node.id)
    markDirty()
    setToast('已添加 AI 扩图节点，请把图片连接到 Image 输入。')
  }

  function addOutpaintFromMenu() {
    if (!contextMenu) return
    addOutpaintNodeAt(contextMenu.flowPosition)
    closeContextMenu()
  }

  function uploadReferenceFromMenu() {
    if (contextMenu) {
      pendingNodePositionRef.current = contextMenu.flowPosition
    }
    closeContextMenu()
    referenceInputRef.current?.click()
  }

  function uploadReferenceVideoFromMenu() {
    if (contextMenu) pendingNodePositionRef.current = contextMenu.flowPosition
    closeContextMenu()
    referenceVideoInputRef.current?.click()
  }

  async function saveProject() {
    if (isProjectSaving || isExporting) return
    const savingEdit = editNumber.current

    const pickerWindow = window as ProjectFilePickerWindow
    const replacingOpenedPackage = Boolean(openedProjectHandleRef.current)
    let targetHandle = openedProjectHandleRef.current

    try {
      if (!targetHandle && pickerWindow.showSaveFilePicker) {
        targetHandle = await pickerWindow.showSaveFilePicker({
          suggestedName: projectPackageFileName(projectName),
          types: [{ description: 'AI 画布项目包', accept: { 'application/zip': ['.zip'] } }],
        })
      }
      if (targetHandle && !(await requestProjectFileWritePermission(targetHandle))) {
        setToast('未获得项目文件的写入权限，保存已取消。')
        return
      }
    } catch (error) {
      if (!isPickerCancelled(error)) setToast(error instanceof Error ? error.message : '无法选择保存位置')
      return
    }

    let sessionId = ''
    let sessionClosed = false
    setIsProjectSaving(true)
    try {
      sessionId = await startProjectPackage()
      const project = await buildPackageProject(sessionId, projectName, nodes, edges, history, assistantProjectId)
      const packageName = projectPackageFileName(projectName)
      const downloadQuery = targetHandle || import.meta.env.PROD ? '&download=inline' : ''
      const response = await fetch(
        `/api/projects/package/finish?sessionId=${encodeURIComponent(sessionId)}&filename=${encodeURIComponent(packageName)}${downloadQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json;charset=utf-8' },
          body: JSON.stringify(project),
        },
      )
      sessionClosed = true

      if (targetHandle) {
        if (!response.ok || !response.headers.get('content-type')?.includes('application/zip')) {
          const payload = (await response.json().catch(() => null)) as PackageResponse | null
          throw new Error(payload?.error || '项目包生成失败')
        }
        await writeProjectPackage(targetHandle, await response.blob())
        openedProjectHandleRef.current = targetHandle
        setOpenedProjectFileName(targetHandle.name)
        if (savingEdit === editNumber.current) setDirty(false)
        setToast(replacingOpenedPackage ? `已保存并替换 ${targetHandle.name}` : `项目已保存到 ${targetHandle.name}`)
        return
      }

      if (response.headers.get('content-type')?.includes('application/zip')) {
        if (!response.ok) throw new Error('项目包下载失败')
        downloadBlob(await response.blob(), packageName)
        if (savingEdit === editNumber.current) setDirty(false)
        setToast('项目包已下载；当前浏览器不支持直接覆盖原文件。')
        return
      }

      const payload = await readPackageResponse(response)
      if (payload?.cancelled) return
      if (savingEdit === editNumber.current) setDirty(false)
      setToast('项目包已保存到选择的文件夹。')
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存失败'
      window.alert(`保存失败：${message}`)
    } finally {
      if (sessionId && !sessionClosed) void cancelProjectPackage(sessionId)
      setIsProjectSaving(false)
    }
  }

  async function exportProject() {
    if (isExporting || isProjectSaving) return
    let sessionId = ''
    let sessionClosed = false
    setIsExporting(true)
    try {
      sessionId = await startProjectPackage()
      const project = await buildPackageProject(sessionId, projectName, nodes, edges, history, assistantProjectId)
      const packageName = projectPackageFileName(projectName)
      // The browser receives the ZIP via fetch and starts the download from the completed blob.
      const downloadQuery = import.meta.env.PROD ? '&download=inline' : ''
      const response = await fetch(
        `/api/projects/package/finish?sessionId=${encodeURIComponent(sessionId)}&filename=${encodeURIComponent(packageName)}${downloadQuery}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json;charset=utf-8' },
          body: JSON.stringify(project),
        },
      )
      sessionClosed = true
      if (response.headers.get('content-type')?.includes('application/zip')) {
        if (!response.ok) throw new Error('项目包下载失败')
        downloadBlob(await response.blob(), packageName)
        setToast('项目包已下载，图片存放在包内的 images 文件夹。')
        return
      }
      const payload = await readPackageResponse(response)
      if (payload?.cancelled) return
      setToast('项目包已保存，图片存放在包内的 images 文件夹。')
    } catch (error) {
      const message = error instanceof Error ? error.message : '导出失败'
      window.alert(`导出失败：${message}`)
    } finally {
      if (sessionId && !sessionClosed) void cancelProjectPackage(sessionId)
      setIsExporting(false)
    }
  }

  function loadProject(project: ProjectFile, draft?: CanvasDraft) {
    undoLog.reset()
    setSteps({ undo: false, redo: false })
    openedProjectHandleRef.current = null
    setOpenedProjectFileName('')
    const viewport = draftViewport(draft?.viewport)
    setRestoredViewport(viewport)
    setFitViewOnInit(!viewport)
    setProjectName(project.projectName)
    setAssistantProjectId(project.assistantProjectId ?? assistantId())
    setShowAssistant(false)
    closeContextMenu()
    pendingInputAnchors.current.clear()
    generationProjectRef.current++
    for (const controller of imageRuns.current.values()) controller.abort()
    imageRuns.current.clear()
    for (const controller of videoRuns.current.values()) controller.abort()
    videoRuns.current.clear()
    setVideoEditSession(null)
    setVideoFinal(null)
    setIsGenerating(false)
    for (const controller of activeUpscaleRunsRef.current.values()) controller.abort()
    activeUpscaleRunsRef.current.clear()
    for (const controller of activeLayerRunsRef.current.values()) controller.abort()
    activeLayerRunsRef.current.clear()
    setLayerJobProgress({})
    setReversePromptTarget(null)
    setResultPreview(null)
    setVersionDeletion(null)
    setVersionChoices(new Map())
    for (const controller of activeOutpaints.current.values()) controller.abort()
    activeOutpaints.current.clear()
    outpaintOpening.current++
    setOutpaintSession(null)
    setUpscaleSession(null)
    setUpscaleProgress({})
    setNodes(project.nodes)
    setEdges(project.edges.map(edge => ({ ...edge, restored: true })))
    setHistory(project.history)
    setSelectedNodeId(null)
    setDirty(draft?.unsavedPackage ?? false)
    if (!viewport && project.nodes.length && flowInstance) {
      requestAnimationFrame(() => void flowInstance.fitView({ padding: .2, maxZoom: .92 }))
    }
    if (!project.nodes.length && !viewport) void flowInstance?.setViewport({ x: 0, y: 0, zoom: 1 })
  }

  async function switchProject(project: ProjectFile, existing?: NonNullable<Awaited<ReturnType<typeof claimDraft>>>, draft?: CanvasDraft) {
    if (nodes.some(n => n.data.status === 'generating') || isGenerating) throw new Error('仍有任务正在生成，请等任务结束再切换画布。')
    const edit = editNumber.current
    if (!await drafts.flush() && dirty) throw new Error('本机草稿保存失败，请先保存 ZIP 项目包。')
    const lease = existing ?? await claimDraft(assistantId())
    if (!lease) throw new Error('无法创建本机草稿，请稍后重试。')
    try {
      if (project.model3DScenes && Object.keys(project.model3DScenes).length) await saveModel3DScenes(project.model3DScenes)
      if (edit !== editNumber.current) throw new Error('画布刚刚发生变化，请重新打开。')
      loadProject(project, draft)
      drafts.activate(lease, draft)
    } catch (error) {
      if (!existing) lease.release()
      throw error
    }
  }

  async function applyImportedProject(projectValue: Partial<ProjectFile>) {
    await switchProject(isolateSceneIds(normalizeImportedProject(projectValue), assistantId))
    setToast('项目已导入，图片将从项目缓存按需加载。')
  }

  async function importProjectText(text: string) {
    try {
      await applyImportedProject(JSON.parse(text) as Partial<ProjectFile>)
      return true
    } catch (error) {
      setToast(error instanceof SyntaxError ? '无法读取项目，请检查 JSON 文件是否完整。'
        : error instanceof Error && error.message === 'INVALID_PROJECT'
        ? '无法导入，请选择画布导出的 ZIP 项目包或旧版 JSON 项目。'
        : error instanceof Error ? error.message : '无法读取项目。')
      return false
    }
  }

  async function importProjectFile(file: File) {
    try {
      if (/\.zip$/i.test(file.name)) {
        const response = await fetch('/api/projects/import-package', {
          method: 'POST',
          headers: { 'Content-Type': 'application/zip' },
          body: file,
        })
        const payload = (await response.json().catch(() => null)) as { project?: Partial<ProjectFile>; error?: string } | null
        if (!response.ok || !payload?.project) throw new Error(payload?.error || '项目包导入失败')
        await applyImportedProject(payload.project)
        return true
      }
      return await importProjectText(await file.text())
    } catch (error) {
      setToast(error instanceof Error ? error.message : '导入项目失败')
      return false
    }
  }

  async function chooseProjectToImport() {
    if (isGenerating || nodes.some(n => n.data.status === 'generating')) {
      setToast('仍有任务正在生成，请等任务结束再导入。')
      return
    }
    if (dirty && !window.confirm('当前画布有尚未保存到 ZIP 的更改。导入后将切换画布，当前内容会保留在本机草稿中。继续导入吗？')) return
    const pickerWindow = window as ProjectFilePickerWindow
    if (!pickerWindow.showOpenFilePicker) {
      importInputRef.current?.click()
      return
    }

    try {
      const [handle] = await pickerWindow.showOpenFilePicker({
        multiple: false,
        types: [
          { description: 'AI 画布项目', accept: { 'application/zip': ['.zip'], 'application/json': ['.json'] } },
        ],
      })
      if (!handle) return
      const imported = await importProjectFile(await handle.getFile())
      if (!imported) return
      if (/\.zip$/i.test(handle.name)) {
        openedProjectHandleRef.current = handle
        setOpenedProjectFileName(handle.name)
      } else {
        openedProjectHandleRef.current = null
        setOpenedProjectFileName('')
      }
    } catch (error) {
      if (!isPickerCancelled(error)) setToast(error instanceof Error ? error.message : '打开项目失败')
    }
  }

  function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      void importProjectFile(file).then((imported) => {
        if (!imported) return
        openedProjectHandleRef.current = null
        setOpenedProjectFileName('')
      })
    }
  }

  function addReferenceImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) {
      pendingNodePositionRef.current = null
      return
    }
    const nodePosition = pendingNodePositionRef.current ?? { x: 120 + nodes.length * 24, y: 140 + nodes.length * 24 }
    pendingNodePositionRef.current = null
    const reader = new FileReader()
    reader.onload = () => {
      const imageUrl = String(reader.result)
      const node: WorkflowNode = {
        id: id('ref'),
        type: 'workflow',
        position: nodePosition,
        data: {
          kind: 'reference',
          title: '参考图像',
          imageUrl,
          status: 'done',
          model: '上传',
          size: apiConfig.size,
          sourceName: file.name,
          createdAt: new Date().toLocaleString('zh-CN'),
        },
      }
      setNodes((current) => [...current, node])
      setSelectedNodeId(node.id)
      markDirty()
      setToast('参考图像已加入画布。')
    }
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  async function addReferenceVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      pendingNodePositionRef.current = null
      return
    }

    const nodePosition = pendingNodePositionRef.current ?? { x: 120 + nodes.length * 24, y: 140 + nodes.length * 24 }
    pendingNodePositionRef.current = null
    try {
      setToast('正在读取并缓存参考视频…')
      const metadata = await validateReferenceVideoFile(file)
      const videoUrl = await cacheReferenceVideoFile(file)
      const node: WorkflowNode = {
        id: id('video-ref'),
        type: 'workflow',
        position: nodePosition,
        selected: true,
        data: {
          kind: 'video-reference',
          title: '参考视频',
          videoUrl,
          videoDurationSeconds: metadata.duration,
          sourceWidth: metadata.width,
          sourceHeight: metadata.height,
          status: 'done',
          model: '上传',
          size: apiConfig.size,
          sourceName: file.name,
          createdAt: new Date().toLocaleString('zh-CN'),
        },
      }
      setNodes((current) => [...current.map((item) => ({ ...item, selected: false })), node])
      setSelectedNodeId(node.id)
      markDirty()
      setToast(`参考视频已加入画布：${file.name}`)
    } catch (error) {
      setToast(error instanceof Error ? error.message : '参考视频上传失败')
    }
  }

  useEffect(() => {
    const ignoreClipboardEvent = (event: ClipboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      return event.defaultPrevented || Boolean(target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) ||
        Boolean(showSettings || showModelStudio || sketchSession || elementEditSession || multiAngleSession || layerSplitSession || upscaleSession || videoEditSession || videoFinal || outpaintSession || reversePromptTarget || resultPreview || versionDeletion || groupDialog || lightDirectionNodeId)
    }
    const handleCopyMedia = (event: ClipboardEvent) => {
      if (ignoreClipboardEvent(event) || window.getSelection()?.toString()) return
      const clipboard = captureSelectedMedia()
      if (!clipboard || !event.clipboardData) return
      const serialized = serializeCanvasMediaClipboard(clipboard)
      event.clipboardData.setData(canvasMediaClipboardType, serialized)
      event.clipboardData.setData('text/plain', serialized)
      event.preventDefault()
      setMediaClipboard(clipboard)
    }
    const handlePasteImage = (event: ClipboardEvent) => {
      if (ignoreClipboardEvent(event)) return

      const clipboardData = event.clipboardData
      const copiedMedia = parseCanvasMediaClipboard(clipboardData?.getData(canvasMediaClipboardType) || clipboardData?.getData('text/plain') || '')
      if (copiedMedia) {
        event.preventDefault()
        pasteNodeResults(copiedMedia, contextMenu?.flowPosition)
        return
      }
      const itemFile = Array.from(clipboardData?.items || [])
        .find((item) => item.kind === 'file' && item.type.startsWith('image/'))
        ?.getAsFile()
      const file = itemFile || Array.from(clipboardData?.files || []).find((candidate) => candidate.type.startsWith('image/'))
      if (!file) return

      event.preventDefault()
      const canvasCenter = flowInstance?.screenToFlowPosition(
        { x: window.innerWidth / 2, y: window.innerHeight / 2 },
        { snapToGrid: true, snapGrid: [24, 24] },
      )
      const offset = (nodes.length % 6) * 20
      const nodePosition = canvasCenter
        ? { x: canvasCenter.x - 165 + offset, y: canvasCenter.y - 190 + offset }
        : { x: 120 + nodes.length * 24, y: 140 + nodes.length * 24 }

      void imageFileAsDataUrl(file)
        .then((imageUrl) => {
          const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
          const sourceName = file.name || `剪贴板图片-${Date.now()}.${extension}`
          const node: WorkflowNode = {
            id: id('ref'),
            type: 'workflow',
            position: nodePosition,
            selected: true,
            data: {
              kind: 'reference',
              title: '参考图像',
              imageUrl,
              status: 'done',
              model: '剪贴板',
              size: apiConfig.size,
              sourceName,
              createdAt: new Date().toLocaleString('zh-CN'),
            },
          }

          if (!nodes.length) setFitViewOnInit(false)
          setNodes((current) => [...current.map((item) => ({ ...item, selected: false })), node])
          setSelectedNodeId(node.id)
          markDirty()
          setToast('剪贴板图片已粘贴为参考图。')
        })
        .catch((error) => setToast(error instanceof Error ? error.message : '粘贴图片失败，请重新复制。'))
    }

    window.addEventListener('copy', handleCopyMedia)
    window.addEventListener('paste', handlePasteImage)
    return () => {
      window.removeEventListener('copy', handleCopyMedia)
      window.removeEventListener('paste', handlePasteImage)
    }
  }, [
    apiConfig.size,
    captureSelectedMedia,
    contextMenu,
    elementEditSession,
    flowInstance,
    groupDialog,
    resultPreview,
    versionDeletion,
    lightDirectionNodeId,
    markDirty,
    multiAngleSession,
    layerSplitSession,
    upscaleSession,
    videoEditSession,
    videoFinal,
    outpaintSession,
    reversePromptTarget,
    nodes.length,
    setNodes,
    setToast,
    pasteNodeResults,
    showModelStudio,
    sketchSession,
    showSettings,
  ])

  function openNewModel3DStudio() {
    setModel3DEditSession({ nodeId: null, sceneId: null, scene: null })
    setShowModelStudio(true)
  }

  const sketchModels: SketchModelOption[] = providerImageModels(apiConfig.mode)
    ?? [{ id: apiConfig.model, label: apiConfig.mode === 'mock' ? '本地模拟（不调用 API）' : apiModelDisplayName(apiConfig.model), resolutions: [apiConfig.mode === 'mock' ? '1K' : apiConfig.imageSize] }]

  async function saveSketchToCanvas(result: { document: SketchDocument; imageUrl: string }, generate: boolean) {
    if (generate && apiConfig.mode !== 'mock' && !generationApiReady) throw new Error('请先在 API 设置中填写当前服务商的密钥。')
    // Persist image assets locally; the editable elements remain structured project data.
    const imageUrl = await cacheCanvasImage(result.imageUrl)
    const sketch: SketchDocument = {
      ...result.document,
      layers: await Promise.all(result.document.layers.map(async layer => ({
        ...layer,
        imageUrl: layer.imageUrl?.startsWith('data:') ? await cacheCanvasImage(layer.imageUrl) : layer.imageUrl,
      }))),
    }
    const source = nodes.find(node => node.id === sketchSession?.nodeId)
    const sourceId = source?.id || id('ref')
    const createdAt = new Date().toLocaleString('zh-CN')
    const size = `${sketch.width}x${sketch.height}`
    const referenceWidth = mediaCardWidth(sketch, 312)
    const referenceSize = { width: referenceWidth, height: Math.ceil((referenceWidth - 24) * sketch.height / sketch.width + 120) }
    const outputWidth = mediaCardWidth(sketch)
    const outputNodeSize = { width: outputWidth, height: Math.ceil((outputWidth - 24) * sketch.height / sketch.width + 450) }
    const center = flowInstance?.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }) || { x: 200, y: 180 }
    const position = source ? getAbsoluteNodePosition(source, nodes) : findFreeWorkflowNodePosition({ x: center.x - referenceWidth / 2, y: center.y - 180 }, referenceSize, nodes)
    const sourceData: WorkflowNodeData = {
      ...source?.data, kind: 'reference', title: '分层手绘参考图', sourceName: '分层手绘参考图.png',
      status: 'done', model: '手绘画板', size, sketch, imageUrl, createdAt,
      mediaRevision: source?.data.imageUrl === imageUrl ? source.data.mediaRevision : id('media'),
      reversePrompt: source?.data.imageUrl === imageUrl ? source.data.reversePrompt : undefined,
    }
    const reference: WorkflowNode = source ? { ...source, selected: !generate, data: sourceData } : { id: sourceId, type: 'workflow', position, selected: !generate, data: sourceData }
    const referenceFootprint = { ...reference, measured: referenceSize }
    const outputId = id('image')
    const generationPrompt = `${sketchGenerationInstruction}\n\n用户要求：\n${sketch.prompt.trim()}`
    const config: ApiConfig = { ...apiConfig, model: sketch.model, imageSize: sketch.imageSize, size }
    const baseNodes = nodes.filter(node => node.id !== sourceId)
    const extras: WorkflowNode[] = []
    if (generate) {
      const outputPosition = findFreeWorkflowNodePosition({ x: position.x + 500, y: position.y + 50 }, outputNodeSize, [...baseNodes, referenceFootprint])
      extras.push({ id: outputId, type: 'workflow', position: outputPosition, selected: true, data: { kind: 'image', title: '手绘生成图像', imageProvider: imageProviderForMode(config.mode), model: sketch.model, imageSize: sketch.imageSize, size, prompt: generationPrompt, generationPrompt, status: 'generating', createdAt } })
    }
    setNodes(current => [...current.filter(node => node.id !== sourceId).map(node => ({ ...node, selected: false })), reference, ...extras])
    if (generate) setEdges(current => [...current, {
      id: id('edge'), source: sourceId, sourceHandle: 'output', target: outputId, targetHandle: `${imageInputHandlePrefix}1`,
    }])
    setSketchSession(null)
    setSelectedNodeId(generate ? outputId : sourceId)
    markDirty()
    setToast(generate ? '已保存分层手绘，正在按草稿生成图像。' : '手绘已保存，点击参考图可继续编辑；保存项目 ZIP 可保留全部图层和模型。')
    // Wait for newly mounted nodes (including portrait previews) to be measured.
    // Fitting the old, empty graph can otherwise leave the new workflow off-screen.
    const focusNodes = [{ id: sourceId }, ...extras.map(node => ({ id: node.id }))]
    let previousMeasurements = ''
    function focusSketchWorkflow(attempt = 0) {
      if (!flowInstance) return
      const measured = focusNodes.map(node => flowInstance.getNode(node.id)?.measured)
      const ready = measured.every(size => size?.width && size.height)
      const signature = JSON.stringify(measured)
      if (ready && signature === previousMeasurements) {
        void flowInstance.fitView({ nodes: focusNodes, padding: 0.22, maxZoom: 0.9, duration: 200 })
      } else if (attempt < 30) {
        previousMeasurements = signature
        window.setTimeout(() => focusSketchWorkflow(attempt + 1), 50)
      }
    }
    window.setTimeout(() => focusSketchWorkflow(), 50)
    if (!generate) return
    setIsGenerating(true)
    void (async () => {
      try {
        const recipe = imageGenerationRecipe(extras[0], config.mode, sketch.imageSize, undefined, [{ sourceNode: reference }], versionsByNode)
        const generatedImage = await requestGeneratedImage(generationPrompt, config, [imageUrl])
        updateNodeData(outputId, { imageUrl: generatedImage, status: 'done', error: undefined })
        setHistory(current => [{ id: outputId, prompt: generationPrompt, model: sketch.model, size, createdAt, recipe, imageUrl: generatedImage, status: '成功' }, ...current])
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : '手绘图像生成失败'
        updateNodeData(outputId, { status: 'error', error: message })
        setHistory(current => [{ id: outputId, prompt: generationPrompt, model: sketch.model, size, createdAt, status: '失败' }, ...current])
        setToast(message)
      } finally { setIsGenerating(false) }
    })()
  }

  async function openModel3DFromNode(nodeId: string) {
    const node = nodes.find((item) => item.id === nodeId)
    const sceneId = node?.data.model3DSceneId
    if (!node || !sceneId) return
    setToast('正在打开这个参考图的 3D 场景…')
    const scene = await readModel3DScene(sceneId)
    if (!scene) {
      setToast('没有找到这张参考图关联的 3D 场景，可能已清理浏览器数据。')
      return
    }
    setModel3DEditSession({ nodeId, sceneId, scene })
    setShowModelStudio(true)
    setToast('已恢复上次编辑的模型、相机和灯光。')
  }

  function closeModel3DStudio() {
    setShowModelStudio(false)
    setModel3DEditSession({ nodeId: null, sceneId: null, scene: null })
  }

  async function addModelPreviewToCanvas(result: {
    dataUrl: string
    fileName: string
    width: number
    height: number
    sceneId: string
    scene: SavedModel3DScene
  }) {
    const editedNodeId = model3DEditSession.nodeId
    const sceneId = editedNodeId ? assistantId() : result.sceneId
    await saveModel3DScene(sceneId, result.scene)
    if (editedNodeId) {
      if (model3DEditSession.sceneId) deferredScenes.current.add(model3DEditSession.sceneId)
      setNodes((current) => current.map((item) => (
        item.id === editedNodeId
          ? {
              ...item,
              selected: true,
              data: {
                ...item.data,
                imageUrl: result.dataUrl,
                mediaRevision: sceneId,
                reversePrompt: item.data.imageUrl === result.dataUrl ? item.data.reversePrompt : undefined,
                model3DSceneId: sceneId,
                size: `${result.width}x${result.height}`,
                sourceName: result.fileName,
                status: 'done',
                error: undefined,
                createdAt: new Date().toLocaleString('zh-CN'),
              },
            }
          : { ...item, selected: false }
      )))
      setSelectedNodeId(editedNodeId)
      markDirty()
      setToast(`已保存 3D 场景并更新 ${result.width} × ${result.height} 参考图。`)
      window.setTimeout(() => {
        void flowInstance?.fitView({ nodes: [{ id: editedNodeId }], padding: 0.32, maxZoom: 1, duration: 220 })
      }, 0)
      return
    }

    const canvasCenter = flowInstance?.screenToFlowPosition(
      { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      { snapToGrid: true, snapGrid: [24, 24] },
    ) ?? { x: 150 + nodes.length * 24, y: 180 + nodes.length * 24 }
    const node: WorkflowNode = {
      id: id('ref'),
      type: 'workflow',
      position: { x: canvasCenter.x - 156, y: canvasCenter.y - 180 },
      selected: true,
      data: {
        kind: 'reference',
        title: '3D 模型参考图',
        imageUrl: result.dataUrl,
        status: 'done',
        model: '3D 预览',
        model3DSceneId: result.sceneId,
        size: `${result.width}x${result.height}`,
        sourceName: result.fileName,
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }

    setNodes((current) => [...current.map((item) => ({ ...item, selected: false })), node])
    setSelectedNodeId(node.id)
    markDirty()
    setToast(`3D 场景已自动保存，并作为 ${result.width} × ${result.height} 参考图加入画板。`)
    window.setTimeout(() => {
      void flowInstance?.fitView({
        nodes: [{ id: node.id }],
        padding: 0.32,
        maxZoom: 1,
        duration: 220,
      })
    }, 0)
  }

  function replaceReferenceImage(nodeId: string, file: File) {
    if (!file.type.startsWith('image/')) {
      setToast('请选择有效的图片文件。')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const previous = nodes.find((node) => node.id === nodeId)
      const previousSceneIds = [previous?.data.model3DSceneId, ...sketchSceneIds(previous?.data.sketch)]
      const remainingSceneIds = new Set(nodes.filter(node => node.id !== nodeId).flatMap(node => [node.data.model3DSceneId, ...sketchSceneIds(node.data.sketch)]))
      updateNodeData(nodeId, {
        imageUrl: String(reader.result),
        mediaRevision: previous?.data.imageUrl === reader.result ? previous?.data.mediaRevision : id('media'),
        reversePrompt: previous?.data.imageUrl === reader.result ? previous?.data.reversePrompt : undefined,
        generationPrompt: previous?.data.imageUrl === reader.result ? previous?.data.generationPrompt : undefined,
        model3DSceneId: undefined,
        sketch: undefined,
        sourceName: file.name,
        status: 'done',
        error: undefined,
        createdAt: new Date().toLocaleString('zh-CN'),
      })
      for (const sceneId of previousSceneIds) {
        if (sceneId && !remainingSceneIds.has(sceneId)) deferredScenes.current.add(sceneId)
      }
      setToast(`已替换参考图：${file.name}`)
    }
    reader.onerror = () => setToast('替换失败，请重新选择图片。')
    reader.readAsDataURL(file)
  }

  async function replaceReferenceVideo(nodeId: string, file: File) {
    try {
      updateNodeData(nodeId, { status: 'generating', error: undefined })
      setToast('正在读取并缓存参考视频…')
      const metadata = await validateReferenceVideoFile(file)
      const videoUrl = await cacheReferenceVideoFile(file)
      updateNodeData(nodeId, {
        videoUrl,
        videoDurationSeconds: metadata.duration,
        mediaRevision: id('media'),
        sourceWidth: metadata.width,
        sourceHeight: metadata.height,
        sourceName: file.name,
        status: 'done',
        error: undefined,
        createdAt: new Date().toLocaleString('zh-CN'),
      })
      setToast(`已上传参考视频：${file.name}`)
    } catch (error) {
      updateNodeData(nodeId, {
        status: 'error',
        error: error instanceof Error ? error.message : '参考视频上传失败',
      })
      setToast(error instanceof Error ? error.message : '参考视频上传失败')
    }
  }

  function updateApiConfig(patch: Partial<ApiConfig>) {
    setApiConfig(current => {
      const mode = patch.mode ?? current.mode
      const switching = mode !== current.mode
      if (switching && current.mode !== 'mock') window.localStorage.setItem(apiProfileStorageKey(current.mode), JSON.stringify(current))
      const previous = switching ? readStoredApiProfile(mode) : current
      const next = normalizeApiConfig(mode, { ...previous, ...patch })
      window.localStorage.setItem(API_STORAGE_KEY, JSON.stringify(next))
      if (mode !== 'mock') window.localStorage.setItem(apiProfileStorageKey(mode), JSON.stringify(next))
      return next
    })
  }

  async function copyLibraryPrompt(item: PromptLibraryItem) {
    try {
      await navigator.clipboard.writeText(item.content)
      setCopiedPromptId(item.id)
      window.setTimeout(() => {
        setCopiedPromptId((current) => (current === item.id ? null : current))
      }, 1600)
    } catch {
      window.alert('复制失败，请检查浏览器的剪贴板权限。')
    }
  }

  const selectedCanvasNodes = nodes.filter((node) => node.selected)
  function focusNodesOnCanvas(nodeId?: string) {
    if (!flowInstance) return
    const ids = nodeId ? [nodeId] : selectedCanvasNodes.map(node => node.id)
    if (!ids.length) return
    if (nodeId) {
      setSelectedNodeId(nodeId)
      setNodes(current => current.map(n => n.selected === (n.id === nodeId) ? n : { ...n, selected: n.id === nodeId }))
      setEdges(current => current.map(e => e.selected ? { ...e, selected: false } : e))
    }
    const family = collectNodeFamilyIds(ids, nodes)
    void flowInstance.fitView({ nodes: Array.from(family, id => ({ id })), padding: .2, maxZoom: 1.1,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200,
    }).then(() => { if (ids.length === 1) ensureGenerationPanelVisible(ids[0]) })
  }
  const canGroupSelection =
    selectedCanvasNodes.length >= 2 &&
    selectedCanvasNodes.every((node) => !node.parentId && node.data.kind !== 'group')
  const lightDirectionNode = lightDirectionNodeId
    ? nodes.find((node) => node.id === lightDirectionNodeId) ?? null
    : null
  const lightSource = lightDirectionNode && viewedMediaData(lightDirectionNode)
  const lightVersions = lightDirectionNode && versionsByNode.get(lightDirectionNode.id)
  const elementEditNode = elementEditSession
    ? nodes.find((node) => node.id === elementEditSession.nodeId) ?? null
    : null
  const multiAngleNode = multiAngleSession
    ? nodes.find((node) => node.id === multiAngleSession.nodeId) ?? null
    : null
  const multiAngleConfig = nodeImageConfig(apiConfig, multiAngleNode?.data)
  const layerSplitNode = layerSplitSession ? nodes.find(node => node.id === layerSplitSession.nodeId) : null
  const upscaleNode = upscaleSession ? nodes.find(node => node.id === upscaleSession.nodeId) : null
  const reverseNode = reversePromptTarget && nodes.find(node => node.id === reversePromptTarget.nodeId)
  const reverseVersion = reversePromptTarget?.versionIndex !== undefined
    ? versionsByNode.get(reversePromptTarget.nodeId)?.items[reversePromptTarget.versionIndex] : undefined
  const reverseConfig = reversePromptTarget ? (apiConfig.mode === 'apimart' ? apiConfig : readStoredApiProfile('apimart')) : null
  const assistantData = showAssistant ? assistantCanvas(nodesWithActions, selectedNodeId) : undefined
  const assistantMartKey = showAssistant || showSettings ? apiMartLayerAccess().apiKey.trim() : ''

  function useAssistantPrompt(text: string, plan: AssistantPlan, create: boolean) {
    const original = nodes.find(node => node.id === plan.targetId)
    const currentTarget = assistantData?.target
    const source = plan.targetId ? original : nodes.find(node => node.id === currentTarget?.id)
    function bind(options: PromptMentionOption[]) {
      const { prompt, mentions } = assistantPrompt(text, plan, options)
      return { prompt, bindings: mentions.map(item => ({
        ...item, label: options.find(option => option.nodeId === item.nodeId)!.label,
      })) }
    }

    if (!create) {
      if (!source || source.id !== currentTarget?.id) throw new Error('请先选中对应的生成框。')
      if (source.data.status === 'generating') throw new Error('当前节点正在生成，请稍后应用。')
      const { prompt, bindings } = bind(promptMentionOptionsForNode(source.id, nodes, edges))
      const previous = { prompt: source.data.prompt, generationPrompt: source.data.generationPrompt, promptMentions: source.data.promptMentions }
      const versions = versionsByNode.get(source.id)
      if (versions) viewVersion(source.id, versions.outputIndex, false)
      changeNodePrompt(source.id, prompt, bindings)
      return { message: '已更新提示词，尚未运行。', undo: () => {
        const live = flowInstance?.getNode(source.id)
        if (!live || live.data.prompt !== prompt || live.data.status === 'generating') throw new Error('节点已改变，未覆盖现有内容。')
        updateNodeData(source.id, previous)
      } }
    }

    const kind = plan.kind
    const config = nodeImageConfig(apiConfig, original?.data)
    const video = findApiMartVideoModel(original?.data.model || apiConfig.videoModel)
    const imageLimit = kind === 'video' ? video.maxReferenceImages
      : providerImageModels(config.mode)?.find(option => option.id === config.model)?.maxReferenceImages ?? 16
    const count = plan.inputs.filter(item => item.kind === 'image').length
    if (count > imageLimit) throw new Error(`所选模型最多可连接 ${imageLimit} 张参考图。`)
    if (plan.inputs.length - count > (kind === 'video' ? video.maxReferenceVideos : 0)) throw new Error('参考视频超过当前模型的上限。')
    const newId = id(kind)
    const slots = { image: 0, video: 0 }
    const refs: CanvasEdge[] = plan.inputs.map(input => {
      const from = nodes.find(node => node.id === input.nodeId)
      if (!from || !(input.kind === 'image' ? from.data.imageUrl : from.data.videoUrl)) {
        throw new Error(`${input.token} 已失效，请重新引用图片。`)
      }
      const versions = versionsByNode.get(input.nodeId)
      if (input.version && versions && versions.outputIndex + 1 !== input.version) {
        throw new Error(`请先在 ${input.token} 中将版本 ${input.version} 设为当前输出。`)
      }
      return { id: id('edge'), source: input.nodeId, sourceHandle: 'output', target: newId,
        targetHandle: (input.kind === 'image' ? imageInputHandlePrefix : videoInputHandlePrefix) + (++slots[input.kind]) }
    })
    const anchor = source ?? nodes.find(node => node.id === refs[0]?.source)
    const size = original?.data.size || anchor?.data.size || apiConfig.size || defaultApiConfig.size
    const node: WorkflowNode = {
      id: newId, type: 'workflow', selected: true, position: { x: 0, y: 0 },
      data: {
        kind, title: kind === 'image' ? 'AI 生成图像' : 'AI 视频生成', status: 'idle', size,
        ...(kind === 'image' ? {
          imageProvider: imageProviderForMode(config.mode), model: config.model, imageSize: config.imageSize,
          transparentBackground: original?.data.transparentBackground,
          followReferenceSize: Boolean(count && original?.data.followReferenceSize),
          lightDirection: { ...(original?.data.lightDirection ?? defaultLightDirection) },
        } : {
          model: video.id, size: videoCanvasSize(video.id, size),
          videoResolution: original?.data.videoResolution || video.defaultResolution,
          videoDuration: original?.data.videoDuration || video.defaultDuration,
        }),
        createdAt: new Date().toLocaleString('zh-CN'),
      },
    }
    const { prompt, bindings } = bind(promptMentionOptionsForNode(newId, [...nodes, node], refs))
    Object.assign(node.data, { prompt, generationPrompt: prompt, promptMentions: bindings })
    const bounds = document.querySelector('.flow-shell')?.getBoundingClientRect()
    const center = flowInstance && bounds && flowInstance.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })
    node.position = anchor ? findImageResultPosition(anchor, nodes, parseImageSize(size), getWorkflowNodeSize(node).height, 0, 220)
      : findFreeWorkflowNodePosition({ x: (center?.x ?? 480) - 165, y: (center?.y ?? 320) - 275 }, getWorkflowNodeSize(node), nodes)
    setNodes(current => [...current.map(item => item.selected ? { ...item, selected: false } : item), node])
    setEdges(current => [...current, ...refs])
    setSelectedNodeId(node.id)
    markDirty()
    return { message: `已新建${kind === 'video' ? '视频' : '图像'}生成框${refs.length ? '并连接 ' + refs.length + ' 个素材' : ''}，尚未运行。` }
  }

  const reverseProject = generationProjectRef.current
  const generationFields = showSettings && <>
    <div className="field">
      <span>模式</span>
      <ApiModeSelect value={apiConfig.mode} onChange={mode => updateApiConfig({ mode })} />
    </div>
    <label className="field">
      <span>尺寸</span>
      <input value={apiConfig.size} onChange={event => updateApiConfig({ size: event.target.value })} />
    </label>
  </>

  function saveReversePrompt(text: string) {
    if (!reversePromptTarget || !reverseNode || reverseProject !== generationProjectRef.current) return
    const { nodeId, imageUrl, versionIndex } = reversePromptTarget
    if (versionIndex === undefined) {
      if (reverseNode.data.kind !== 'reference' || reverseNode.data.imageUrl !== imageUrl) return
      updateNodeData(nodeId, { reversePrompt: text || undefined })
    } else if (reverseVersion?.url === imageUrl) {
      setHistory(records => withVersionReversePrompt(records, reverseNode, versionIndex, imageUrl, text))
      markDirty()
    }
  }

  return (
    <main className="canvas-app" inert={!drafts.ready}>
      <header className="app-header">
        <div className="brand-zone">
          <div className="brand-mark">
            <img src={brandLogo} alt="JUC" />
          </div>
          <input
            className="project-name"
            value={projectName}
            onChange={(event) => {
              setProjectName(event.target.value)
              markDirty()
            }}
            aria-label="项目名称"
          />
        </div>

        <div className="header-actions">
          <button type="button" className="layout-action" title="撤销画布操作 (Ctrl+Z)" aria-label="撤销画布操作"
            disabled={!steps.undo} onClick={() => changeLayout('undo')}><Undo2 size={16}/></button>
          <button type="button" className="layout-action" title="重做画布操作 (Ctrl+Shift+Z)" aria-label="重做画布操作"
            disabled={!steps.redo} onClick={() => changeLayout('redo')}><Redo2 size={16}/></button>
          <button type="button" onClick={exportProject} title="导出 ZIP 项目包" disabled={isExporting || isProjectSaving}>
            {isExporting ? <Loader2 className="export-spinner" size={15} /> : <Download size={15} />}
            {isExporting ? '导出中' : '导出'}
          </button>
          <button type="button" disabled={isProjectSaving || isExporting} onClick={() => void chooseProjectToImport()} title="导入 ZIP 项目包或旧版 JSON">
            <Upload size={15} />
            导入
          </button>
          <button type="button" onClick={() => openApiSettings()} title="API 设置">
            <Settings size={15} />
            设置
          </button>
          <button
            type="button"
            onClick={() => void saveProject()}
            title={openedProjectFileName ? `保存并替换 ${openedProjectFileName}` : '保存项目包到自定义位置'}
            disabled={isProjectSaving || isExporting}
          >
            {isProjectSaving ? <Loader2 className="export-spinner" size={15} /> : <Save size={15} />}
            {isProjectSaving ? '保存中' : '保存'}
          </button>
          <button
            className={`api-status-button ${apiConfig.mode} ${generationApiReady ? 'configured' : ''}`}
            type="button"
            onClick={() => openApiSettings('generation')}
            title="API 状态，点击填写 API Key"
          >
            <span className="api-status-dot" />
            <KeyRound size={15} />
            {apiConfig.mode === 'mock' ? '本地模拟' : apiConfig.mode === 'openai' && openAINotice ? openAINotice
              : generationApiReady ? 'API 已配置' : '填写 API Key'}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".aicanvas.zip,.zip,.json,application/zip,application/json"
            hidden
            onChange={importProject}
          />
          <input ref={referenceInputRef} type="file" accept="image/*" hidden onChange={addReferenceImage} />
          <input
            ref={referenceVideoInputRef}
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov"
            hidden
            onChange={(event) => void addReferenceVideo(event)}
          />
        </div>

        <CanvasDrafts state={drafts.state} dirty={dirty} activeId={drafts.activeId} flush={drafts.flush}
          disabled={isProjectSaving || isExporting}
          onOpen={(lease, draft) => switchProject(normalizeImportedProject(draft), lease, draft)}
          onNew={() => switchProject({ version: 3, projectName: '未命名项目', nodes: [], edges: [], history: [] })} />
      </header>

      <section className="workspace">
        <div className="flow-shell" onContextMenu={handlePaneContextMenu}>
          <WireScope nodes={nodes} edges={edges} primary={selectedNodeId} onPick={pickWire}>
          <ReactFlow
            nodes={nodesWithActions}
            edges={renderedEdges}
            nodeTypes={workflowNodeTypes}
            edgeTypes={workflowEdgeTypes}
            connectionLineComponent={renderConnectionLine}
            defaultMarkerColor={null}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onConnect={handleConnect}
            onConnectStart={handleConnectStart}
            onConnectEnd={handleConnectEnd}
            connectionDragThreshold={4}
            isValidConnection={connection => !connectionIssue(connection)}
            onClickConnectEnd={event => {
              const handle = event.target instanceof Element ? event.target.closest<HTMLElement>('.node-handle') : null
              if (handle?.dataset.wireReason) setToast(handle.dataset.wireReason)
            }}
            onInit={setFlowInstance}
            onNodeDragStart={handleAltMediaDragStart}
            onNodeDragStop={handleAltMediaDragStop}
            onNodeClick={(_, node) => {
              setSelectedNodeId(node.id)
              if (node.parentId) {
                setNodes((current) =>
                  current.map((item) => ({ ...item, selected: item.id === node.parentId })),
                )
              }
            }}
            onEdgeClick={event => {
              event.stopPropagation()
              setSelectedNodeId(null)
            }}
            onPaneClick={handlePaneClick}
            onPaneContextMenu={handlePaneContextMenu}
            onMoveStart={closeContextMenu}
            onMoveEnd={drafts.moveEnd}
            fitView={fitViewOnInit}
            fitViewOptions={{ padding: 0.2, maxZoom: 0.92 }}
            proOptions={{ hideAttribution: true }}
            selectionOnDrag
            selectionMode={SelectionMode.Partial}
            panOnDrag={[1]}
            deleteKeyCode={null}
            elevateNodesOnSelect={false}
            elevateEdgesOnSelect={false}
            minZoom={0.12}
            maxZoom={2.4}
          >
            <WireDropHints check={connectionIssue} onCancelDrag={cancelWireDrag} />
            <Background color="rgba(255, 255, 255, 0.24)" gap={26} size={1.35} />
            <Controls showInteractive={false}>
              <CanvasNavigator nodes={nodesWithActions} displayModel={apiModelDisplayName} blocked={historyBlocked || !drafts.ready}
                onLocate={focusNodesOnCanvas} onFocusSelection={() => focusNodesOnCanvas()} />
            </Controls>
            {contextMenu && menuWire && menuSource && (
              <ViewportPortal>
                <svg className="react-flow__connectionline react-flow__connection" width={1} height={1} aria-hidden="true">
                  <WirePreview
                    source={{ ...menuWire.from, side: Position.Right }}
                    target={{ ...contextMenu.flowPosition, side: Position.Left }}
                    startedAt={menuWire.startedAt ?? undefined}
                  />
                </svg>
              </ViewportPortal>
            )}
          </ReactFlow>
          </WireScope>
          {selectedCanvasNodes.length > 0 && !groupDialog && (
            <div className="selection-toolbar" role="toolbar" aria-label="已选节点操作">
              <div className="selection-toolbar-summary">
                <strong>已选 {selectedCanvasNodes.length} 项</strong>
                <span>
                  {selectedCanvasNodes.some((node) => mediaDataForCopy(node.data))
                    ? '按 Alt + 鼠标左键拖动可创建副本'
                    : selectedCanvasNodes.some((node) => node.data.kind === 'group')
                    ? '拖动分组可整体移动'
                    : '拖动任一节点可同步移动'}
                </span>
              </div>
              <button type="button" className="focus-selection" title="聚焦所选节点或分组 (Shift+F)" aria-label="聚焦所选"
                onClick={() => focusNodesOnCanvas()}><Focus size={15}/></button>
              <button
                type="button"
                onClick={() => void copyNodeResults()}
                disabled={!captureSelectedMedia()}
                title="复制选中的图片或视频结果（Ctrl+C）"
              >
                <Copy size={14} />
                复制结果
              </button>
              <button
                type="button"
                onClick={openCreateGroupDialog}
                disabled={!canGroupSelection}
                title={canGroupSelection ? '把选中的节点打组' : '请选择至少两个未分组节点'}
              >
                <GroupIcon size={14} />
                打组
              </button>
              <button
                className="selection-toolbar-delete"
                type="button"
                onClick={() => deleteNodesByIds(selectedCanvasNodes.map((node) => node.id))}
              >
                <Trash2 size={14} />
                删除
              </button>
            </div>
          )}
          <CanvasToast ref={toastRef} />
          {nodes.length === 0 && (
            <div className="canvas-quick-start" role="group" aria-label="快速启动">
              {pendingOutpaints > 0 && <button className="canvas-quick-start-button" type="button" onClick={() => void restoreOutpaints()}>
                <RefreshCw size={18}/><span>取回扩图任务（{pendingOutpaints}）</span>
              </button>}
              <button className="canvas-quick-start-button" type="button" onClick={addReferenceImageStarter}>
                <ImageIcon size={18} aria-hidden="true" />
                <span>参考图生成</span>
              </button>
              <button className="canvas-quick-start-button" type="button" onClick={addVideoStarter}>
                <Video size={18} aria-hidden="true" />
                <span>视频生成</span>
              </button>
              <button className="canvas-quick-start-button" type="button" onClick={addProductRetouchStarter}>
                <Wand2 size={18} aria-hidden="true" />
                <span>产品图精修</span>
              </button>
            </div>
          )}
          {contextMenu && (!menuWire || menuSource) && (
            <div
              className="canvas-context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              role="group"
              aria-label={menuWire ? '选择要连接的生成框' : '画布菜单'}
              onContextMenu={(event) => { event.preventDefault(); event.stopPropagation() }}
            >
              {!menuWire && <>
                <button type="button" onClick={uploadReferenceFromMenu}>
                  <UploadCloud size={15} />
                  上传图像
                </button>
                <button type="button" onClick={uploadReferenceVideoFromMenu}>
                  <Video size={15} />
                  上传参考视频
                </button>
              </>}
              <button type="button" onClick={() => addGenerationFromMenu('image')}
                disabled={menuSourceIsVideo} title={menuSourceIsVideo ? '图像生成需要图片素材' : undefined}>
                <ImageIcon size={15} />
                图像生成
              </button>
              <button type="button" onClick={() => addGenerationFromMenu('video')}>
                <Video size={15} />
                视频生成
              </button>
              {!menuWire && (
                <button type="button" onClick={addOutpaintFromMenu}>
                  <Expand size={15} />
                  AI扩图
                </button>
              )}
            </div>
          )}
          <div className="canvas-side-tools" role="group" aria-label="画布工具">
            <span className="canvas-tool-trigger">
              <button type="button" className="prompt-library-toggle" aria-expanded={showAssistant} aria-controls="canvas-assistant"
                title="打开 AI 创作助手" onClick={() => {
                  setShowPromptLibrary(false)
                  setShowAssistant(current => !current)
                }}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 30 30" fill="none"
                  stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3C7.6 3 2 7.7 2 14c0 3.1 1.3 5.7 3.7 7.7L4.2 27l6-2.8c1.5.5 3.1.8 4.8.8 7.4 0 13-4.7 13-11S22.4 3 15 3Z" />
                  <path d="M7 14v.2M11 11v6M15 9v10M19 11v6M23 14v.2" strokeWidth="2.3" />
                </svg>
                AI 助手
              </button>
            </span>
            <span className="canvas-tool-trigger">
              <button
                type="button"
                className="prompt-library-toggle"
                onClick={() => setShowPromptLibrary((current) => !current)}
                title="常用提示词"
                aria-expanded={showPromptLibrary}
                aria-controls="prompt-library-panel"
              >
                <BookOpen size={15} />
                提示词
              </button>
            </span>
            {showPromptLibrary && (
              <section id="prompt-library-panel" className="prompt-library-panel" aria-label="提示词库">
                <div className="prompt-library-head">
                  <div>
                    <strong>提示词库</strong>
                    <small>点击复制即可使用</small>
                  </div>
                  <button type="button" onClick={() => setShowPromptLibrary(false)} title="关闭提示词库">
                    <X size={15} />
                  </button>
                </div>
                <div className="prompt-library-grid">
                  {promptLibrary.map((item) => {
                    const copied = copiedPromptId === item.id
                    return (
                      <article className="prompt-library-card" key={item.id}>
                        <h3>{item.title}</h3>
                        <div className="prompt-library-content" tabIndex={0}>
                          {item.content}
                        </div>
                        <button
                          className={`prompt-copy-button ${copied ? 'copied' : ''}`}
                          type="button"
                          aria-label={`复制${item.title}提示词`}
                          onClick={() => void copyLibraryPrompt(item)}
                        >
                          {copied ? <Check size={14} /> : <Copy size={14} />}
                          {copied ? '已复制' : '复制提示词'}
                        </button>
                      </article>
                    )
                  })}
                </div>
              </section>
            )}
            <span className="canvas-tool-trigger">
              <button
                type="button"
                className="prompt-library-toggle"
                onClick={() => {
                  setShowPromptLibrary(false)
                  openNewModel3DStudio()
                }}
                title="打开 3D 模型预览"
                aria-label="打开 3D 模型预览"
              >
                <Box size={15} />
                3D 模型
              </button>
            </span>
            <span className="canvas-tool-trigger">
              <button
                type="button"
                className="prompt-library-toggle"
                onClick={() => {
                  setShowPromptLibrary(false)
                  setSketchSession({ nodeId: null })
                }}
                title="打开分层手绘画板"
                aria-label="打开分层手绘画板"
              >
                <Pencil size={15} />
                手绘画板
              </button>
            </span>
          </div>
        </div>
        {assistantData && <Suspense fallback={null}>
          <CanvasAssistant key={assistantProjectId} canvas={assistantData} project={assistantProjectId}
            provider={assistantProvider} ready={assistantProvider === 'openai' ? openAIReady : Boolean(assistantMartKey)}
            openAINotice={openAINotice}
            martKey={assistantProvider === 'apimart' ? assistantMartKey : ''} skills={assistantSkills}
            onSettings={() => openApiSettings('assistant')} onClose={() => setShowAssistant(false)} onUse={useAssistantPrompt} />
        </Suspense>}
      </section>

      {resultPreview && (
        <ResultMediaPreview media={resultPreview} versions={previewVersions} modelLabel={versionModelLabel}
          onViewVersion={viewAdjacentResult} onDismiss={() => setResultPreview(null)} />
      )}

      {versionDeletion && <DeleteVersionDialog number={versionDeletion.index + 1} message={versionDeletion.message}
        busy={Boolean(versionDeletion.busy)} cleanup={Boolean(versionDeletion.pendingAssets)}
        onConfirm={() => void confirmDeleteVersion()} onClose={() => setVersionDeletion(null)} />}

      {reversePromptTarget && reverseNode && !showSettings && (
        <ReversePromptStudio imageUrl={reversePromptTarget.imageUrl}
          caption={reversePromptTarget.versionIndex === undefined
            ? reverseNode.data.sourceName || reverseNode.data.title : `版本 ${reversePromptTarget.versionIndex + 1}`}
          savedText={(reversePromptTarget.versionIndex === undefined ? reverseNode.data.reversePrompt : reverseVersion?.reversePrompt) ?? ''}
          originalPrompt={reverseVersion ? reverseVersion.prompt : reverseNode.data.generationPrompt}
          configured={Boolean(reverseConfig?.apiKey?.trim())}
          onRun={signal => requestReversePrompt(reversePromptTarget.imageUrl, reverseConfig, signal)}
          onSave={saveReversePrompt} onClose={() => setReversePromptTarget(null)} onSettings={() => openApiSettings('generation')} />
      )}

      {lightDirectionNode && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLightDirectionNodeId(null)
          }}
        >
          <section
            className="light-direction-modal"
            role="dialog"
            aria-modal="true"
            aria-label="调整灯光方向"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <h2>调整灯光{lightVersions && ` · 版本 ${lightVersions.viewedIndex + 1}`}</h2>
                <p>拖动灯光图标设置产品高光方向，下一次生成时自动应用。</p>
              </div>
              <button type="button" onClick={() => setLightDirectionNodeId(null)} title="关闭" aria-label="关闭灯光调整">
                <X size={18} />
              </button>
            </div>
            <div className="light-direction-modal-body">
              <LightDirectionControl
                value={lightDirectionNode.data.lightDirection}
                disabled={lightDirectionNode.data.status === 'generating'}
                onChange={(direction) => changeNodeLightDirection(lightDirectionNode.id, direction)}
              />
              <p>
                {lightDirectionNode.data.kind === 'reference'
                  ? '该方向将传递给已连接的图像生成框。'
                  : '该方向将应用于此图像框下一次生成。'}
              </p>
            </div>
            <div className="light-direction-modal-actions">
              <button type="button" onClick={() => setLightDirectionNodeId(null)}>关闭</button>
              <button
                className="primary"
                type="button"
                disabled={
                  !lightSource?.imageUrl ||
                  !normalizeLightDirection(lightDirectionNode.data.lightDirection).enabled ||
                  lightDirectionNode.data.status === 'generating'
                }
                title={
                  !lightSource?.imageUrl
                    ? '请先上传或生成图片'
                    : !normalizeLightDirection(lightDirectionNode.data.lightDirection).enabled
                      ? '请先开启灯光或拖动灯光图标'
                      : '按当前灯光方向生成新图像'
                }
                onClick={() => void generateRelitImageFromNode(lightDirectionNode.id)}
              >
                <Wand2 size={14} />
                生成
              </button>
            </div>
          </section>
        </div>
      )}

      {groupDialog && (
        <div className="modal-backdrop" role="presentation">
          <section className="group-name-modal" role="dialog" aria-modal="true" aria-label={groupDialog.mode === 'create' ? '创建分组' : '重命名分组'}>
            <div className="modal-head">
              <div>
                <h2>{groupDialog.mode === 'create' ? '创建分组' : '重命名分组'}</h2>
                <p>
                  {groupDialog.mode === 'create'
                    ? `将 ${groupDialog.nodeIds.length} 个节点作为一个整体移动和删除。`
                    : '修改分组在画布上显示的名称。'}
                </p>
              </div>
              <button type="button" onClick={closeGroupDialog} title="关闭">
                <X size={18} />
              </button>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                submitGroupDialog()
              }}
            >
              <label className="group-name-field">
                <span>分组名称</span>
                <input
                  autoFocus
                  value={groupNameDraft}
                  maxLength={40}
                  onChange={(event) => setGroupNameDraft(event.target.value)}
                  placeholder="例如：产品主视觉"
                />
              </label>
              <div className="group-name-actions">
                <button type="button" onClick={closeGroupDialog}>取消</button>
                <button className="primary" type="submit" disabled={!groupNameDraft.trim()}>
                  {groupDialog.mode === 'create' ? '创建分组' : '保存名称'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {videoFinal && <SeedanceFinalDialog job={videoFinal.job} onRun={submitVideoFinal} onClose={() => setVideoFinal(null)} />}
      {videoEditSession && <Suspense fallback={<div className="modal-backdrop" role="status">正在加载片段编辑器…</div>}>
        <VideoEditStudio key={videoEditSession.sourceUrl} sourceUrl={videoEditSession.sourceUrl}
          resultUrl={videoEditSession.resultUrl} initial={videoEditSession.initial}
          onClose={() => setVideoEditSession(null)} onRun={submitVideoEdit} />
      </Suspense>}
      {outpaintSession && <OutpaintStudio key={outpaintSession.ownerId} session={outpaintSession} currentMode={apiConfig.mode} currentModel={apiConfig.model}
        onClose={() => setOutpaintSession(null)} onRun={runOutpaintFromStudio}/>}
      {elementEditSession && elementEditNode && (
        <Suspense fallback={<div className="modal-backdrop" role="status">正在加载元素编辑器…</div>}>
          <ElementEditStudio
            sourceImageUrl={elementEditSession.sourceImageUrl}
            sourceVersion={elementEditSession.sourceVersion}
            sourceName={elementEditNode.data.sourceName || elementEditNode.data.title}
            providerSelect={{
              value: elementEditSession.provider,
              options: apiModeOptions.filter(({ value }) => value !== 'mock' || apiConfig.mode === 'mock'),
              onChange: changeElementEditProvider,
            }}
            modelSelect={{
              value: elementEditSession.modelId,
              options: referenceEditModels(elementEditSession.provider).map(({ id, label }) => ({ value: id, label })),
              onChange: modelId => setElementEditSession(current => current && { ...current, modelId }),
            }}
            busy={isGenerating}
            onClose={() => setElementEditSession(null)}
            onGenerate={submitElementEdit}
          />
        </Suspense>
      )}

      {multiAngleSession && multiAngleNode && (
        <Suspense fallback={<div className="modal-backdrop" role="status">正在加载多角度编辑器…</div>}>
          <MultiAngleStudio
            sourceImageUrl={multiAngleSession.sourceImageUrl}
            sourceVersion={multiAngleSession.sourceVersion}
            sourceName={multiAngleNode.data.sourceName || multiAngleNode.data.title}
            models={providerImageModels(multiAngleConfig.mode) ?? imageGenerationModelOptions}
            initialModelId={multiAngleConfig.model}
            busy={isGenerating}
            onClose={() => setMultiAngleSession(null)}
            onGenerate={submitMultiAngle}
          />
        </Suspense>
      )}

      {upscaleSession && upscaleNode && <UpscaleStudioBoundary key={upscaleSession.nodeId} onClose={() => setUpscaleSession(null)}>
        <UpscaleStudio sourceImageUrl={upscaleSession.sourceImageUrl} sourceName={upscaleNode.data.sourceName || upscaleNode.data.title}
          sourceVersion={upscaleSession.sourceVersion}
          job={upscaleNode.data.upscaleJob} resultImageUrl={upscaleNode.data.upscaleJob ? upscaleNode.data.imageUrl : undefined}
          running={Boolean(upscaleProgress[upscaleNode.id])} progress={upscaleProgress[upscaleNode.id]} error={upscaleNode.data.upscaleJob ? upscaleNode.data.error : undefined}
          onRun={submitUpscale} onResume={() => { if (upscaleNode.data.upscaleJob) void finishUpscale(upscaleNode.id, upscaleNode.data.upscaleJob) }} onClose={() => setUpscaleSession(null)} onOpenApiSettings={() => openApiSettings('fal')} />
      </UpscaleStudioBoundary>}
      {layerSplitSession && layerSplitNode && (
        <Suspense fallback={<div className="modal-backdrop" role="status">正在加载图层拆分…</div>}>
          <LayerSplitStudio
            key={layerSplitSession.nodeId}
            sourceImageUrl={layerSplitSession.sourceImageUrl}
            sourceVersion={layerSplitSession.sourceVersion}
            sourceName={layerSplitNode.data.sourceName || layerSplitNode.data.title}
            document={layerSplitNode.data.layerDocument}
            job={layerSplitNode.data.layerSplitJob}
            running={Boolean(layerJobProgress[layerSplitNode.id])}
            progress={layerJobProgress[layerSplitNode.id]}
            error={layerSplitNode.data.error}
            fill={layerFillOptions(layerSplitNode)}
            fineDraft={fineDraftForVersion(layerSplitNode.data.fineLayerDraft, layerSplitSession.sourceVersion)}
            onFineDraft={saveFineLayerDraft}
            onCreateFine={createFineLayerResult}
            onRun={submitLayerSplit}
            onResume={() => { if (layerSplitNode.data.layerSplitJob) void finishLayerSplit(layerSplitNode.id, layerSplitNode.data.layerSplitJob, layerSplitSession.sourceImageUrl) }}
            onSave={saveLayerSplit}
            onExtract={extractLayerToCanvas}
            onClose={() => setLayerSplitSession(null)}
            onOpenApiSettings={provider => openApiSettings(provider === 'fal' ? 'fal' : 'generation', provider)}
          />
        </Suspense>
      )}
      {sketchSession && (
        <Suspense fallback={<div className="modal-backdrop" role="status">正在加载手绘画板…</div>}>
          <SketchStudio initialDocument={sketchSession.document} defaultModel={apiConfig.model} defaultResolution={apiConfig.imageSize} models={sketchModels} apiReady={apiConfig.mode === 'mock' || generationApiReady} onComplete={saveSketchToCanvas} onCancel={() => setSketchSession(null)} />
        </Suspense>
      )}
      {showModelStudio && (
        <Suspense
          fallback={(
            <div className="modal-backdrop" role="presentation">
              <section className="settings-modal" role="status" aria-label="正在加载 3D 预览器">
                <div className="modal-head">
                  <div>
                    <h2>正在加载 3D 预览器</h2>
                    <p>首次打开需要载入三维引擎。</p>
                  </div>
                  <Loader2 className="export-spinner" size={18} />
                </div>
              </section>
            </div>
          )}
        >
          <Model3DStudio
            onClose={closeModel3DStudio}
            initialScene={model3DEditSession.scene}
            sceneId={model3DEditSession.sceneId}
            onExport={addModelPreviewToCanvas}
          />
        </Suspense>
      )}

      {showSettings && (
        <ApiSettingsDialog tab={settingsTab} onTabChange={setSettingsTab} onClose={() => setShowSettings(false)}>
          {settingsTab === 'assistant' ? <AssistantSettings provider={assistantProvider} onProviderChange={changeAssistantProvider}
            openAIReady={openAIReady} openAINotice={openAINotice} martReady={Boolean(assistantMartKey)} onConfigure={provider => openApiSettings('generation', provider)}
            onClose={() => setShowSettings(false)} /> : settingsTab === 'fal' ? <FalSettings onSaved={() => setShowSettings(false)} /> : martKeyDraft !== null ? (
            <form onSubmit={event => {
              event.preventDefault()
              const config = normalizeApiConfig('apimart', { ...readStoredApiProfile('apimart'), apiKey: martKeyDraft.trim() })
              window.localStorage.setItem(apiProfileStorageKey('apimart'), JSON.stringify(config))
              setShowSettings(false)
            }}>
              <div className="settings-grid"><label className="field wide">
                <span>API Mart API Key</span>
                <input type="password" autoComplete="off" value={martKeyDraft} onChange={event => setMartKeyDraft(event.target.value)} />
              </label></div>
              <div className="modal-foot"><p>密钥保存在当前浏览器，供 API Mart 节点和编辑工具共用。</p><button type="submit">保存并返回</button></div>
            </form>
          ) : openAIKeyOnly || apiConfig.mode === 'openai' ? (
            <OpenAISettings session={openAISession} onClose={() => setShowSettings(false)}>
              {!openAIKeyOnly && generationFields}
            </OpenAISettings>
          ) : <>
            <div className="settings-grid">
              {generationFields}
              {apiConfig.mode === 'fal' && <div className="field wide"><FalServiceStatus onOpenSettings={() => setSettingsTab('fal')} /></div>}
              {apiConfig.mode === 'apimart' && (
                <label className="field wide">
                  <span>API Key</span>
                  <input
                    type="password"
                    value={apiConfig.apiKey}
                    onChange={(event) => updateApiConfig({ apiKey: event.target.value })}
                    placeholder="仅保存在当前浏览器 localStorage"
                  />
                </label>
              )}
            </div>

            <div className="modal-foot">
              <p>
                API Key 仅保存在当前浏览器，请求会通过本地代理发送以避免浏览器 CORS 限制。
              </p>
              <button type="button" onClick={() => setShowSettings(false)}>
                完成
              </button>
            </div>
          </>}
        </ApiSettingsDialog>
      )}
    </main>
  )
}
