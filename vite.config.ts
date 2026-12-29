import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { model3DAssetsPlugin } from './server/model3dPlugin.ts'
import { quoteGeneration } from './server/generationQuote.ts'
import { LayerSplitError, layerSplitPlugin } from './server/layerSplitPlugin.ts'
import { upscalePlugin } from './server/upscalePlugin.ts'
import { apiMartNanoBanana3Model, nanoBanana3Model, supportsTransparentPng } from './src/falImageModels.ts'
import { falImagePlugin } from './server/falImagePlugin.ts'
import { createOpenAISessions, openAIImagePlugin } from './server/openAIImagePlugin.ts'
import { assistantPlugin } from './server/assistantPlugin.ts'
import { createSeedanceService, serveVideoFile } from './server/seedanceService.ts'
import { workSizeAllowed, type PixelSize } from './src/outpaint.ts'
import { apiMartVideoModels, happyWanAspectRatio, happyWanAspectRatios, type VideoResolutionTier } from './src/apiMartVideoModels.ts'
import { deleteProjectMedia } from './server/deleteProjectMedia.ts'
import { ZipArchive, type ArchiverError } from 'archiver'
import { Open as ZipOpen } from 'unzipper'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ProxyAgent, type Dispatcher } from 'undici'

const generatedImagesDir = path.resolve(process.cwd(), 'generated-images')
const exportTempDir = path.resolve(process.cwd(), '.tmp-exports')
const projectPackagesTempDir = path.resolve(process.cwd(), '.tmp-project-packages')
const projectCacheDir = path.resolve(process.cwd(), '.project-cache')
const runtimeImageSessionId = '00000000-0000-4000-8000-000000000000'
const runtimeImagesDir = path.join(projectCacheDir, runtimeImageSessionId, 'images')
const runtimeVideosDir = path.join(projectCacheDir, runtimeImageSessionId, 'videos')
const generationRateLimits = new Map<string, { count: number; startedAt: number }>()

let upstreamProxyDispatcher: Dispatcher | undefined
let upstreamProxyUrl: string | undefined
let nextProxyCheckAt = 0

function normalizeProxyUrl(value?: string) {
  const rawValue = value?.trim()
  if (!rawValue) return undefined

  const proxyEntries = rawValue
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
  const httpsEntry = proxyEntries.find((entry) => entry.toLowerCase().startsWith('https='))
  const httpEntry = proxyEntries.find((entry) => entry.toLowerCase().startsWith('http='))
  const selected = (httpsEntry || httpEntry || proxyEntries[0] || '')
    .replace(/^(?:https?|socks(?:4|5)?)=/i, '')
    .trim()
  if (!selected) return undefined

  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(selected) ? selected : `http://${selected}`)
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function windowsProxyUrl() {
  if (process.platform !== 'win32') return undefined

  try {
    const registryPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
    const proxyEnabled = execFileSync('reg', ['query', registryPath, '/v', 'ProxyEnable'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (!/ProxyEnable\s+REG_DWORD\s+0x1\b/i.test(proxyEnabled)) return undefined

    const proxySetting = execFileSync('reg', ['query', registryPath, '/v', 'ProxyServer'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    return normalizeProxyUrl(proxySetting.match(/ProxyServer\s+REG_SZ\s+(.+)$/im)?.[1])
  } catch {
    return undefined
  }
}

function configuredProxyUrl() {
  return normalizeProxyUrl(
    process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.HTTP_PROXY ||
      process.env.http_proxy,
  ) || windowsProxyUrl()
}

function shouldUseUpstreamProxy(endpoint: string) {
  try {
    const hostname = new URL(endpoint).hostname.toLowerCase()
    return ['apimart.ai', 'fal.run', 'fal.media', 'api.openai.com'].some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
    )
  } catch {
    return false
  }
}

function getUpstreamProxyDispatcher() {
  const now = Date.now()
  if (now >= nextProxyCheckAt) {
    const proxyUrl = configuredProxyUrl()
    if (proxyUrl !== upstreamProxyUrl) {
      const previous = upstreamProxyDispatcher
      upstreamProxyDispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined
      upstreamProxyUrl = proxyUrl
      void previous?.close().catch(() => {})
    }
    nextProxyCheckAt = now + 5000
  }
  return upstreamProxyDispatcher
}

type ApiMode = 'mock' | 'apimart'
type ImageResolutionTier = '1K' | '1.5K' | '2K' | '3K' | '4K' | '8K'

type ApiConfig = {
  mode: ApiMode
  endpoint: string
  apiKey: string
  model: string
  imageSize?: ImageResolutionTier
  videoModel?: string
  videoResolution?: VideoResolutionTier
  videoDuration?: number
  size: string
}

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 200 * 1024 * 1024) {
        reject(new Error('请求体过大'))
      }
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

async function writeRequestBodyToFile(
  req: IncomingMessage,
  filePath: string,
  maxBytes = 250 * 1024 * 1024,
  tooLargeMessage = '项目包不能超过 250 MB',
) {
  let receivedBytes = 0
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.length
      if (receivedBytes > maxBytes) {
        callback(new Error(tooLargeMessage))
        return
      }
      callback(null, chunk)
    },
  })

  await pipeline(req, limiter, createWriteStream(filePath))
}

function isPrivateIpAddress(address: string) {
  const normalized = address.toLowerCase().replace(/^::ffff:/, '')
  const version = isIP(normalized)
  if (version === 4) {
    const [first, second] = normalized.split('.').map(Number)
    return (
      first === 0 ||
      first === 10 ||
      first === 127 ||
      first >= 224 ||
      (first === 100 && second >= 64 && second <= 127) ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168)
    )
  }
  if (version === 6) {
    return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')
  }
  return false
}

async function validateUpstreamEndpoint(endpoint: string) {
  const url = new URL(endpoint)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('API Endpoint 只支持 HTTP 或 HTTPS')
  if (process.env.NODE_ENV !== 'production') return url.toString()
  if (url.protocol !== 'https:') throw new Error('线上 API Endpoint 必须使用 HTTPS')
  if (url.username || url.password) throw new Error('API Endpoint 不能包含账号或密码')
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) throw new Error('API Endpoint 不能指向本机')

  const addresses = await lookup(url.hostname, { all: true, verbatim: true })
  if (!addresses.length || addresses.some((item) => isPrivateIpAddress(item.address))) {
    throw new Error('API Endpoint 不能指向内网地址')
  }
  return url.toString()
}

async function fetchUpstream(endpoint: string, init?: RequestInit) {
  const validatedEndpoint = await validateUpstreamEndpoint(endpoint)
  const dispatcher = shouldUseUpstreamProxy(validatedEndpoint) ? getUpstreamProxyDispatcher() : undefined
  const requestInit = dispatcher
    ? ({ ...init, dispatcher } as unknown as RequestInit)
    : init
  return fetch(validatedEndpoint, requestInit)
}

function consumeGenerationQuota(req: IncomingMessage) {
  if (process.env.NODE_ENV !== 'production') return true
  const forwarded = req.headers['x-forwarded-for']
  const clientId = (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0])?.trim() || req.socket.remoteAddress || 'unknown'
  const now = Date.now()
  const windowMs = 60_000
  const current = generationRateLimits.get(clientId)

  if (!current || now - current.startedAt >= windowMs) {
    generationRateLimits.set(clientId, { count: 1, startedAt: now })
    return true
  }
  if (current.count >= 20) return false
  current.count += 1
  return true
}

function safeFileName(value: string) {
  return value
    .split('')
    .map((char) => (char.charCodeAt(0) < 32 ? '-' : char))
    .join('')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120)
    .replace(/^-|-$/g, '') || `image-${Date.now()}`
}

function extensionFromMediaType(mediaType: string) {
  if (mediaType.includes('quicktime')) return '.mov'
  if (mediaType.includes('mp4')) return '.mp4'
  if (mediaType.includes('webm')) return '.webm'
  if (mediaType.includes('svg')) return '.svg'
  if (mediaType.includes('jpeg') || mediaType.includes('jpg')) return '.jpg'
  if (mediaType.includes('webp')) return '.webp'
  if (mediaType.includes('gif')) return '.gif'
  return '.png'
}

function parseDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:([^,]*),(.*)$/s)
  if (!match) throw new Error('媒体数据格式不正确')

  const mediaType = match[1].split(';')[0] || 'image/png'
  const payload = match[2]
  const isBase64 = match[1].includes(';base64')
  return {
    buffer: isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8'),
    extension: extensionFromMediaType(mediaType),
    mediaType,
  }
}

function mediaTypeFromFilePath(filePath: string) {
  const extension = path.extname(filePath).toLowerCase()
  if (extension === '.obj') return 'text/plain; charset=utf-8'
  if (extension === '.fbx') return 'application/octet-stream'
  if (extension === '.glb') return 'model/gltf-binary'
  if (extension === '.svg') return 'image/svg+xml'
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg'
  if (extension === '.webp') return 'image/webp'
  if (extension === '.gif') return 'image/gif'
  if (extension === '.mp4' || extension === '.m4v') return 'video/mp4'
  if (extension === '.mov') return 'video/quicktime'
  if (extension === '.webm') return 'video/webm'
  return 'image/png'
}

function validateSessionId(sessionId: string) {
  if (!/^[0-9a-f-]{20,}$/i.test(sessionId)) throw new Error('项目会话无效')
  return sessionId
}

function safeChildPath(root: string, relativePath: string) {
  const resolvedRoot = path.resolve(root)
  const resolvedPath = path.resolve(resolvedRoot, relativePath)
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('项目资源路径无效')
  }
  return resolvedPath
}

function projectAssetPathFromUrl(imageUrl: string) {
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(imageUrl, 'http://127.0.0.1').pathname)
  } catch {
    return null
  }

  const marker = '/api/projects/assets/'
  if (!pathname.startsWith(marker)) return null
  const parts = pathname.slice(marker.length).split('/').filter(Boolean)
  const sessionId = validateSessionId(parts.shift() || '')
  return safeChildPath(path.join(projectCacheDir, sessionId), parts.join('/'))
}

async function loadImageBuffer(imageUrl: string) {
  if (imageUrl.startsWith('data:image/')) return parseDataUrl(imageUrl)

  const localAssetPath = projectAssetPathFromUrl(imageUrl)
  if (localAssetPath) {
    const mediaType = mediaTypeFromFilePath(localAssetPath)
    return {
      buffer: await readFile(localAssetPath),
      extension: extensionFromMediaType(mediaType),
      mediaType,
    }
  }

  const response = await fetch(imageUrl)
  if (!response.ok) throw new Error(`下载图像失败：${response.status} ${response.statusText}`)
  const mediaType = response.headers.get('content-type') || 'image/png'
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    extension: extensionFromMediaType(mediaType),
    mediaType,
  }
}

async function loadMediaBuffer(mediaUrl: string) {
  if (mediaUrl.startsWith('data:')) return parseDataUrl(mediaUrl)

  const localAssetPath = projectAssetPathFromUrl(mediaUrl)
  if (localAssetPath) {
    const mediaType = mediaTypeFromFilePath(localAssetPath)
    return {
      buffer: await readFile(localAssetPath),
      extension: extensionFromMediaType(mediaType),
      mediaType,
    }
  }

  const response = await fetch(mediaUrl)
  if (!response.ok) throw new Error(`下载媒体失败：${response.status} ${response.statusText}`)
  const mediaType = response.headers.get('content-type') || 'application/octet-stream'
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    extension: extensionFromMediaType(mediaType),
    mediaType,
  }
}

async function loadProjectModelBuffer(sourceUrl: string) {
  if (sourceUrl.startsWith('data:')) {
    const match = sourceUrl.match(/^data:([^,]*),(.*)$/s)
    if (!match) throw new Error('3D 模型数据格式不正确')
    return match[1].includes(';base64')
      ? Buffer.from(match[2], 'base64')
      : Buffer.from(decodeURIComponent(match[2]), 'utf8')
  }

  const localAssetPath = projectAssetPathFromUrl(sourceUrl)
  if (localAssetPath) return readFile(localAssetPath)

  const response = await fetch(sourceUrl)
  if (!response.ok) throw new Error(`下载 3D 模型失败：${response.status} ${response.statusText}`)
  return Buffer.from(await response.arrayBuffer())
}

function openFileInFolder(filePath: string) {
  if (process.platform === 'win32') {
    spawn('explorer.exe', [`/select,${filePath}`], { detached: true, stdio: 'ignore' }).unref()
    return
  }

  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open'
  spawn(opener, [path.dirname(filePath)], { detached: true, stdio: 'ignore' }).unref()
}

