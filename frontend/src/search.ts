import type { ApiNode, Position } from './layout'

export type SearchResult = {
  id: string
  conversation_id: string
  parent_id: string | null
  branch_id: string
  role: string
  kind: string
  excerpt: string
}

export const SEARCH_SHORTCUT_TOOLTIP = 'Press / to focus search'
export const SEARCH_MAX_LENGTH = 200

export function limitSearchQuery(query: string): string {
  return query.slice(0, SEARCH_MAX_LENGTH)
}

export function getSearchCharacterCount(query: string): string {
  return `${limitSearchQuery(query).length}/${SEARCH_MAX_LENGTH}`
}

export function shouldShowClearSearchButton(query: string): boolean {
  return query.length > 0
}

export function shouldShowSearchShortcutHint(query: string): boolean {
  return query.length === 0
}

export function shouldShowSearchLoading(searchBusy: boolean): boolean {
  return searchBusy
}

export function shouldShowSearchEmptyState(
  query: string,
  resultCount: number,
  hasSearched: boolean,
  searchBusy: boolean,
  error: string,
): boolean {
  return hasSearched
    && !searchBusy
    && !error
    && normalizeSearchQuery(query).length > 0
    && resultCount === 0
}

export function isCurrentSearchRequest(
  requestId: number,
  activeRequestId: number,
): boolean {
  return requestId === activeRequestId
}

export function getClearedSearchState(): {
  query: string
  results: SearchResult[]
  error: string
  hasSearched: boolean
} {
  return {
    query: '',
    results: [],
    error: '',
    hasSearched: false,
  }
}

export function clearSearchAndFocus(
  clearSearchState: () => void,
  searchInput: Pick<HTMLInputElement, 'focus'> | null,
): void {
  clearSearchState()
  searchInput?.focus()
}

export function normalizeSearchQuery(query: string): string {
  return query.trim()
}

export type SearchHighlightSegment = {
  text: string
  highlighted: boolean
}

export function getSearchHighlightSegments(
  text: string,
  query: string,
): SearchHighlightSegment[] {
  const normalizedQuery = normalizeSearchQuery(query)
  if (!normalizedQuery) return [{ text, highlighted: false }]

  const escapedQuery = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const expression = new RegExp(escapedQuery, 'gi')
  const segments: SearchHighlightSegment[] = []
  let previousEnd = 0

  for (const match of text.matchAll(expression)) {
    const start = match.index ?? 0
    if (start > previousEnd) {
      segments.push({ text: text.slice(previousEnd, start), highlighted: false })
    }
    segments.push({ text: text.slice(start, start + match[0].length), highlighted: true })
    previousEnd = start + match[0].length
  }

  if (previousEnd < text.length) {
    segments.push({ text: text.slice(previousEnd), highlighted: false })
  }

  return segments
}

export function getSearchStatus(
  query: string,
  resultCount: number,
  hasSearched: boolean,
): string | null {
  if (!hasSearched) return null
  if (!normalizeSearchQuery(query)) return 'Enter a search term.'
  if (resultCount === 0) return 'No matching conversations found.'
  return `${resultCount} result${resultCount === 1 ? '' : 's'} found`
}

export function getSearchFocus(
  nodeId: string,
  nodes: readonly { id: string; position: Position }[],
): { position: Position } | null {
  const node = nodes.find((item) => item.id === nodeId)
  return node ? { position: node.position } : null
}

export function resolveSearchSelection(
  nodeId: string,
  graphNodes: readonly ApiNode[],
  flowNodes: readonly { id: string; position: Position }[],
): { node: ApiNode; position: Position } | null {
  const node = graphNodes.find((item) => item.id === nodeId)
  const focus = getSearchFocus(nodeId, flowNodes)
  return node && focus ? { node, position: focus.position } : null
}
