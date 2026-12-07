// Keys are the canvas model IDs so switching providers can preserve the selected model.
const textEndpoints: Readonly<Record<string, string>> = {
  'gemini-3-pro-image-preview': 'fal-ai/nano-banana-pro',
  'gemini-3.1-flash-image-preview': 'fal-ai/nano-banana-2',
  'gemini-nano-banana-2.1': 'google/nano-banana-2.1',
  'gpt-image-2.5-flare': 'openai/gpt-image-2.5/flare/text-to-image',
  'gpt-image-2.5-sunburst': 'openai/gpt-image-2.5/sunburst/text-to-image',
  'gpt-image-2.6-sunburst': 'openai/gpt-image-2.6/sunburst/text-to-image',
  'gpt-image-2.6-flare': 'openai/gpt-image-2.6/flare/text-to-image',
  'seedream-5-5': 'bytedance/seedream/v5.5/text-to-image',
  'seedream-5-0-pro': 'bytedance/seedream/v5/pro/text-to-image',
  'seedream-5-0-lite': 'bytedance/seedream/v5/lite/text-to-image',
}

export function falImageEndpoint(model: string, edit = false) {
  if (!Object.hasOwn(textEndpoints, model)) return undefined
  const endpoint = textEndpoints[model]
  return edit ? endpoint.replace(/\/text-to-image$/, '') + '/edit' : endpoint
}

export function falImageReferenceLimit(model: string) {
  if (!falImageEndpoint(model)) return 0
  if (model.startsWith('gpt-')) return 16
  return model.startsWith('seedream-') ? 10 : 14
}