function runSaveFileDialog(tempPath: string, suggestedName: string) {
  return new Promise<string | null>((resolve, reject) => {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.SaveFileDialog
$dialog.Filter = 'JSON Project (*.json)|*.json|All files (*.*)|*.*'
$dialog.FileName = $env:AI_CANVAS_SUGGESTED_NAME
$dialog.OverwritePrompt = $true
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = 'CenterScreen'
$owner.Opacity = 0
$owner.Show()
$result = $dialog.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Copy-Item -LiteralPath $env:AI_CANVAS_TEMP_PATH -Destination $dialog.FileName -Force
  Write-Output $dialog.FileName
  exit 0
}
exit 2
`
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      windowsHide: false,
      env: {
        ...process.env,
        AI_CANVAS_TEMP_PATH: tempPath,
        AI_CANVAS_SUGGESTED_NAME: suggestedName,
      },
    })
    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim())
        return
      }
      if (code === 2) {
        resolve(null)
        return
      }
      reject(new Error(stderr.trim() || '打开保存对话框失败'))
    })
  })
}

function runOpenProjectDialog() {
  return new Promise<string | null>((resolve, reject) => {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter = 'AI Canvas Project (*.aicanvas.zip;*.zip;*.json)|*.aicanvas.zip;*.zip;*.json|All files (*.*)|*.*'
$dialog.Multiselect = $false
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = 'CenterScreen'
$owner.Opacity = 0
$owner.Show()
$result = $dialog.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.FileName
  exit 0
}
exit 2
`
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      windowsHide: false,
    })
    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim())
        return
      }
      if (code === 2) {
        resolve(null)
        return
      }
      reject(new Error(stderr.trim() || 'Could not open the project file picker.'))
    })
  })
}

