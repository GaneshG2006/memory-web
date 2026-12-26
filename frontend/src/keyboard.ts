export type FitViewKeyboardEvent = {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing?: boolean
}

export function isEditableKeyboardTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false

  const element = target as {
    tagName?: unknown
    isContentEditable?: unknown
    closest?: (selectors: string) => unknown
  }
  const tagName = typeof element.tagName === 'string' ? element.tagName.toLowerCase() : ''

  if (tagName === 'input' || tagName === 'textarea') return true
  if (element.isContentEditable === true) return true

  return typeof element.closest === 'function'
    && Boolean(element.closest('[contenteditable]:not([contenteditable="false"])'))
}

export function shouldHandleFitViewShortcut(
  event: FitViewKeyboardEvent,
  target: unknown,
): boolean {
  return event.key.toLowerCase() === 'f'
    && !event.ctrlKey
    && !event.metaKey
    && !event.altKey
    && event.isComposing !== true
    && !isEditableKeyboardTarget(target)
}

export function shouldEnableFitGraph(nodeCount: number): boolean {
  return nodeCount > 0
}

type GraphFitter = {
  fitView: (options: { padding: number }) => void
} | null

export function fitGraph(fitter: GraphFitter, nodeCount: number): boolean {
  if (!shouldEnableFitGraph(nodeCount) || !fitter) return false
  fitter.fitView({ padding: 0.22 })
  return true
}

export function shouldFocusSearchOnSlash(
  event: FitViewKeyboardEvent,
  target: unknown,
): boolean {
  return event.key === '/'
    && !event.ctrlKey
    && !event.metaKey
    && !event.altKey
    && event.isComposing !== true
    && !isEditableKeyboardTarget(target)
}

export function shouldClearSearchOnEscape(
  key: string,
  target: unknown,
  searchInput: unknown,
): boolean {
  return key === 'Escape' && target === searchInput
}
