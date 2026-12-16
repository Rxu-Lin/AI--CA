import type { AssistantPlan } from './assistantCanvas.ts'

export type ChatTurn = {
  id: string
  message: string
  labels: string[]
  skill?: string
  plan: AssistantPlan
  reply: string
  error?: string
}
export type Conversation = { id: string; turns: ChatTurn[]; updated: number }

export function assistantId(): string {
  // randomUUID is unavailable on a LAN address served over HTTP.
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(18)), n => n.toString(16).padStart(2, '0')).join('')
}

export function newConversation(): Conversation {
  return { id: assistantId(), turns: [], updated: Date.now() }
}

function key(project: string) { return 'canvas:sol:chats:' + project }

export function readConversations(project: string): Conversation[] {
  try {
    const chats = JSON.parse(localStorage.getItem(key(project)) || '[]')
    if (Array.isArray(chats) && chats.length && chats.every(chat =>
      typeof chat?.id === 'string' && Array.isArray(chat.turns) && chat.turns.every((item: ChatTurn) =>
        typeof item?.message === 'string' && typeof item?.reply === 'string' && Array.isArray(item.labels) && Array.isArray(item.plan?.inputs)
      ))) return chats
  } catch { /* Invalid or disabled browser storage. */ }
  return [newConversation()]
}

export function saveConversations(project: string, chats: Conversation[]) {
  try {
    const records = chats.filter(chat => chat.turns.length).map(chat => ({ ...chat, turns: chat.turns.slice(-40) }))
    if (records.length) localStorage.setItem(key(project), JSON.stringify(records))
    else localStorage.removeItem(key(project))
    return true
  } catch { return false }
}

// History is text only. Images and credentials are supplied afresh for each request.
export function conversationContext(turns: ChatTurn[]) {
  return turns.filter(item => !item.error && item.reply.trim()).slice(-6).flatMap(item => [
    { role: 'user' as const, content: [item.skill, ...item.labels, item.message].filter(Boolean).join('\n').slice(0, 6000) },
    { role: 'assistant' as const, content: item.reply.slice(0, 6000) },
  ])
}