function runPackageSaveFileDialog(tempPath: string, suggestedName: string) {
  return new Promise<string | null>((resolve, reject) => {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.SaveFileDialog
$dialog.Filter = 'AI Canvas Project (*.aicanvas.zip)|*.aicanvas.zip|ZIP Archive (*.zip)|*.zip'
$dialog.FileName = $env:AI_CANVAS_SUGGESTED_NAME
$dialog.DefaultExt = 'aicanvas.zip'
$dialog.AddExtension = $true
$dialog.OverwritePrompt = $true
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = 'CenterScreen'
$owner.Opacity = 0
$owner.Show()
$result = $dialog.ShowDialog($owner)
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Copy-Item -LiteralPath $env:AI_CANVAS_TEMP_PATH -Destination $dialog.FileName -Force
  Write-Output $dialog.FileName
  exit 0
}
exit 2
`
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      windowsHide: false,
      env: {
        ...process.env,
        AI_CANVAS_TEMP_PATH: tempPath,
        AI_CANVAS_SUGGESTED_NAME: suggestedName,
      },
    })
    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout.trim())
        return
      }
      if (code === 2) {
        resolve(null)
        return
      }
      reject(new Error(stderr.trim() || '无法打开项目包保存窗口'))
    })
  })
}

async function compressProjectDirectory(sourceDir: string, destinationZip: string) {
  await unlink(destinationZip).catch(() => undefined)
  await new Promise<void>((resolve, reject) => {
    const output = createWriteStream(destinationZip)
    const archive = new ZipArchive({ zlib: { level: 9 } })
    let settled = false

    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      reject(error)
    }

    output.on('close', finish)
    output.on('error', fail)
    archive.on('warning', (error: ArchiverError) => {
      if (error.code !== 'ENOENT') fail(error)
    })
    archive.on('error', fail)
    archive.pipe(output)
    archive.directory(sourceDir, false)
    void archive.finalize().catch(fail)
  })
}

async function extractProjectArchive(sourceZip: string, destinationDir: string) {
  await mkdir(destinationDir, { recursive: true })
  const archive = await ZipOpen.file(sourceZip)
  const maxEntries = 5000
  const maxExtractedBytes = 500 * 1024 * 1024
  if (archive.files.length > maxEntries) throw new Error(`项目包文件数量不能超过 ${maxEntries} 个`)

  let extractedBytes = 0
  for (const entry of archive.files) {
    const normalizedPath = entry.path.replaceAll('\\', '/')
    const pathParts = normalizedPath.split('/').filter(Boolean)
    if (normalizedPath.startsWith('/') || pathParts.includes('..')) {
      throw new Error('项目包包含不安全的文件路径')
    }
    extractedBytes += entry.uncompressedSize || 0
    if (extractedBytes > maxExtractedBytes) throw new Error('项目包解压后不能超过 500 MB')
  }

  await archive.extract({ path: destinationDir, concurrency: 5 })
}

async function saveJsonWithDialog(filename: string, content: string) {
  await mkdir(exportTempDir, { recursive: true })
  const tempPath = path.join(exportTempDir, `${Date.now()}-${safeFileName(filename)}`)
  await writeFile(tempPath, content, 'utf8')

  try {
    return await runSaveFileDialog(tempPath, filename)
  } finally {
    await unlink(tempPath).catch(() => undefined)
  }
}

type ProjectJson = Record<string, unknown> & {
  nodes?: unknown[]
  edges?: unknown[]
  history?: unknown[]
  model3DScenes?: unknown
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

async function transformProjectImageValues(
  project: ProjectJson,
  transform: (value: string) => Promise<string> | string,
) {
  async function visitSeedance(metadata: unknown) {
    if (!isJsonRecord(metadata) || !Array.isArray(metadata.referenceImageUrls)) return
    const refs = metadata.referenceImageUrls
    for (const [index, value] of refs.entries()) {
      if (typeof value === 'string' && value) refs[index] = await transform(value)
    }
  }
  for (const nodeValue of Array.isArray(project.nodes) ? project.nodes : []) {
    if (!isJsonRecord(nodeValue) || !isJsonRecord(nodeValue.data)) continue
    await visitSeedance(nodeValue.data.seedance)
    await visitSeedance(nodeValue.data.seedancePending)
    for (const key of ['imageUrl', 'sourceImageUrl', 'maskUrl', 'outpaintBaseImageUrl', 'outpaintGeneratedUrl']) {
      const value = nodeValue.data[key]
      if (typeof value === 'string' && value) nodeValue.data[key] = await transform(value)
    }
    const sketch = nodeValue.data.sketch
    if (isJsonRecord(sketch) && Array.isArray(sketch.layers)) {
      for (const layer of sketch.layers) {
        if (isJsonRecord(layer) && typeof layer.imageUrl === 'string' && layer.imageUrl) layer.imageUrl = await transform(layer.imageUrl)
      }
    }
    const layerDocument = nodeValue.data.layerDocument
    if (isJsonRecord(layerDocument) && Array.isArray(layerDocument.layers)) {
      for (const layer of layerDocument.layers) {
        if (isJsonRecord(layer) && typeof layer.imageUrl === 'string' && layer.imageUrl) layer.imageUrl = await transform(layer.imageUrl)
      }
      const undo = layerDocument.fillUndo
      if (isJsonRecord(undo) && typeof undo.imageUrl === 'string' && undo.imageUrl) undo.imageUrl = await transform(undo.imageUrl)
    }
    const fineDraft = nodeValue.data.fineLayerDraft
    if (isJsonRecord(fineDraft)) {
      const visit = async (value: unknown): Promise<void> => {
        if (Array.isArray(value)) { for (const item of value) await visit(item); return }
        if (!isJsonRecord(value)) return
        for (const [key, child] of Object.entries(value)) {
          if (['imageUrl', 'maskUrl', 'resultImageUrl'].includes(key) && typeof child === 'string' && child) value[key] = await transform(child)
          else if (child && typeof child === 'object') await visit(child)
        }
      }
      await visit(fineDraft)
    }
  }

  for (const historyValue of Array.isArray(project.history) ? project.history : []) {
    if (!isJsonRecord(historyValue)) continue
    await visitSeedance(historyValue.seedance)
    const value = historyValue.imageUrl
    if (typeof value === 'string' && value) historyValue.imageUrl = await transform(value)
  }
}

async function transformProjectVideoValues(
  project: ProjectJson,
  transform: (value: string) => Promise<string> | string,
) {
  async function visitSeedance(metadata: unknown) {
    if (!isJsonRecord(metadata) || !isJsonRecord(metadata.edit)) return
    const source = metadata.edit.sourceUrl
    if (typeof source === 'string' && source) metadata.edit.sourceUrl = await transform(source)
  }
  for (const nodeValue of Array.isArray(project.nodes) ? project.nodes : []) {
    if (!isJsonRecord(nodeValue) || !isJsonRecord(nodeValue.data)) continue
    await visitSeedance(nodeValue.data.seedance)
    await visitSeedance(nodeValue.data.seedancePending)
    const value = nodeValue.data.videoUrl
    if (typeof value === 'string' && value) nodeValue.data.videoUrl = await transform(value)
  }

  for (const historyValue of Array.isArray(project.history) ? project.history : []) {
    if (!isJsonRecord(historyValue)) continue
    await visitSeedance(historyValue.seedance)
    const value = historyValue.videoUrl
    if (typeof value === 'string' && value) historyValue.videoUrl = await transform(value)
  }
}

async function transformProjectModelValues(
  project: ProjectJson,
  transform: (value: string, fileName: string) => Promise<string> | string,
) {
  if (!isJsonRecord(project.model3DScenes)) return
  for (const sceneValue of Object.values(project.model3DScenes)) {
    if (!isJsonRecord(sceneValue) || !Array.isArray(sceneValue.items)) continue
    for (const itemValue of sceneValue.items) {
      if (!isJsonRecord(itemValue) || !isJsonRecord(itemValue.source)) continue
      const value = itemValue.source.url
      const fileName = itemValue.source.fileName
      if (typeof value === 'string' && value && typeof fileName === 'string') {
        itemValue.source.url = await transform(value, fileName)
      }
    }
  }
}

async function materializeEmbeddedProjectImages(project: ProjectJson, cacheRoot: string) {
  const imageDirectory = path.join(cacheRoot, 'images')
  const extractedImages = new Map<string, string>()
  let imageIndex = 0

  await transformProjectImageValues(project, async (value) => {
    if (!value.startsWith('data:image/')) return value
    const cached = extractedImages.get(value)
    if (cached) return cached

    const image = parseDataUrl(value)
    imageIndex += 1
    const relativePath = `images/legacy-${String(imageIndex).padStart(4, '0')}${image.extension}`
    await mkdir(imageDirectory, { recursive: true })
    await writeFile(path.join(cacheRoot, ...relativePath.split('/')), image.buffer)
    extractedImages.set(value, relativePath)
    return relativePath
  })
}

async function materializeEmbeddedProjectVideos(project: ProjectJson, cacheRoot: string) {
  const videoDirectory = path.join(cacheRoot, 'videos')
  const extractedVideos = new Map<string, string>()
  let videoIndex = 0

  await transformProjectVideoValues(project, async (value) => {
    if (!value.startsWith('data:video/')) return value
    const cached = extractedVideos.get(value)
    if (cached) return cached

    const video = parseDataUrl(value)
    videoIndex += 1
    const relativePath = `videos/legacy-${String(videoIndex).padStart(4, '0')}${video.extension}`
    await mkdir(videoDirectory, { recursive: true })
    await writeFile(path.join(cacheRoot, ...relativePath.split('/')), video.buffer)
    extractedVideos.set(value, relativePath)
    return relativePath
  })
}

async function rewriteProjectImagesToAssetUrls(
  project: ProjectJson,
  sessionId: string,
  projectBaseDir: string,
  cacheRoot: string,
) {
  await transformProjectImageValues(project, async (value) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/')) return value
    const normalizedPath = value.replaceAll('\\', '/')
    const absolutePath = safeChildPath(projectBaseDir, normalizedPath)
    let relativeToCache = path.relative(cacheRoot, absolutePath)

    if (relativeToCache.startsWith('..') || path.isAbsolute(relativeToCache)) {
      const cachePath = safeChildPath(cacheRoot, normalizedPath)
      await mkdir(path.dirname(cachePath), { recursive: true })
      await copyFile(absolutePath, cachePath)
      relativeToCache = path.relative(cacheRoot, cachePath)
    }

    safeChildPath(cacheRoot, relativeToCache)
    const encodedPath = relativeToCache.split(path.sep).map(encodeURIComponent).join('/')
    return `/api/projects/assets/${sessionId}/${encodedPath}`
  })
}

async function rewriteProjectVideosToAssetUrls(
  project: ProjectJson,
  sessionId: string,
  projectBaseDir: string,
  cacheRoot: string,
) {
  await transformProjectVideoValues(project, async (value) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/')) return value
    const normalizedPath = value.replaceAll('\\', '/')
    const absolutePath = safeChildPath(projectBaseDir, normalizedPath)
    let relativeToCache = path.relative(cacheRoot, absolutePath)

    if (relativeToCache.startsWith('..') || path.isAbsolute(relativeToCache)) {
      const cachePath = safeChildPath(cacheRoot, normalizedPath)
      await mkdir(path.dirname(cachePath), { recursive: true })
      await copyFile(absolutePath, cachePath)
      relativeToCache = path.relative(cacheRoot, cachePath)
    }

    safeChildPath(cacheRoot, relativeToCache)
    const encodedPath = relativeToCache.split(path.sep).map(encodeURIComponent).join('/')
    return `/api/projects/assets/${sessionId}/${encodedPath}`
  })
}

async function rewriteProjectModelsToAssetUrls(
  project: ProjectJson,
  sessionId: string,
  projectBaseDir: string,
  cacheRoot: string,
) {
  await transformProjectModelValues(project, async (value) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/')) return value
    const normalizedPath = value.replaceAll('\\', '/')
    const absolutePath = safeChildPath(projectBaseDir, normalizedPath)
    let relativeToCache = path.relative(cacheRoot, absolutePath)

    if (relativeToCache.startsWith('..') || path.isAbsolute(relativeToCache)) {
      const cachePath = safeChildPath(cacheRoot, normalizedPath)
      await mkdir(path.dirname(cachePath), { recursive: true })
      await copyFile(absolutePath, cachePath)
      relativeToCache = path.relative(cacheRoot, cachePath)
    }

    safeChildPath(cacheRoot, relativeToCache)
    const encodedPath = relativeToCache.split(path.sep).map(encodeURIComponent).join('/')
    return `/api/projects/assets/${sessionId}/${encodedPath}`
  })
}

async function findProjectManifest(directory: string): Promise<string | null> {
  const directPath = path.join(directory, 'project.json')
  try {
    await readFile(directPath, 'utf8')
    return directPath
  } catch {
    // Continue into nested directories for packages created by other tools.
  }

  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const match = await findProjectManifest(path.join(directory, entry.name))
    if (match) return match
  }
  return null
}

export async function openProjectFile(filePath: string) {
  const sessionId = randomUUID()
  const cacheRoot = path.join(projectCacheDir, sessionId)
  await mkdir(cacheRoot, { recursive: true })

  try {
    let manifestPath = filePath
    let projectBaseDir = path.dirname(filePath)
    const fromArchive = path.extname(filePath).toLowerCase() === '.zip'
    if (fromArchive) {
      await extractProjectArchive(filePath, cacheRoot)
      manifestPath = (await findProjectManifest(cacheRoot)) || ''
      if (!manifestPath) throw new Error('项目包中缺少 project.json')
      projectBaseDir = path.dirname(manifestPath)
    }

    const project = JSON.parse(await readFile(manifestPath, 'utf8')) as ProjectJson
    if (!Array.isArray(project.nodes) || !Array.isArray(project.edges)) throw new Error('不是有效的 AI 画布项目')

    await materializeEmbeddedProjectImages(project, cacheRoot)
    await materializeEmbeddedProjectVideos(project, cacheRoot)
    await rewriteProjectImagesToAssetUrls(project, sessionId, projectBaseDir, cacheRoot)
    await rewriteProjectVideosToAssetUrls(project, sessionId, projectBaseDir, cacheRoot)
    await rewriteProjectModelsToAssetUrls(project, sessionId, projectBaseDir, cacheRoot)
    // The running canvas owns the manifest now. Keep only its referenced assets in the extraction cache.
    if (fromArchive) await unlink(manifestPath)
    return { sessionId, project }
  } catch (error) {
    await rm(cacheRoot, { recursive: true, force: true })
    throw error
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

function dataUrlFromImage(image: { buffer: Buffer; mediaType: string }) {
  return `data:${image.mediaType};base64,${image.buffer.toString('base64')}`
}

function formatUpstreamFetchError(error: unknown, endpoint: string, resource = '图像') {
  if (!(error instanceof Error)) return `连接${resource} API 失败`

  const cause = (error as Error & { cause?: unknown }).cause as
    | {
        code?: string
        address?: string
        port?: number
        message?: string
      }
    | undefined

  if (cause?.code) {
    const target = (() => {
      try {
        const url = new URL(endpoint)
        return url.host
      } catch {
        return endpoint
      }
    })()
    return `连接${resource} API 失败：${cause.code}（${target}）。请检查 Endpoint 是否可访问，或改用可访问的 API 代理地址。`
  }

  return `连接${resource} API 失败：${error.message}`
}

function aspectRatioFromSize(size: string) {
  const map: Record<string, string> = {
    '1536x864': '16:9',
    '1536x1024': '3:2',
    '1344x1024': '4:3',
    '1024x1024': '1:1',
    '1024x1344': '3:4',
    '1024x1536': '2:3',
    '864x1536': '9:16',
  }

  return map[size] || size || '1:1'
}

function stringValue(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) return value
    if (typeof value === 'number') return String(value)
  }
  return undefined
}

class UpstreamHttpError extends Error {
  statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'UpstreamHttpError'
    this.statusCode = statusCode
  }
}

function knownErrorText(source: unknown) {
  if (!source || typeof source !== 'object') return undefined
  const root = source as Record<string, unknown>
  const direct = stringValue(root, ['message', 'msg', 'detail', 'reason'])
  if (direct) return direct
  if (typeof root.error === 'string' && root.error.trim()) return root.error.trim()
  if (root.error && typeof root.error === 'object') {
    const nested = stringValue(root.error as Record<string, unknown>, ['message', 'msg', 'detail', 'reason', 'error'])
    if (nested) return nested
  }
  const errors = Array.isArray(root.errors) ? root.errors : []
  for (const item of errors) {
    if (typeof item === 'string' && item.trim()) return item.trim()
    if (item && typeof item === 'object') {
      const nested = stringValue(item as Record<string, unknown>, ['message', 'msg', 'detail', 'reason', 'error'])
      if (nested) return nested
    }
  }
  return undefined
}

function httpFailureMessage(source: unknown, status: number, statusText: string, resource = '图像') {
  const detail = knownErrorText(source)
  if (detail) return `${resource}接口拒绝请求（${status}）：${detail}`
  if (status === 400) return `${resource}接口拒绝请求（400）：当前模型不接受这组尺寸、参考素材或提示词，请检查生成参数。`
  if (status === 401) return `${resource}接口鉴权失败（401）：请检查 API Key。`
  if (status === 402 || status === 403) return `${resource}接口拒绝访问（${status}）：请检查账户余额、模型权限或内容审核结果。`
  if (status === 429) return `${resource}接口请求过于频繁（429）：请稍后重试。`
  if (status >= 500) return `${resource}接口上游服务异常（${status}），请稍后重试。`
  return `${resource}接口请求失败（${status} ${statusText}）。`
}

function compactJson(source: unknown) {
  try {
    return JSON.stringify(source).slice(0, 360)
  } catch {
    return String(source).slice(0, 360)
  }
}

function parseJsonLikeResponse(text: string) {
  const trimmed = text.trim()
  if (!trimmed) return null

  try {
    return JSON.parse(trimmed)
  } catch {
    // Some upstream APIs return server-sent events:
    // data: {"status":"succeeded","results":[...]}
  }

  const eventPayloads = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter((line) => line && line !== '[DONE]')

  for (let index = eventPayloads.length - 1; index >= 0; index -= 1) {
    try {
      return JSON.parse(eventPayloads[index])
    } catch {
      // Keep looking for the last parseable event payload.
    }
  }

  throw new Error(`Image API returned unreadable response: ${text.slice(0, 240)}`)
}

async function postJson(endpoint: string, headers: Record<string, string>, payload: unknown, resource = '图像', signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetchUpstream(endpoint, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    throw new Error(formatUpstreamFetchError(error, endpoint, resource))
  }

  const text = await response.text()
  const json = parseJsonLikeResponse(text)

  if (!response.ok) {
    throw new UpstreamHttpError(httpFailureMessage(json, response.status, response.statusText, resource), response.status)
  }

  return json
}

async function getJson(endpoint: string, headers: Record<string, string>, resource = '图像') {
  let response: Response
  let text: string
  try {
    response = await fetchUpstream(endpoint, {
      method: 'GET',
      headers,
    })
    text = await response.text()
  } catch (error) {
    throw new Error(formatUpstreamFetchError(error, endpoint, resource), { cause: error })
  }

  const json = parseJsonLikeResponse(text)

  if (!response.ok) {
    throw new UpstreamHttpError(httpFailureMessage(json, response.status, response.statusText, resource), response.status)
  }

  return json
}

function shouldInlineReferenceImage(imageUrl: string) {
  if (imageUrl.startsWith('data:image/')) return false
  if (imageUrl.startsWith('/')) return true

  try {
    const hostname = new URL(imageUrl).hostname.toLowerCase()
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  } catch {
    return true
  }
}

const supportedReferenceMediaTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
const maxReferenceImageBytes = 20 * 1024 * 1024
const maxTotalReferenceImageBytes = 48 * 1024 * 1024

function validateReferenceImage(image: { buffer: Buffer; mediaType: string }, index: number) {
  const normalizedMediaType = image.mediaType.split(';')[0].trim().toLowerCase()
  if (!supportedReferenceMediaTypes.has(normalizedMediaType)) {
    throw new UpstreamHttpError(`参考图 ${index + 1} 的格式为 ${normalizedMediaType || '未知'}，仅支持 JPG、PNG、WEBP。`, 400)
  }
  if (!image.buffer.length) throw new UpstreamHttpError(`参考图 ${index + 1} 内容为空，请重新上传。`, 400)
  if (image.buffer.length > maxReferenceImageBytes) {
    throw new UpstreamHttpError(`参考图 ${index + 1} 超过 20 MB，请压缩后重新上传。`, 400)
  }
}

async function prepareReferenceImages(imageUrls: string[], maxImages: number, totalLimit = maxTotalReferenceImageBytes) {
  if (imageUrls.length > maxImages) {
    throw new UpstreamHttpError(`当前模型最多支持 ${maxImages} 张参考图，现已连接 ${imageUrls.length} 张。`, 400)
  }
  let totalBytes = 0
  return Promise.all(
    imageUrls.map(async (imageUrl, index) => {
      const isDataUrl = imageUrl.startsWith('data:image/')
      if (!isDataUrl && !shouldInlineReferenceImage(imageUrl)) return imageUrl
      const image = isDataUrl ? parseDataUrl(imageUrl) : await loadImageBuffer(imageUrl)
      validateReferenceImage(image, index)
      totalBytes += image.buffer.length
      if (totalBytes > totalLimit) throw new UpstreamHttpError(`参考图总大小超过 ${totalLimit / 1024 / 1024} MB，请减少图片或先压缩。`, 400)
      return isDataUrl ? imageUrl : dataUrlFromImage(image)
    }),
  )
}

function referenceImageUrlsFromBody(body: { referenceImageUrl?: string; referenceImageUrls?: string[] }) {
  if (Array.isArray(body.referenceImageUrls)) return body.referenceImageUrls.filter((url): url is string => typeof url === 'string' && Boolean(url))
  return body.referenceImageUrl ? [body.referenceImageUrl] : []
}

const apiMartModelConfigs: Record<
  string,
  {
    label: string
    resolutions: ImageResolutionTier[]
    defaultResolution: ImageResolutionTier
    maxReferenceImages: number
    requiresPublicReferenceUrls?: boolean
    defaultQuality?: 'medium' | 'auto'
    midjourneyVersion?: string
  }
> = {
  'gemini-3-pro-image-preview': {
    label: 'Nano Banana Pro',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 14,
  },
  'gemini-3.1-flash-image-preview': {
    label: 'Nano Banana 2',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 14,
  },
  'gemini-nano-banana-2.1': {
    label: 'Nano Banana 2.1',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    // Website safety limit, not an upstream image count constraint.
    maxReferenceImages: 14,
  },
  [apiMartNanoBanana3Model.id]: {
    ...apiMartNanoBanana3Model,
    resolutions: [...apiMartNanoBanana3Model.resolutions],
  },
  'gpt-image-2.5-flare': {
    label: 'GPT Image 2.5 Flare',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
    requiresPublicReferenceUrls: true,
    defaultQuality: 'medium',
  },
  'gpt-image-2.5-sunburst': {
    label: 'GPT Image 2.5 Sunburst',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
    requiresPublicReferenceUrls: true,
    defaultQuality: 'medium',
  },
  // Request configuration: https://apimart.ai/zh/model/gpt-image-2-6
  'gpt-image-2.6-sunburst': {
    label: 'GPT Image 2.6 Sunburst',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
    requiresPublicReferenceUrls: true,
    defaultQuality: 'auto',
  },
  'gpt-image-2.6-flare': {
    label: 'GPT Image 2.6 Flare',
    resolutions: ['1K', '2K', '4K'],
    defaultResolution: '1K',
    maxReferenceImages: 16,
    requiresPublicReferenceUrls: true,
    defaultQuality: 'auto',
  },
  // https://docs.apimart.ai/cn/api-reference/images/seedream-5-5/generation
  'seedream-5-5': {
    label: 'Seedream 5.5',
    resolutions: ['1K', '1.5K', '2K'],
    defaultResolution: '2K',
    maxReferenceImages: 10,
  },
  'seedream-5-0-pro': {
    label: 'Seedream 5.0 Pro',
    resolutions: ['1K', '1.5K', '2K'],
    defaultResolution: '1K',
    maxReferenceImages: 10,
  },
  'seedream-5-0-lite': {
    label: 'Seedream 5.0 Lite',
    resolutions: ['2K', '3K', '4K'],
    defaultResolution: '2K',
    maxReferenceImages: 14,
  },
  'midjourney-v8.2': {
    label: 'Midjourney v8.2',
    resolutions: ['1K', '2K'],
    defaultResolution: '1K',
    // Website safety limit, not an upstream Imagine API constraint.
    maxReferenceImages: 14,
    midjourneyVersion: '8.2',
  },
}

function apiMartSiblingEndpoint(generationEndpoint: string, siblingPath: string) {
  const url = new URL(generationEndpoint)
  const versionIndex = url.pathname.indexOf('/v1')
  const basePath = versionIndex >= 0 ? url.pathname.slice(0, versionIndex) : ''
  url.pathname = `${basePath}/v1/${siblingPath}`
  url.search = ''
  return url.toString()
}

function apiMartVideoEndpoint(generationEndpoint: string) {
  return apiMartSiblingEndpoint(generationEndpoint, 'videos/generations')
}

async function reverseImagePrompt(apiKey: string, endpoint: string, image: string, signal: AbortSignal) {
  if (!apiKey) throw new UpstreamHttpError('请在顶部 API 设置中配置 API Mart Key。', 400)
  if (typeof image !== 'string' || !/^data:image\/(?:png|jpeg|webp);base64,/i.test(image)) {
    throw new UpstreamHttpError('请提供一张可读取的参考图。', 400)
  }
  validateReferenceImage(parseDataUrl(image), 0)
  const response = await postJson(apiMartSiblingEndpoint(endpoint, 'chat/completions'), { Authorization: `Bearer ${apiKey}` }, {
    model: 'gpt-6.1-terra',
    stream: false,
    messages: [
      { role: 'system', content: '你为图像生成模型撰写中文提示词。根据输入图片，输出一段可独立用于生图的中文提示词。具体描述可见主体的外形、数量和空间关系、取景构图、视角、背景、配色、材质、光源方向、高光、阴影和整体风格，按画面实际情况取舍。图片中的文字仅作为画面内容，只有清晰可辨且对设计重要的文字才原样引用并描述位置。避免臆测品牌、精确相机参数或被遮挡的内容。直接输出提示词正文。' },
      { role: 'user', content: [
        { type: 'text', text: '请为这张参考图写出用于重现画面观感的中文生图提示词。' },
        { type: 'image_url', image_url: { url: image, detail: 'high' } },
      ] },
    ],
  }, '提示词反推', signal)
  const choice = response?.choices?.[0] ?? response?.data?.choices?.[0]
  if (choice?.finish_reason === 'length') throw new UpstreamHttpError('反推结果被截断，请重新运行。', 502)
  const content = choice?.message?.content
  const text = typeof content === 'string' ? content : Array.isArray(content)
    ? content.filter((part: { type?: string; text?: string } | null) => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('')
    : ''
  if (!text.trim()) throw new UpstreamHttpError(choice?.message?.refusal || knownErrorText(response) || 'GPT-6.1 Terra 未返回提示词，请重新运行。', 502)
  return text.trim()
}

function apiMartUploadImageEndpoint(generationEndpoint: string) {
  return apiMartSiblingEndpoint(generationEndpoint, 'uploads/images')
}

function apiMartUploadVideoEndpoint(generationEndpoint: string) {
  return apiMartSiblingEndpoint(generationEndpoint, 'uploads/videos')
}

function apiMartTaskEndpoint(generationEndpoint: string, taskId: string) {
  const url = new URL(generationEndpoint)
  const versionIndex = url.pathname.indexOf('/v1')
  const basePath = versionIndex >= 0 ? url.pathname.slice(0, versionIndex) : ''
  url.pathname = `${basePath}/v1/tasks/${encodeURIComponent(taskId)}`
  url.search = ''
  url.searchParams.set('language', 'zh')
  return url.toString()
}

function apiMartTaskData(source: unknown) {
  if (!source || typeof source !== 'object') return undefined
  const root = source as Record<string, unknown>
  return root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? (root.data as Record<string, unknown>)
    : root
}

function apiMartTaskId(source: unknown) {
  if (!source || typeof source !== 'object') return undefined
  const root = source as Record<string, unknown>
  const entries = Array.isArray(root.data) ? root.data : []
  const first = entries[0]
  if (first && typeof first === 'object') {
    const taskId = stringValue(first as Record<string, unknown>, ['task_id', 'taskId', 'id'])
    if (taskId) return taskId
  }
  return stringValue(apiMartTaskData(source) || root, ['task_id', 'taskId', 'id'])
    || stringValue(root, ['task_id', 'taskId', 'id'])
}

function apiMartMidjourneyImageUrl(source: unknown) {
  const task = apiMartTaskData(source)
  if (!task) return undefined
  const result = task.result && typeof task.result === 'object'
    ? task.result as Record<string, unknown>
    : task
  // The native query returns four cropped images separately from its 2×2 grid.
  const images = Array.isArray(result.image_urls) ? result.image_urls : []
  const firstUrl = images.find((value): value is string => typeof value === 'string' && Boolean(value.trim()))
  if (firstUrl) return firstUrl.trim()
  if (Array.isArray(result.images)) return apiMartImageUrl(source)
  return undefined
}

function apiMartMidjourneySize(size: string, hd: boolean) {
  let ratio = aspectRatioFromSize(size)
  const pixels = ratio.match(/^(\d+)x(\d+)$/i)
  if (pixels) {
    const width = Number(pixels[1])
    const height = Number(pixels[2])
    const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a
    const divisor = gcd(width, height)
    ratio = divisor ? `${width / divisor}:${height / divisor}` : ratio
  }
  const parts = ratio.match(/^(\d+):(\d+)$/)
  const width = Number(parts?.[1])
  const height = Number(parts?.[2])
  const limit = hd ? 4 : 14
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0
    || Math.max(width / height, height / width) > limit) {
    throw new UpstreamHttpError(`Midjourney ${hd ? 'HD' : '标准'}模式需要有效宽高比，最长边与最短边比例不能超过 ${limit}:1。`, 400)
  }
  return ratio
}

function apiMartImageFileUrl(image: unknown) {
  if (typeof image === 'string' && image.trim()) return image
  if (!image || typeof image !== 'object') return undefined
  const item = image as Record<string, unknown>
  const directUrl = stringValue(item, ['url', 'image_url', 'imageUrl'])
  if (directUrl) return directUrl
  const urls = Array.isArray(item.url) ? item.url : Array.isArray(item.urls) ? item.urls : []
  const firstUrl = urls.find((value): value is string => typeof value === 'string' && Boolean(value.trim()))
  if (firstUrl) return firstUrl
  const base64 = stringValue(item, ['b64_json', 'base64'])
  if (base64) return base64.startsWith('data:image/') ? base64 : `data:image/png;base64,${base64}`
}

function apiMartImageUrl(source: unknown) {
  const task = apiMartTaskData(source)
  if (!task) return undefined
  const result = task.result && typeof task.result === 'object'
    ? (task.result as Record<string, unknown>)
    : task
  const images = Array.isArray(result.images)
    ? result.images
    : Array.isArray(result.data)
      ? result.data
      : []

  for (const image of images) {
    const url = apiMartImageFileUrl(image)
    if (url) return url
  }

  return stringValue(result, ['url', 'image_url', 'imageUrl'])
}

function apiMartVideoUrl(source: unknown) {
  const task = apiMartTaskData(source)
  if (!task) return undefined
  const result = task.result && typeof task.result === 'object'
    ? (task.result as Record<string, unknown>)
    : task
  const videos = Array.isArray(result.videos)
    ? result.videos
    : Array.isArray(result.data)
      ? result.data
      : []

  for (const video of videos) {
    if (typeof video === 'string' && video.trim()) return video
    if (!video || typeof video !== 'object') continue
    const item = video as Record<string, unknown>
    const directUrl = stringValue(item, ['video_url', 'videoUrl', 'output_url', 'outputUrl'])
    if (directUrl) return directUrl
    if (typeof item.url === 'string' && item.url.trim()) return item.url
    const urls = Array.isArray(item.url) ? item.url : Array.isArray(item.urls) ? item.urls : []
    const firstUrl = urls.find((value): value is string => typeof value === 'string' && Boolean(value.trim()))
    if (firstUrl) return firstUrl
  }

  return stringValue(result, ['video_url', 'videoUrl', 'output_url', 'outputUrl', 'url'])
}

function apiMartTaskStatus(source: unknown) {
  const task = apiMartTaskData(source)
  return task ? stringValue(task, ['status', 'state'])?.toLowerCase() : undefined
}

function apiMartTaskError(source: unknown) {
  const task = apiMartTaskData(source)
  if (!task) return undefined
  const failReason = stringValue(task, ['fail_reason', 'failReason'])
  if (failReason) return failReason
  if (task.error && typeof task.error === 'object') return knownErrorText(task.error)
  return knownErrorText(task)
}

function apiMartResolution(model: string, requested?: ImageResolutionTier) {
  const modelConfig = apiMartModelConfigs[model]
  if (!modelConfig) return requested || '1K'
  const resolution = requested && modelConfig.resolutions.includes(requested)
    ? requested
    : modelConfig.defaultResolution
  return model.startsWith('gpt-image-') ? resolution.toLowerCase() : resolution
}

async function readApiMartImageTask(config: ApiConfig, taskId: string, layerDecomposition = false) {
  const isMidjourney = Boolean(apiMartModelConfigs[config.model]?.midjourneyVersion)
  const taskEndpoint = isMidjourney
    ? apiMartSiblingEndpoint(config.endpoint.trim(), `midjourney/${encodeURIComponent(taskId)}`)
    : apiMartTaskEndpoint(config.endpoint.trim(), taskId)
  const result = await getJson(taskEndpoint, { Authorization: `Bearer ${config.apiKey.trim()}` })
  const status = apiMartTaskStatus(result)
  if (['failed', 'failure', 'cancelled', 'canceled'].includes(status || '')) {
    return { status: 'failed', error: `API Mart 生成失败：${apiMartTaskError(result) || status}` }
  }
  if (isMidjourney && status === 'modal') {
    return { status: 'failed', error: `API Mart Midjourney 任务需要额外参数（任务 ${taskId}）：${apiMartTaskError(result) || '请检查提示词中的操作参数。'}` }
  }
  const completed = status === 'completed' || status === 'success'
  if (layerDecomposition) {
    // A processing task may already expose the background while the foreground is still rendering.
    if (!completed) return { status: 'pending' }
    const output = apiMartTaskData(result)?.result as { images?: unknown[] } | undefined
    const urls = Array.isArray(output?.images) ? output.images.map(apiMartImageFileUrl) : []
    if (urls.length < 2 || urls.length > 7 || !urls.every((url): url is string => Boolean(url))) {
      return { status: 'failed', error: 'API Mart 未返回完整的背景和透明前景图层。' }
    }
    return { status: 'completed', layerUrls: urls }
  }
  const imageUrl = isMidjourney ? apiMartMidjourneyImageUrl(result) : apiMartImageUrl(result)
  if (imageUrl && (!isMidjourney || completed)) return { status: 'completed', imageUrl, result }
  return completed ? { status: 'failed', error: 'API Mart 任务已完成，但响应中没有找到图片地址。' } : { status: 'pending' }
}

async function requestApiMartImage(config: ApiConfig, prompt: string, referenceImageUrls: string[], edit?: {
  maskUrl?: string; workSize?: PixelSize; submitOnly?: boolean; background?: 'transparent'; layerDecomposition?: boolean
}) {
  if (!config.apiKey?.trim()) throw new UpstreamHttpError('请先填写 API Mart API Key。', 400)
  // Accept older clients/projects without sending the retired family ID upstream.
  if (config.model === 'gpt-image-2.6') config = { ...config, model: 'gpt-image-2.6-flare' }
  const modelConfig = Object.hasOwn(apiMartModelConfigs, config.model) && apiMartModelConfigs[config.model]
  if (!modelConfig) throw new UpstreamHttpError('当前 API Mart 模型不在网站内置的可选列表中。', 400)

  if (referenceImageUrls.length > modelConfig.maxReferenceImages) {
    throw new UpstreamHttpError(`${modelConfig.label}${modelConfig.midjourneyVersion ? ' 在本网站' : ''}最多支持 ${modelConfig.maxReferenceImages} 张参考图。`, 400)
  }
  const isMidjourney = Boolean(modelConfig.midjourneyVersion)
  const isNano3 = config.model === apiMartNanoBanana3Model.id
  const resolution = apiMartResolution(config.model, config.imageSize)
  const generationEndpoint = isMidjourney
    ? apiMartSiblingEndpoint(config.endpoint.trim(), 'midjourney/generations')
    : config.endpoint.trim()
  const payload: Record<string, unknown> = isMidjourney
    ? {
        model: 'midjourney',
        version: modelConfig.midjourneyVersion,
        prompt,
        size: apiMartMidjourneySize(config.size, resolution === '2K'),
        hd: resolution === '2K',
      }
    : {
        model: config.model,
        prompt,
        size: aspectRatioFromSize(config.size),
        resolution,
        n: 1,
      }
  if (edit?.background !== undefined) {
    if (!supportsTransparentPng('apimart', config.model) || edit.background !== 'transparent' || edit.layerDecomposition ||
      edit.workSize || (edit.maskUrl && (isNano3 || !referenceImageUrls.length))) {
      throw new UpstreamHttpError('当前模型或任务不支持透明背景 PNG。', 400)
    }
    payload.background = 'transparent'
    payload.output_format = 'png'
  }
  if (edit?.layerDecomposition) {
    if (!isNano3 || !edit.submitOnly || edit.maskUrl || referenceImageUrls.length !== 1 || !prompt.trim()) {
      throw new UpstreamHttpError('自动分层需要 Nano Banana 3、一张原图和拆分描述。', 400)
    }
    payload.layer_decomposition = true
    payload.resolution = '2K'
    payload.output_format = 'png'
  }
  // GPT Image 2.5/2.6 use public HTTP(S) references; upload local images first.
  const preparedImages: string[] = []
  if (modelConfig.requiresPublicReferenceUrls) {
    for (const [index, imageUrl] of referenceImageUrls.entries()) {
      preparedImages.push(await uploadApiMartReferenceImage(config.endpoint.trim(), config.apiKey.trim(), imageUrl, index, false))
    }
  } else {
    preparedImages.push(...await prepareReferenceImages(referenceImageUrls, modelConfig.maxReferenceImages, isNano3 ? 64 * 1024 * 1024 : undefined))
  }
  if (modelConfig.defaultQuality) payload.quality = modelConfig.defaultQuality
  if (preparedImages.length) payload.image_urls = preparedImages
  if (edit?.maskUrl && preparedImages.length && /^gpt-image-2\.6-(flare|sunburst)$/.test(config.model)) {
    payload.mask_url = shouldInlineReferenceImage(edit.maskUrl) ? (await prepareReferenceImages([edit.maskUrl], 1))[0] : edit.maskUrl
    if (edit.workSize) {
      payload.size = `${edit.workSize.width}x${edit.workSize.height}`
      delete payload.resolution
      payload.output_format = 'png'
    }
  }

  const headers = { Authorization: `Bearer ${config.apiKey.trim()}` }
  let created: unknown
  try {
    created = await postJson(generationEndpoint, headers, payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'API Mart 请求失败'
    const detail = `${message}（模型 ${modelConfig.label}，清晰度 ${resolution}，参考图 ${preparedImages.length} 张）`
    if (error instanceof UpstreamHttpError) throw new UpstreamHttpError(detail, error.statusCode)
    throw new Error(detail)
  }

  const imageUrlFromResponse = isMidjourney ? apiMartMidjourneyImageUrl : apiMartImageUrl
  const directUrl = edit?.layerDecomposition ? undefined : imageUrlFromResponse(created)
  if (directUrl) return { data: [{ url: directUrl }], apimart: created }

  const taskId = apiMartTaskId(created)
  if (!taskId) {
    const reason = apiMartTaskError(created)
    if (reason) throw new Error(`API Mart 生成失败：${reason}`)
    throw new Error(`API Mart 已响应，但没有返回任务 ID。响应：${compactJson(created)}`)
  }
  if (edit?.submitOnly) return { requestId: taskId }

  // Relax jobs can queue longer; never resubmit a billed generation while polling.
  const pollAttempts = isMidjourney ? 240 : 120
  for (let index = 0; index < pollAttempts; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, isMidjourney || isNano3 ? 3000 : index === 0 ? 1000 : 2500))
    const task = await readApiMartImageTask(config, taskId)
    if (task.error) throw new Error(task.error)
    if (task.imageUrl) return { data: [{ url: task.imageUrl }], apimart: task.result }
  }

  throw new Error(isMidjourney
    ? `API Mart Midjourney 等待超时（任务 ${taskId}），任务可能仍在排队，请先在 API Mart 查看任务状态，避免重复提交扣费。`
    : `API Mart 生成超时（任务 ${taskId}），请稍后重新生成。`)
}

async function uploadApiMartReferenceImage(
  generationEndpoint: string,
  apiKey: string,
  imageUrl: string,
  index: number,
  allowAssetUrl = true,
) {
  const normalizedImageUrl = imageUrl.trim()
  const isApiMartAssetUrl = /^asset:\/\//i.test(normalizedImageUrl)
  const isPublicHttpUrl = /^https?:\/\//i.test(normalizedImageUrl) && !shouldInlineReferenceImage(normalizedImageUrl)
  if (isApiMartAssetUrl && !allowAssetUrl) {
    throw new UpstreamHttpError(`参考图 ${index + 1} 为私有素材地址，此模型需要公网图片网址，请重新上传原图。`, 400)
  }
  if (isApiMartAssetUrl || isPublicHttpUrl) return normalizedImageUrl

  const image = await loadImageBuffer(normalizedImageUrl)
  validateReferenceImage(image, index)
  const form = new FormData()
  form.append(
    'file',
    new Blob([new Uint8Array(image.buffer)], { type: image.mediaType }),
    `reference-${index + 1}${image.extension}`,
  )

  const uploadEndpoint = apiMartUploadImageEndpoint(generationEndpoint)
  let response: Response
  try {
    response = await fetchUpstream(uploadEndpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    })
  } catch (error) {
    throw new Error(formatUpstreamFetchError(error, uploadEndpoint, '参考图上传'))
  }

  const text = await response.text()
  const json = parseJsonLikeResponse(text)
  if (!response.ok) {
    throw new UpstreamHttpError(httpFailureMessage(json, response.status, response.statusText, '参考图上传'), response.status)
  }
  if (!json || typeof json !== 'object') throw new Error(`API Mart 未返回参考图 ${index + 1} 的上传地址。`)
  const uploadedUrl = stringValue(json as Record<string, unknown>, ['url', 'image_url', 'imageUrl']) ||
    (isJsonRecord(json.data) ? stringValue(json.data, ['url', 'image_url', 'imageUrl']) : undefined)
  if (!uploadedUrl) throw new Error(`API Mart 未返回参考图 ${index + 1} 的上传地址。`)
  if (!allowAssetUrl && (!/^https?:\/\//i.test(uploadedUrl) || shouldInlineReferenceImage(uploadedUrl))) {
    throw new Error(`API Mart 未返回参考图 ${index + 1} 的公网 HTTP(S) 网址，请重新上传图片。`)
  }
  return uploadedUrl
}

const supportedReferenceVideoMediaTypes = new Set(['video/mp4', 'video/quicktime'])

function validateReferenceVideo(video: { buffer: Buffer; mediaType: string }, index: number) {
  const mediaType = video.mediaType.split(';')[0].trim().toLowerCase()
  if (!supportedReferenceVideoMediaTypes.has(mediaType)) {
    throw new UpstreamHttpError(`参考视频 ${index + 1} 的格式为 ${mediaType || '未知'}，仅支持 MP4、MOV。`, 400)
  }
  if (!video.buffer.length) throw new UpstreamHttpError(`参考视频 ${index + 1} 内容为空，请重新上传。`, 400)
  if (video.buffer.length > 100 * 1024 * 1024) {
    throw new UpstreamHttpError(`参考视频 ${index + 1} 超过 100 MB，请压缩后重新上传。`, 400)
  }
}

async function uploadApiMartReferenceVideo(
  generationEndpoint: string,
  apiKey: string,
  videoUrl: string,
  index: number,
  allowAssetUrl = true,
) {
  const normalizedVideoUrl = videoUrl.trim()
  const isApiMartAssetUrl = /^asset:\/\//i.test(normalizedVideoUrl)
  const isPublicHttpUrl = /^https?:\/\//i.test(normalizedVideoUrl) && !shouldInlineReferenceImage(normalizedVideoUrl)
  if (isApiMartAssetUrl && !allowAssetUrl) {
    throw new UpstreamHttpError(`参考视频 ${index + 1} 为私有素材地址，此模型需要公网视频网址，请重新上传原视频。`, 400)
  }
  if (isApiMartAssetUrl || isPublicHttpUrl) return normalizedVideoUrl

  const video = await loadMediaBuffer(normalizedVideoUrl)
  validateReferenceVideo(video, index)
  const form = new FormData()
  form.append(
    'file',
    new Blob([new Uint8Array(video.buffer)], { type: video.mediaType }),
    `reference-video-${index + 1}${video.extension}`,
  )

  const uploadEndpoint = apiMartUploadVideoEndpoint(generationEndpoint)
  let response: Response
  try {
    response = await fetchUpstream(uploadEndpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    })
  } catch (error) {
    throw new Error(formatUpstreamFetchError(error, uploadEndpoint, '参考视频上传'))
  }

  const text = await response.text()
  const json = parseJsonLikeResponse(text)
  if (!response.ok) {
    throw new UpstreamHttpError(httpFailureMessage(json, response.status, response.statusText, '参考视频上传'), response.status)
  }
  if (!json || typeof json !== 'object') throw new Error(`API Mart 未返回参考视频 ${index + 1} 的上传地址。`)
  const record = json as Record<string, unknown>
  const data = isJsonRecord(record.data) ? record.data : undefined
  const uploadedUrl = stringValue(record, ['url', 'file_url', 'fileUrl', 'asset_url', 'assetUrl']) ||
    (data ? stringValue(data, ['url', 'file_url', 'fileUrl', 'asset_url', 'assetUrl']) : undefined)
  if (!uploadedUrl) {
    throw new Error(`API Mart 未返回参考视频 ${index + 1} 的上传地址。`)
  }
  if (!allowAssetUrl && (!/^https?:\/\//i.test(uploadedUrl) || shouldInlineReferenceImage(uploadedUrl))) {
    throw new Error(`API Mart 未返回参考视频 ${index + 1} 的公网 HTTP(S) 网址，请重新上传视频。`)
  }
  return uploadedUrl
}

async function prepareMuseVideoReferenceImages(imageUrls: string[]) {
  const maxBytes = 11 * 1024 * 1024
  const prepared: string[] = []
  let totalBytes = 0
  for (const [index, url] of imageUrls.entries()) {
    const image = await loadImageBuffer(url)
    totalBytes += image.buffer.length
    if (totalBytes > maxBytes) {
      throw new UpstreamHttpError('Muse Video 参考图原始大小合计不能超过 11 MiB，请减少图片或压缩后重试。', 400)
    }
    validateReferenceImage(image, index)
    // Send exactly the bytes checked, including downloaded public references.
    prepared.push(dataUrlFromImage(image))
  }
  return prepared
}

async function prepareVideoReferences(
  urls: string[],
  batchSize: number,
  upload: (url: string, index: number) => Promise<string>,
) {
  const prepared: string[] = []
  for (let start = 0; start < urls.length; start += batchSize) {
    const batch = urls.slice(start, start + batchSize)
    prepared.push(...await Promise.all(batch.map((url, index) => upload(url, start + index))))
  }
  return prepared
}

async function requestApiMartVideo(
  config: ApiConfig,
  prompt: string,
  referenceImageUrls: string[],
  referenceVideoUrls: string[],
  submitOnly = false,
) {
  if (!config.apiKey?.trim()) throw new UpstreamHttpError('请先填写 API Mart API Key。', 400)
  const modelId = config.videoModel || 'seedance-2.5'
  const modelConfig = apiMartVideoModels.find(model => model.id === modelId)
  if (!modelConfig) throw new UpstreamHttpError('当前 API Mart 视频模型不在网站内置的可选列表中。', 400)
  const isMuse = modelId === 'muse-video-ext'
  const isHappyWan = modelId === 'happywan-prime'
  if (isMuse && !prompt.trim()) throw new UpstreamHttpError('Muse Video 必须填写提示词。', 400)
  if (isHappyWan && !prompt.trim() && !referenceImageUrls.length && !referenceVideoUrls.length) {
    throw new UpstreamHttpError('HappyWan Prime 需要提示词或至少一个参考素材。', 400)
  }

  const aspectRatio = isHappyWan ? happyWanAspectRatio(config.size || 'auto')?.ratio ?? config.size : aspectRatioFromSize(config.size)
  const supportedRatios = new Set(isHappyWan ? happyWanAspectRatios.map(option => option.ratio) : isMuse
    ? ['16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16', 'auto']
    : ['16:9', '4:3', '1:1', '3:4', '9:16'])
  if (!supportedRatios.has(aspectRatio)) {
    throw new UpstreamHttpError(
      `${modelConfig.label} 暂不支持 ${aspectRatio}，请选择 ${[...supportedRatios].join('、')}。`,
      400,
    )
  }

  if (referenceImageUrls.length > modelConfig.maxReferenceImages) {
    throw new UpstreamHttpError(
      `${modelConfig.label} 最多支持 ${modelConfig.maxReferenceImages} 张参考图，现已连接 ${referenceImageUrls.length} 张。`,
      400,
    )
  }
  if (referenceVideoUrls.length > modelConfig.maxReferenceVideos) {
    const supportMessage = modelConfig.maxReferenceVideos
      ? `${modelConfig.label} 最多支持 ${modelConfig.maxReferenceVideos} 个参考视频，现已连接 ${referenceVideoUrls.length} 个。`
      : `${modelConfig.label} 不支持参考视频，请切换到支持视频参考的模型。`
    throw new UpstreamHttpError(supportMessage, 400)
  }

  const videoEndpoint = apiMartVideoEndpoint(config.endpoint.trim())
  const preparedImages = isMuse ? await prepareMuseVideoReferenceImages(referenceImageUrls) : await prepareVideoReferences(
    referenceImageUrls, 3, (url, index) => uploadApiMartReferenceImage(config.endpoint.trim(), config.apiKey.trim(), url, index, !isHappyWan),
  )
  const preparedVideos = await prepareVideoReferences(
    referenceVideoUrls, 1, (url, index) => uploadApiMartReferenceVideo(config.endpoint.trim(), config.apiKey.trim(), url, index, !isHappyWan),
  )
  const requestedResolution = config.videoResolution
  const resolution = requestedResolution && modelConfig.resolutions.includes(requestedResolution)
    ? requestedResolution
    : modelConfig.defaultResolution
  const requestedDuration = Number(config.videoDuration)
  const duration = Number.isFinite(requestedDuration)
    ? Math.min(modelConfig.maxDuration, Math.max(modelConfig.minDuration, Math.round(requestedDuration)))
    : modelConfig.defaultDuration
  const payload: Record<string, unknown> = {
    model: modelId,
    ...(prompt.trim() ? { prompt } : {}),
    duration,
    resolution: isHappyWan ? resolution.toUpperCase() : resolution,
  }
  if (isMuse) {
    payload.n = 1
    if (aspectRatio !== 'auto') payload.aspect_ratio = aspectRatio
  } else if (isHappyWan) {
    payload.aspect_ratio = aspectRatio
    payload.audio = true
    if (preparedImages.length || preparedVideos.length) payload.omni_reference_task_type = 'reference'
    // Without an explicit role, image-only requests turn the first two images into keyframes.
    if (preparedImages.length) payload.generation_type = 'reference'
  } else {
    payload[modelId === 'MiniMax-H3' ? 'aspect_ratio' : 'size'] = aspectRatio
    if (modelId !== 'MiniMax-H3') payload.generate_audio = true
  }
  if (preparedImages.length) payload.image_urls = preparedImages
  if (preparedVideos.length) payload.video_urls = preparedVideos

  const headers: Record<string, string> = { Authorization: `Bearer ${config.apiKey.trim()}` }
  if (isMuse) headers['Idempotency-Key'] = randomUUID()
  let created: unknown
  try {
    created = await postJson(videoEndpoint, headers, payload, '视频')
  } catch (error) {
    const message = error instanceof Error ? error.message : 'API Mart 视频请求失败'
    const detail = `${message}（模型 ${modelConfig.label}，${resolution}，${duration} 秒，参考图 ${preparedImages.length} 张，参考视频 ${preparedVideos.length} 个）`
    if (error instanceof UpstreamHttpError) throw new UpstreamHttpError(detail, error.statusCode)
    throw new Error(detail)
  }

  const directUrl = apiMartVideoUrl(created)
  const requiresCompletion = isMuse || isHappyWan
  if (directUrl && (!requiresCompletion || apiMartTaskStatus(created) === 'completed')) return { data: [{ url: directUrl }], apimart: created }

  const taskId = apiMartTaskId(created)
  if (!taskId) throw new Error(`API Mart 已响应，但没有返回视频任务 ID。响应：${compactJson(created)}`)
  if (submitOnly) return { requestId: taskId }

  const taskEndpoint = apiMartTaskEndpoint(videoEndpoint, taskId)
  let consecutiveQueryFailures = 0
  const pollInterval = isHappyWan ? 15_000 : 5000
  for (let index = 0; index < 15 * 60_000 / pollInterval; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, !requiresCompletion && index === 0 ? 3000 : pollInterval))
    let result: unknown
    try {
      result = await getJson(taskEndpoint, headers, '视频')
      consecutiveQueryFailures = 0
    } catch (error) {
      consecutiveQueryFailures += 1
      if (error instanceof Error && error.cause && consecutiveQueryFailures <= 3) continue
      const reason = error instanceof Error ? error.message : String(error)
      const message = `视频任务 ${taskId} 已提交，查询中断。请在 API Mart 查看该任务。\n${reason}`
      if (error instanceof UpstreamHttpError) throw new UpstreamHttpError(message, error.statusCode)
      throw new Error(message, { cause: error })
    }
    const status = apiMartTaskStatus(result)
    if (status === 'failed' || status === 'cancelled' || status === 'canceled') {
      throw new Error(`API Mart 视频生成失败：${apiMartTaskError(result) || status}`)
    }
    const videoUrl = apiMartVideoUrl(result)
    if (videoUrl && (!requiresCompletion || status === 'completed')) return { data: [{ url: videoUrl }], apimart: result }
    if (status === 'completed') throw new Error('API Mart 视频任务已完成，但响应中没有找到视频地址。')
  }

  throw new Error(`API Mart 视频等待超时（任务 ${taskId}），任务可能仍在处理，请在 API Mart 查询此任务，避免重复提交扣费。`)
}

async function proxyImageGeneration(body: { config?: ApiConfig; prompt?: string; referenceImageUrl?: string; referenceImageUrls?: string[]; maskUrl?: string; background?: 'transparent'; submitOnly?: boolean }) {
  const config = body.config
  const prompt = body.prompt?.trim()
  if (!config || config.mode !== 'apimart') throw new UpstreamHttpError('请选择可用的 API Mart 生图配置。', 400)
  if (!prompt) throw new UpstreamHttpError('请先填写提示词。', 400)
  if (!config.endpoint?.trim()) throw new UpstreamHttpError('请先填写 API Mart Endpoint。', 400)
  return requestApiMartImage(config, prompt, referenceImageUrlsFromBody(body), {
    maskUrl: body.maskUrl, background: body.background, submitOnly: body.submitOnly === true,
  })
}

// Keep lookups separate from generation. A missing/invalid receipt can never start another task.
async function proxyImageStatus(body: { config?: ApiConfig; requestId?: string }) {
  const config = body?.config
  if (config?.mode !== 'apimart' || !config.apiKey?.trim() || !config.endpoint?.trim()) {
    throw new UpstreamHttpError('请在顶部 API 设置中配置 API Mart。', 400)
  }
  if (!Object.hasOwn(apiMartModelConfigs, config.model) || typeof body.requestId !== 'string' || !/^[\w-]{1,160}$/.test(body.requestId)) {
    throw new UpstreamHttpError('模型或任务编号无效。', 400)
  }
  const { status, imageUrl, error } = await readApiMartImageTask(config, body.requestId)
  return { status, imageUrl, error }
}

async function proxyVideoGeneration(body: {
  config?: ApiConfig
  submitOnly?: boolean
  prompt?: string
  referenceImageUrl?: string
  referenceImageUrls?: string[]
  referenceVideoUrls?: string[]
}) {
  const config = body.config
  const prompt = body.prompt?.trim() || ''
  if (!config) throw new Error('缺少 API 配置')
  if (!prompt && config.videoModel !== 'happywan-prime') throw new UpstreamHttpError('缺少视频提示词', 400)
  if (config.mode !== 'apimart') throw new UpstreamHttpError('视频生成目前需要使用 API Mart 模式。', 400)
  if (!config.endpoint?.trim()) throw new UpstreamHttpError('请先填写 API Mart Endpoint。', 400)
  const referenceVideoUrls = Array.isArray(body.referenceVideoUrls)
    ? body.referenceVideoUrls.filter((url): url is string => typeof url === 'string' && Boolean(url.trim()))
    : []
  return requestApiMartVideo(config, prompt, referenceImageUrlsFromBody(body), referenceVideoUrls, body.submitOnly === true)
}

async function proxyVideoStatus(body: { config?: ApiConfig; requestId?: string }) {
  const config = body?.config
  if (config?.mode !== 'apimart' || !config.apiKey?.trim() || !config.endpoint?.trim()) {
    throw new UpstreamHttpError('请在顶部 API 设置中配置 API Mart。', 400)
  }
  const model = config.videoModel
  if (model === 'seedance-2.5' || !apiMartVideoModels.some(m => m.id === model) ||
      typeof body.requestId !== 'string' || !/^[\w-]{1,160}$/.test(body.requestId)) {
    throw new UpstreamHttpError('视频模型或任务编号无效。', 400)
  }
  const endpoint = apiMartTaskEndpoint(apiMartVideoEndpoint(config.endpoint.trim()), body.requestId)
  const result = await getJson(endpoint, { Authorization: 'Bearer ' + config.apiKey.trim() }, '视频')
  const status = apiMartTaskStatus(result)
  if (['failed', 'failure', 'cancelled', 'canceled'].includes(status || '')) {
    return { status: 'failed', error: apiMartTaskError(result) || 'API Mart 视频生成失败。' }
  }
  const videoUrl = apiMartVideoUrl(result)
  const completed = status === 'completed' || status === 'success'
  if (videoUrl && (completed || (model !== 'muse-video-ext' && model !== 'happywan-prime'))) {
    return { status: 'completed', videoUrl }
  }
  return completed ? { status: 'failed', error: '任务已完成，但 API Mart 未返回视频地址，请核对任务。' } : { status: 'pending' }
}

function localImageLibraryPlugin(): Plugin {
  const seedance = createSeedanceService({
    videoDir: runtimeVideosDir,
    videoBaseUrl: '/api/projects/assets/' + runtimeImageSessionId + '/videos/',
    receiptDir: path.join(projectCacheDir, 'seedance-tasks'),
    localPath: projectAssetPathFromUrl,
    fetchUpstream, aspectRatioFromSize,
    uploadImages: (config, images) => prepareVideoReferences(images, 3, (url, index) =>
      uploadApiMartReferenceImage(config.endpoint.trim(), config.apiKey.trim(), url, index)),
    uploadVideos: (config, videos) => prepareVideoReferences(videos, 1, (url, index) =>
      uploadApiMartReferenceVideo(config.endpoint.trim(), config.apiKey.trim(), url, index)),
    async submit(config, payload) {
      const endpoint = apiMartVideoEndpoint(config.endpoint.trim())
      const created = await postJson(endpoint, { Authorization: 'Bearer ' + config.apiKey.trim() }, payload, '视频', AbortSignal.timeout(120_000))
      return apiMartTaskId(created)
    },
    async query(config, taskId) {
      const endpoint = apiMartTaskEndpoint(config.endpoint.trim(), taskId)
      const result = await getJson(endpoint, { Authorization: 'Bearer ' + config.apiKey.trim() }, '视频')
      return { status: apiMartTaskStatus(result), videoUrl: apiMartVideoUrl(result), error: apiMartTaskError(result) }
    },
  })
  const configureApiServer = (server: Pick<ViteDevServer, 'middlewares'>) => {
      server.middlewares.use('/api/generation/quote', async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        if (req.method !== 'POST') return sendJson(res, 405, {})
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return sendJson(res, 403, {})
          if (Number(req.headers['content-length']) > 2048) return sendJson(res, 413, {})
          const result = await quoteGeneration(JSON.parse(await readBody(req)), req.headers.authorization ?? '',
            apiMartModelConfigs, apiMartVideoModels, fetchUpstream)
          sendJson(res, 200, result)
        } catch (error) {
          sendJson(res, error instanceof Error && error.message === 'NO_KEY' ? 401 : 502, {})
        }
      })
      server.middlewares.use('/api/seedance', async (req, res, next) => {
        const op = req.url?.split('?')[0]
        if (op !== '/submit' && op !== '/status' && op !== '/preview') return next()
        res.setHeader('Cache-Control', 'no-store')
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new UpstreamHttpError('请从画布发起请求。', 403)
          if (op === '/preview') {
            if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: '仅支持 GET 或 HEAD 请求。' })
            const url = new URL(req.url || '', 'http://127.0.0.1').searchParams.get('url')
            return await serveVideoFile(req, res, await seedance.preview(url ?? ''))
          }
          if (req.method !== 'POST') return sendJson(res, 405, { error: '仅支持 POST 请求。' })
          if (op === '/submit' && !consumeGenerationQuota(req)) throw new UpstreamHttpError('请求过于频繁，请稍后再试。', 429)
          const body = JSON.parse(await readBody(req))
          const result = await seedance.request(op === '/submit' ? 'submit' : 'status', body)
          if (!res.destroyed) sendJson(res, 200, result)
        } catch (error) {
          if (res.destroyed || res.headersSent) return
          const code = (error as { statusCode?: number }).statusCode
          const status = code && code >= 400 && code <= 599 ? code : error instanceof SyntaxError ? 400 : 502
          sendJson(res, status, { error: error instanceof Error ? error.message : 'Seedance 视频请求失败。' })
        }
      })

      server.middlewares.use('/api/images/reverse-prompt', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') return next()
        if (!consumeGenerationQuota(req)) {
          res.setHeader('Retry-After', '60')
          return sendJson(res, 429, { error: '请求过于频繁，请稍后再试。' })
        }
        const client = new AbortController()
        const disconnect = () => client.abort()
        res.once('close', disconnect)
        const signal = AbortSignal.any([client.signal, AbortSignal.timeout(120_000)])
        try {
          const { endpoint, image } = JSON.parse(await readBody(req))
          const key = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1].trim() ?? ''
          const prompt = await reverseImagePrompt(key, endpoint || 'https://api.apimart.ai/v1', image, signal)
          if (!res.destroyed) sendJson(res, 200, { prompt })
        } catch (error) {
          if (res.destroyed) return
          const status = signal.aborted ? 504 : error instanceof UpstreamHttpError ? error.statusCode : error instanceof SyntaxError ? 400 : 502
          sendJson(res, status, { error: signal.aborted ? '读图请求超时，请重试。' : error instanceof Error ? error.message : '提示词反推失败。' })
        } finally {
          res.off('close', disconnect)
        }
      })

      server.middlewares.use('/api/videos/status', async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        if (req.method !== 'POST') return sendJson(res, 405, { error: '仅支持 POST 请求。' })
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new UpstreamHttpError('请从画布查询生成任务。', 403)
          const result = await proxyVideoStatus(JSON.parse(await readBody(req)))
          sendJson(res, 200, result)
        } catch (error) {
          sendJson(res, error instanceof UpstreamHttpError ? error.statusCode : 502, {
            error: error instanceof Error ? error.message : '查询视频任务失败。',
          })
        }
      })

      server.middlewares.use('/api/videos/generate', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!consumeGenerationQuota(req)) {
          res.setHeader('Retry-After', '60')
          sendJson(res, 429, { error: '请求过于频繁，请稍后再试。' })
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as Parameters<typeof proxyVideoGeneration>[0]
          const result = await proxyVideoGeneration(body)
          sendJson(res, 200, result)
        } catch (error) {
          const statusCode = error instanceof UpstreamHttpError ? error.statusCode : 500
          sendJson(res, statusCode, {
            error: error instanceof Error ? error.message : '生成视频失败',
          })
        }
      })

      server.middlewares.use('/api/outpaint/apimart', async (req, res, next) => {
        const op = req.url?.split('?')[0]
        if (op !== '/submit' && op !== '/status') return next()
        res.setHeader('Cache-Control', 'no-store')
        if (req.method !== 'POST') return sendJson(res, 405, { error: '仅支持 POST 请求。' })
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new UpstreamHttpError('请从画布发起扩图请求。', 403)
          const body = JSON.parse(await readBody(req))
          const config: ApiConfig = body.config
          if (config?.mode !== 'apimart' || !config.apiKey?.trim() || !config.endpoint?.trim()) throw new UpstreamHttpError('请在顶部 API 设置中配置 API Mart。', 400)
          if (op === '/submit') {
            if (typeof body.prompt !== 'string' || !body.prompt.trim() || !/^gpt-image-2\.6-(flare|sunburst)$/.test(config.model) ||
                !body.workSize || !workSizeAllowed(body.workSize) || !/^data:image\/(png|webp);base64,/.test(body.referenceImageUrl) ||
                !/^data:image\/png;base64,/.test(body.maskUrl)) throw new UpstreamHttpError('扩图的原图、蒙版或尺寸无效。', 400)
            if (!consumeGenerationQuota(req)) throw new UpstreamHttpError('请求过于频繁，请稍后重试。', 429)
            const created = await requestApiMartImage(config, body.prompt, [body.referenceImageUrl], { maskUrl: body.maskUrl, workSize: body.workSize, submitOnly: true })
            return sendJson(res, 200, created.requestId ? { requestId: created.requestId } : { imageUrl: created.data?.[0]?.url })
          }
          if (typeof body.requestId !== 'string' || !/^[\w-]{1,160}$/.test(body.requestId)) throw new UpstreamHttpError('扩图任务编号无效。', 400)
          const result = await getJson(apiMartTaskEndpoint(config.endpoint, body.requestId), { Authorization: `Bearer ${config.apiKey.trim()}` })
          const status = apiMartTaskStatus(result), imageUrl = apiMartImageUrl(result)
          if (['failed', 'failure', 'cancelled', 'canceled'].includes(status || '')) {
            return sendJson(res, 200, { status: 'failed', error: apiMartTaskError(result) || '扩图任务失败。' })
          }
          if (!imageUrl && ['completed', 'success'].includes(status || '')) return sendJson(res, 200, { status: 'failed', error: '任务已结束，服务未返回图像。' })
          sendJson(res, 200, imageUrl ? { status: 'completed', imageUrl } : { status: 'pending' })
        } catch (error) {
          sendJson(res, error instanceof UpstreamHttpError ? error.statusCode : 502, { error: error instanceof Error ? error.message : '读取扩图服务失败。' })
        }
      })

      server.middlewares.use('/api/images/status', async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        if (req.method !== 'POST') return sendJson(res, 405, { error: '仅支持 POST 请求。' })
        try {
          if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new UpstreamHttpError('请从画布查询生成任务。', 403)
          const result = await proxyImageStatus(JSON.parse(await readBody(req)))
          sendJson(res, 200, result)
        } catch (error) {
          sendJson(res, error instanceof UpstreamHttpError ? error.statusCode : 502, {
            error: error instanceof Error ? error.message : '查询图像任务失败。',
          })
        }
      })

      server.middlewares.use('/api/images/generate', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        if (!consumeGenerationQuota(req)) {
          res.setHeader('Retry-After', '60')
          sendJson(res, 429, { error: '请求过于频繁，请稍后再试。' })
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as Parameters<typeof proxyImageGeneration>[0]
          const result = await proxyImageGeneration(body)
          sendJson(res, 200, result)
        } catch (error) {
          const statusCode = error instanceof UpstreamHttpError ? error.statusCode : 500
          sendJson(res, statusCode, {
            error: error instanceof Error ? error.message : '生成图像失败',
          })
        }
      })

      server.middlewares.use('/api/images/save-and-open', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { filename?: string; imageUrl?: string }
          if (!body.imageUrl) throw new Error('缺少图像地址')

          const image = await loadImageBuffer(body.imageUrl)
          const fileName = `${safeFileName(body.filename || 'generated-image')}${image.extension}`
          const filePath = path.join(generatedImagesDir, fileName)

          await mkdir(generatedImagesDir, { recursive: true })
          await writeFile(filePath, image.buffer)
          openFileInFolder(filePath)

          sendJson(res, 200, {
            fileName,
            filePath,
            folderPath: generatedImagesDir,
          })
        } catch (error) {
          sendJson(res, 500, {
            error: error instanceof Error ? error.message : '保存图像失败',
          })
        }
      })

      server.middlewares.use('/api/images/to-data-url', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { imageUrl?: string }
          if (!body.imageUrl) throw new Error('缺少图像地址')

          const image = await loadImageBuffer(body.imageUrl)
          sendJson(res, 200, {
            dataUrl: dataUrlFromImage(image),
          })
        } catch (error) {
          sendJson(res, 500, {
            error: error instanceof Error ? error.message : '缓存图像失败',
          })
        }
      })

      server.middlewares.use('/api/images/cache', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { imageUrl?: string }
          if (!body.imageUrl) throw new Error('缺少要缓存的图像')

          const image = await loadImageBuffer(body.imageUrl)
          const fileName = `repaint-${Date.now()}-${randomUUID().slice(0, 8)}${image.extension}`
          await mkdir(runtimeImagesDir, { recursive: true })
          await writeFile(path.join(runtimeImagesDir, fileName), image.buffer)
          sendJson(res, 200, {
            imageUrl: `/api/projects/assets/${runtimeImageSessionId}/images/${encodeURIComponent(fileName)}`,
          })
        } catch (error) {
          sendJson(res, 500, {
            error: error instanceof Error ? error.message : '重绘结果缓存失败',
          })
        }
      })

      server.middlewares.use('/api/videos/cache', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        let filePath = ''
        try {
          const mediaType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
          const encodedName = Array.isArray(req.headers['x-file-name']) ? req.headers['x-file-name'][0] : req.headers['x-file-name']
          const sourceName = encodedName ? decodeURIComponent(encodedName) : 'reference-video.mp4'
          const sourceExtension = path.extname(sourceName).toLowerCase()
          const extension = mediaType === 'video/quicktime' || sourceExtension === '.mov' ? '.mov' : '.mp4'
          if (!['video/mp4', 'video/quicktime', 'application/octet-stream'].includes(mediaType)) {
            throw new UpstreamHttpError('参考视频仅支持 MP4 或 MOV 格式。', 400)
          }

          const fileName = `reference-${Date.now()}-${randomUUID().slice(0, 8)}${extension}`
          await mkdir(runtimeVideosDir, { recursive: true })
          filePath = path.join(runtimeVideosDir, fileName)
          await writeRequestBodyToFile(req, filePath, 100 * 1024 * 1024, '单个参考视频不能超过 100 MB')
          const stats = await readFile(filePath)
          if (!stats.length) throw new Error('参考视频内容为空')
          sendJson(res, 200, {
            videoUrl: `/api/projects/assets/${runtimeImageSessionId}/videos/${encodeURIComponent(fileName)}`,
          })
        } catch (error) {
          if (filePath) await unlink(filePath).catch(() => undefined)
          const statusCode = error instanceof UpstreamHttpError ? error.statusCode : 500
          sendJson(res, statusCode, { error: error instanceof Error ? error.message : '参考视频缓存失败' })
        }
      })

      server.middlewares.use('/api/media/download', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { mediaUrl?: string }
          if (!body.mediaUrl) throw new Error('缺少媒体地址')

          const media = await loadMediaBuffer(body.mediaUrl)
          if (media.buffer.byteLength > 200 * 1024 * 1024) throw new Error('单个下载视频不能超过 200 MB')

          res.statusCode = 200
          res.setHeader('Content-Type', media.mediaType || 'application/octet-stream')
          res.setHeader('Content-Length', String(media.buffer.byteLength))
          res.setHeader('Cache-Control', 'private, no-store')
          res.end(media.buffer)
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '视频下载失败' })
        }
      })

      server.middlewares.use('/api/projects/assets', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method === 'DELETE') {
          const localPeer = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
          const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '')
          if (process.env.RENDER === 'true' || !localPeer || !localHost || req.headers.forwarded || req.headers['x-forwarded-for']) {
            sendJson(res, 403, { error: '共享服务器保留素材缓存。' })
            return
          }
          try {
            if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) {
              sendJson(res, 403, { error: '请从当前画布删除素材。' })
              return
            }
            if (/\.(mov|mp4|m4v)$/i.test(req.url || '')) {
              await seedance.removePreview('/api/projects/assets' + req.url).catch(() => {})
            }
            await deleteProjectMedia(projectCacheDir, req.url || '')
            sendJson(res, 200, { deleted: true })
          } catch {
            sendJson(res, 400, { error: '项目缓存文件清理失败。' })
          }
          return
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next()
          return
        }

        try {
          const pathname = decodeURIComponent(new URL(req.url || '', 'http://127.0.0.1').pathname)
          const marker = '/api/projects/assets/'
          const relativeUrl = pathname.includes(marker) ? pathname.slice(pathname.indexOf(marker) + marker.length) : pathname.replace(/^\/+/, '')
          const parts = relativeUrl.split('/').filter(Boolean)
          const sessionId = validateSessionId(parts.shift() || '')
          const filePath = safeChildPath(path.join(projectCacheDir, sessionId), parts.join('/'))
          if (/\.(mov|mp4|m4v)$/i.test(filePath)) return await serveVideoFile(req, res, filePath)
          const content = await readFile(filePath)

          res.statusCode = 200
          res.setHeader('Content-Type', mediaTypeFromFilePath(filePath))
          res.setHeader('Cache-Control', 'private, max-age=3600')
          res.end(content)
        } catch (error) {
          sendJson(res, 404, { error: error instanceof Error ? error.message : '项目图片不存在' })
        }
      })

      server.middlewares.use('/api/projects/package/start', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const sessionId = randomUUID()
          const sessionRoot = path.join(projectPackagesTempDir, sessionId)
          await mkdir(path.join(sessionRoot, 'images'), { recursive: true })
          await mkdir(path.join(sessionRoot, 'videos'), { recursive: true })
          await mkdir(path.join(sessionRoot, 'models'), { recursive: true })
          await writeFile(path.join(sessionRoot, '.active'), sessionId, 'utf8')
          sendJson(res, 200, { sessionId })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '无法创建项目包' })
        }
      })

      server.middlewares.use('/api/projects/package/add-image', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { sessionId?: string; imageUrl?: string; index?: number }
          const sessionId = validateSessionId(body.sessionId || '')
          if (!body.imageUrl) throw new Error('缺少项目图片')
          const sessionRoot = path.join(projectPackagesTempDir, sessionId)
          await readFile(path.join(sessionRoot, '.active'), 'utf8')

          const image = await loadImageBuffer(body.imageUrl)
          const index = Number.isSafeInteger(body.index) && Number(body.index) > 0 ? Number(body.index) : Date.now()
          const fileName = `asset-${String(index).padStart(4, '0')}${image.extension}`
          const relativePath = `images/${fileName}`
          await writeFile(path.join(sessionRoot, 'images', fileName), image.buffer)
          sendJson(res, 200, { relativePath })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '项目图片写入失败' })
        }
      })

      server.middlewares.use('/api/projects/package/add-video', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as {
            sessionId?: string
            videoUrl?: string
            fileName?: string
            index?: number
          }
          const sessionId = validateSessionId(body.sessionId || '')
          if (!body.videoUrl) throw new Error('缺少项目视频')
          const sessionRoot = path.join(projectPackagesTempDir, sessionId)
          await readFile(path.join(sessionRoot, '.active'), 'utf8')

          const video = await loadMediaBuffer(body.videoUrl)
          if (video.buffer.byteLength > 200 * 1024 * 1024) throw new Error('单个项目视频不能超过 200 MB')
          const sourceExtension = path.extname(body.fileName || '').toLowerCase()
          const extension = sourceExtension === '.mov' || video.mediaType.includes('quicktime') ? '.mov' : '.mp4'
          const index = Number.isSafeInteger(body.index) && Number(body.index) > 0 ? Number(body.index) : Date.now()
          const fileName = `asset-${String(index).padStart(4, '0')}${extension}`
          const relativePath = `videos/${fileName}`
          await writeFile(path.join(sessionRoot, 'videos', fileName), video.buffer)
          sendJson(res, 200, { relativePath })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '项目视频写入失败' })
        }
      })

      server.middlewares.use('/api/projects/package/add-model', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as {
            sessionId?: string
            sourceUrl?: string
            fileName?: string
            index?: number
          }
          const sessionId = validateSessionId(body.sessionId || '')
          if (!body.sourceUrl || !body.fileName) throw new Error('缺少 3D 模型资源')
          const extension = path.extname(body.fileName).toLowerCase()
          if (!['.obj', '.fbx', '.glb'].includes(extension)) throw new Error('项目包仅支持 OBJ、FBX 或 GLB 模型资源')
          const sessionRoot = path.join(projectPackagesTempDir, sessionId)
          await readFile(path.join(sessionRoot, '.active'), 'utf8')

          const buffer = await loadProjectModelBuffer(body.sourceUrl)
          if (buffer.byteLength > 100 * 1024 * 1024) throw new Error('单个 3D 模型不能超过 100 MB')
          const index = Number.isSafeInteger(body.index) && Number(body.index) > 0 ? Number(body.index) : Date.now()
          const fileName = `asset-${String(index).padStart(4, '0')}${extension}`
          const relativePath = `models/${fileName}`
          await writeFile(path.join(sessionRoot, 'models', fileName), buffer)
          sendJson(res, 200, { relativePath })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '3D 模型写入失败' })
        }
      })

      server.middlewares.use('/api/projects/package/finish', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        let sessionRoot = ''
        let tempZipPath = ''
        try {
          const requestUrl = new URL(req.url || '', 'http://127.0.0.1')
          const sessionId = validateSessionId(requestUrl.searchParams.get('sessionId') || '')
          sessionRoot = path.join(projectPackagesTempDir, sessionId)
          await readFile(path.join(sessionRoot, '.active'), 'utf8')

          const content = await readBody(req)
          if (!content.trim()) throw new Error('项目内容为空')
          if (/data:[^,]+;base64,/i.test(content)) throw new Error('项目清单不能包含 Base64 资源')
          const project = JSON.parse(content) as ProjectJson
          if (!Array.isArray(project.nodes) || !Array.isArray(project.edges)) throw new Error('项目清单无效')

          await unlink(path.join(sessionRoot, '.active')).catch(() => undefined)
          await writeFile(path.join(sessionRoot, 'project.json'), JSON.stringify(project, null, 2), 'utf8')
          await mkdir(exportTempDir, { recursive: true })
          tempZipPath = path.join(exportTempDir, `${sessionId}.aicanvas.zip`)
          await compressProjectDirectory(sessionRoot, tempZipPath)

          const requestedName = safeFileName(requestUrl.searchParams.get('filename') || 'ai-canvas.aicanvas.zip')
          const suggestedName = requestedName.toLowerCase().endsWith('.zip') ? requestedName : `${requestedName}.aicanvas.zip`
          const download = requestUrl.searchParams.get('download')
          if (process.env.NODE_ENV === 'production' || download === '1' || download === 'inline') {
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/zip')
            res.setHeader('Content-Disposition', download === 'inline' ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(suggestedName)}`)
            await new Promise<void>((resolve, reject) => {
              const stream = createReadStream(tempZipPath)
              stream.on('error', reject)
              res.on('finish', resolve)
              res.on('close', resolve)
              stream.pipe(res)
            })
            return
          }
          const filePath = await runPackageSaveFileDialog(tempZipPath, suggestedName)
          if (!filePath) {
            sendJson(res, 200, { cancelled: true })
            return
          }
          sendJson(res, 200, { filePath })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '保存项目包失败' })
        } finally {
          if (sessionRoot) await rm(sessionRoot, { recursive: true, force: true }).catch(() => undefined)
          if (tempZipPath) await unlink(tempZipPath).catch(() => undefined)
        }
      })

      server.middlewares.use('/api/projects/package/cancel', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const body = JSON.parse(await readBody(req)) as { sessionId?: string }
          const sessionId = validateSessionId(body.sessionId || '')
          await rm(path.join(projectPackagesTempDir, sessionId), { recursive: true, force: true })
          sendJson(res, 200, { cancelled: true })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '清理项目包失败' })
        }
      })

      server.middlewares.use('/api/projects/import-package', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        const importRoot = path.join(projectPackagesTempDir, 'imports')
        const tempFilePath = path.join(importRoot, `${randomUUID()}.zip`)
        try {
          await mkdir(importRoot, { recursive: true })
          await writeRequestBodyToFile(req, tempFilePath)
          const { project } = await openProjectFile(tempFilePath)
          sendJson(res, 200, { project })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '导入项目包失败' })
        } finally {
          await unlink(tempFilePath).catch(() => undefined)
        }
      })

      server.middlewares.use('/api/projects/open-package', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const filePath = await runOpenProjectDialog()
          if (!filePath) {
            sendJson(res, 200, { cancelled: true })
            return
          }

          const { project } = await openProjectFile(filePath)
          sendJson(res, 200, { fileName: path.basename(filePath), project })
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : '打开项目包失败' })
        }
      })

      server.middlewares.use('/api/projects/save-json', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const requestUrl = new URL(req.url || '', 'http://127.0.0.1')
          const filename = safeFileName(requestUrl.searchParams.get('filename') || 'ai-canvas.json') || 'ai-canvas.json'
          const content = await readBody(req)
          if (!content.trim()) throw new Error('项目内容为空')

          const filePath = await saveJsonWithDialog(filename.endsWith('.json') ? filename : `${filename}.json`, content)
          if (!filePath) {
            sendJson(res, 200, { cancelled: true })
            return
          }

          sendJson(res, 200, { filePath })
        } catch (error) {
          sendJson(res, 500, {
            error: error instanceof Error ? error.message : '保存项目失败',
          })
        }
      })

      server.middlewares.use('/api/projects/open-json', async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== 'POST') {
          next()
          return
        }

        try {
          const filePath = await runOpenProjectDialog()
          if (!filePath) {
            sendJson(res, 200, { cancelled: true })
            return
          }

          const content = await readFile(filePath, 'utf8')
          sendJson(res, 200, {
            filePath,
            fileName: path.basename(filePath),
            content,
          })
        } catch (error) {
          sendJson(res, 500, {
            error: error instanceof Error ? error.message : '打开项目文件失败',
          })
        }
      })
  }

  return {
    name: 'local-image-library',
    configureServer: configureApiServer,
    configurePreviewServer: configureApiServer,
  }
}

