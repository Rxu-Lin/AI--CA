import { ChevronRight, KeyRound, Sparkles } from 'lucide-react'
import './AssistantSettings.css'

const services = [
  { value: 'openai', name: 'OpenAI', host: 'api.openai.com' },
  { value: 'apimart', name: 'API Mart', host: 'api.apimart.ai' },
] as const
type Provider = typeof services[number]['value']
type Props = {
  provider: Provider
  onProviderChange: (value: Provider) => void
  openAIReady: boolean
  openAINotice: string
  martReady: boolean
  onConfigure: (provider: Provider) => void
  onClose: () => void
}

export default function AssistantSettings({ provider, onProviderChange, openAIReady, openAINotice, martReady, onConfigure, onClose }: Props) {
  const name = provider === 'openai' ? 'OpenAI' : 'API Mart'
  const ready = provider === 'openai' ? openAIReady : martReady

  return <>
    <div className="assistant-settings">
      <div>
        <h3><Sparkles size={16} aria-hidden="true" />GPT-6.2 Sol</h3>
        <p>切换立即生效，生图和视频设置保持不变。</p>
      </div>
      <div className="assistant-services" role="radiogroup" aria-label="助手 API">
        {services.map(service => (
          <label key={service.value}>
            <input type="radio" name="assistant-service" value={service.value} aria-label={service.name}
              checked={provider === service.value} onChange={() => onProviderChange(service.value)} />
            <span>{service.name}<small>{service.host}</small></span>
          </label>
        ))}
      </div>
      <div className="assistant-service-key">
        <span role="status"><KeyRound size={14} aria-hidden="true" />
          {provider === 'openai' && openAINotice ? 'OpenAI ' + openAINotice : ready ? `使用现有的 ${name} 密钥` : `尚未配置 ${name} 密钥`}
        </span>
        <button type="button" onClick={() => onConfigure(provider)}>
          {ready ? '管理密钥' : '配置密钥'}<ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
    <div className="modal-foot">
      <p>对话文字和引用的图片会发送至 {name}，由该服务按 API 用量单独计费。</p>
      <button type="button" onClick={onClose}>完成</button>
    </div>
  </>
}
