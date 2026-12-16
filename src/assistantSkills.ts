// Skills supply text instructions only. Keep prompt library entries usable without modifying the originals.
export type AssistantSkill = { id: string; title: string; content: string }
export type SkillSource = () => readonly AssistantSkill[]

export function loadAssistantSkills(...sources: SkillSource[]) {
  const skills = new Map<string, AssistantSkill>()
  for (const source of sources) {
    for (const { id, title, content } of source()) {
      if (id && title.trim() && content.trim()) skills.set(id, { id, title: title.trim(), content: content.trim() })
    }
  }
  return [...skills.values()]
}

export function skillInstruction(skill?: AssistantSkill) {
  if (!skill) return
  const text = '参考模板「' + skill.title + '」\n将模板用于本轮需求，根据素材改写，保留用户明确指定的限制。\n' + skill.content
  if (text.length > 6000) throw new Error('模板过长，请精简到 5900 字以内。')
  return text
}