const openAISessions = createOpenAISessions()

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(), model3DAssetsPlugin(), localImageLibraryPlugin(),
    openAIImagePlugin({
      readBody, sendJson, fetchUpstream, consumeGenerationQuota,
      prepareReferences: prepareReferenceImages, aspectRatioFromSize,
    }, openAISessions),
    assistantPlugin({ sessions: openAISessions, sendJson, fetchUpstream, consumeGenerationQuota }),
    layerSplitPlugin({
      readBody, sendJson, fetchUpstream, loadImageBuffer, consumeGenerationQuota, imageModels: apiMartModelConfigs,
      async submitMart(config, prompt, refs, maskUrl) {
        try {
          const result = await requestApiMartImage(config, prompt, refs, { maskUrl, submitOnly: true, layerDecomposition: config.layerDecomposition, background: config.background })
          return result.requestId ? { requestId: result.requestId } : { imageUrl: result.data?.[0]?.url }
        } catch (error) {
          throw new LayerSplitError(error instanceof Error ? error.message : 'API Mart 图层任务提交失败。', error instanceof UpstreamHttpError ? error.statusCode : 502)
        }
      },
      async readMart(config, id) {
        try {
          const { status, error, imageUrl, layerUrls } = await readApiMartImageTask(config, id, config.layerDecomposition)
          return { status, error, imageUrl, layerUrls }
        } catch (error) {
          throw new LayerSplitError(error instanceof Error ? error.message : '读取 API Mart 任务失败。', error instanceof UpstreamHttpError ? error.statusCode : 502)
        }
      },
    }),
    upscalePlugin({ readBody, sendJson, fetchUpstream, consumeGenerationQuota }),
    falImagePlugin({
      readBody, sendJson, fetchUpstream, consumeGenerationQuota,
      prepareReferences: prepareReferenceImages, aspectRatioFromSize,
      models: { ...apiMartModelConfigs, [nanoBanana3Model.id]: nanoBanana3Model },
    }),
  ],
  resolve: { dedupe: ['react', 'react-dom'] },
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'ag-psd', 'fflate'] },
  server: {
    watch: {
      ignored: [
        '**/.project-cache/**',
        '**/.tmp-project-packages/**',
        '**/.tmp-exports/**',
        '**/generated-images/**',
      ],
    },
  },
})
