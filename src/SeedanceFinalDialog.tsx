import { useLayoutEffect, useRef, useState } from 'react'
import { Clapperboard, X } from 'lucide-react'
import { draftNotice, type SeedanceJob } from './seedance'
import './Seedance.css'

type Props = { job: SeedanceJob; onRun: (resolution: '1080p' | '4k') => void; onClose: () => void }

export default function SeedanceFinalDialog({ job, onRun, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [resolution, setResolution] = useState<'1080p' | '4k'>('1080p')
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog className="seedance-final-dialog" ref={dialog} aria-labelledby="video-final-title"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header>
      <Clapperboard size={18} /><h2 id="video-final-title">生成高清成片</h2>
      <button type="button" aria-label="关闭" onClick={onClose}><X size={17} /></button>
    </header>
    <p>沿用这版样片的提示词、素材和运镜设置。高清成片将单独计费，保存为同一节点的新版本。</p>
    <div className="seedance-resolutions" role="group" aria-label="成片清晰度">
      {(['1080p', '4k'] as const).map(value =>
        <button key={value} type="button" aria-pressed={resolution === value} onClick={() => setResolution(value)}>
          {value === '4k' ? '4K' : '1080p'}
        </button>)}
    </div>
    <p>{draftNotice(job.createdAt)}{resolution === '4k' && '部分线路仅支持 1080p。'}</p>
    {job.edit?.keepOutside && <p>仅替换所选的 {job.edit.start}–{job.edit.end} 秒，其余画面由原片缩放至输出尺寸。</p>}
    {job.edit && <p>片段修改按最多 30 秒输出及参考视频预扣，完成后按实际用量结算。</p>}
    <footer>
      <button type="button" onClick={onClose}>取消</button>
      <button className="generation-submit generation-submit-run" type="button" aria-label="运行高清成片生成" onClick={() => onRun(resolution)}>Run</button>
    </footer>
  </dialog>
}
