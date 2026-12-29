import { useState, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { openAISession } from './openAIClient'
import { recheckOpenAISession, type OpenAISessionState } from './openAISession'

type Props = { session: OpenAISessionState; onClose: () => void; children?: ReactNode }
export default function OpenAISettings({ session, onClose, children }: Props) {
  const { configured, status } = session
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function update(clear: boolean) {
    if (busy) return
    if (!clear && !key.trim() && configured) return onClose()
    const value = key.trim().replace(/^Bearer\s+/i, '')
    if (!clear && !/^sk-[\w-]{8,508}$/.test(value)) return setError('请填写完整的 OpenAI API Key（sk- 开头）。')
    setBusy(true)
    setError('')
    try {
      await openAISession(clear ? 'DELETE' : 'POST', value)
      setKey('')
      if (!clear) onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法更新 OpenAI 密钥。')
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void update(false) }}>
    <div className="settings-grid">
      {children}
      <div className="field wide openai-key">
        <div>
          <label htmlFor="openai-key">OpenAI API Key</label>
          <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">获取密钥 <ArrowUpRight size={13} /></a>
        </div>
        <input id="openai-key" type="password" autoComplete="off" spellCheck={false} disabled={busy} value={key}
          onChange={event => { setKey(event.target.value); setError('') }}
          placeholder={configured ? '已配置，填写新密钥可替换' : 'sk-…'} />
        {status === 'checking' && <span role="status">正在检查 OpenAI 会话…</span>}
        {status === 'unreachable' && <div role="status">
          <span>暂时无法确认会话，网络恢复后会自动复查。</span>
          <button type="button" onClick={recheckOpenAISession}>重新检查</button>
        </div>}
        {status === 'ended' && <span role="status">原会话已失效，请重新填写密钥。</span>}
        {error && <p className="fal-settings-error" role="alert">{error}</p>}
      </div>
    </div>
    <div className="modal-foot">
      <p>密钥仅在画布服务器内存中保留，最长 12 小时。<br />服务重启后需重新填写。生成按 OpenAI API 用量计费。</p>
      {configured && <button type="button" className="openai-clear" disabled={busy} onClick={() => void update(true)}>清除密钥</button>}
      <button type="submit" disabled={busy}>{busy ? '处理中…' : configured && !key.trim() ? '完成' : '保存并关闭'}</button>
    </div>
  </form>
}
