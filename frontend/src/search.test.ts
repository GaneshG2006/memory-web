import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearSearchAndFocus,
  getSearchCharacterCount,
  getClearedSearchState,
  getSearchHighlightSegments,
  getSearchStatus,
  isCurrentSearchRequest,
  limitSearchQuery,
  normalizeSearchQuery,
  resolveSearchSelection,
  SEARCH_MAX_LENGTH,
  SEARCH_SHORTCUT_TOOLTIP,
  shouldShowClearSearchButton,
  shouldShowSearchEmptyState,
  shouldShowSearchLoading,
  shouldShowSearchShortcutHint,
} from './search.ts'
import type { ApiNode } from './layout.ts'

test('empty searches ask for a search term', () => {
  assert.equal(normalizeSearchQuery('   '), '')
  assert.equal(getSearchStatus('   ', 0, true), 'Enter a search term.')
})

test('search reports matching and zero-result counts', () => {
  assert.equal(
    getSearchStatus('not present', 0, true),
    'No matching conversations found.',
  )
  assert.equal(getSearchStatus('match', 1, true), '1 result found')
  assert.equal(getSearchStatus('memory', 5, true), '5 results found')
})

test('search loading state is shown only while the current request is active', () => {
  assert.equal(shouldShowSearchLoading(true), true)
  assert.equal(shouldShowSearchLoading(false), false)
  assert.equal(isCurrentSearchRequest(2, 2), true)
  assert.equal(isCurrentSearchRequest(1, 2), false)
})

test('search empty state is shown only after a completed zero-result search', () => {
  assert.equal(shouldShowSearchEmptyState('memory', 0, true, false, ''), true)
  assert.equal(shouldShowSearchEmptyState('memory', 0, false, false, ''), false)
  assert.equal(shouldShowSearchEmptyState('memory', 0, true, true, ''), false)
  assert.equal(shouldShowSearchEmptyState('memory', 0, true, false, 'Search failed'), false)
  assert.equal(shouldShowSearchEmptyState('', 0, true, false, ''), false)
  assert.equal(shouldShowSearchEmptyState('memory', 1, true, false, ''), false)
})

test('clear search button visibility and action reset the search state', () => {
  assert.equal(shouldShowClearSearchButton(''), false)
  assert.equal(shouldShowClearSearchButton('memory'), true)
  assert.deepEqual(getClearedSearchState(), {
    query: '',
    results: [],
    error: '',
    hasSearched: false,
  })
})

test('search shortcut hint is visible only when the search query is empty', () => {
  assert.equal(shouldShowSearchShortcutHint(''), true)
  assert.equal(shouldShowSearchShortcutHint('memory'), false)
  assert.equal(SEARCH_SHORTCUT_TOOLTIP, 'Press / to focus search')
})

test('search query has a 200 character limit and character count indicator', () => {
  assert.equal(SEARCH_MAX_LENGTH, 200)
  assert.equal(limitSearchQuery('a'.repeat(201)).length, 200)
  assert.equal(getSearchCharacterCount(''), '0/200')
  assert.equal(getSearchCharacterCount('memory'), '6/200')
  assert.equal(getSearchCharacterCount('a'.repeat(201)), '200/200')
})

test('search highlights matching text while preserving the original punctuation', () => {
  assert.deepEqual(
    getSearchHighlightSegments('A memory: remember this!', 'memory'),
    [
      { text: 'A ', highlighted: false },
      { text: 'memory', highlighted: true },
      { text: ': remember this!', highlighted: false },
    ],
  )
})

test('search matching is case-insensitive', () => {
  assert.deepEqual(
    getSearchHighlightSegments('Memory, MEMORY, and memory.', 'mEmOrY'),
    [
      { text: 'Memory', highlighted: true },
      { text: ', ', highlighted: false },
      { text: 'MEMORY', highlighted: true },
      { text: ', and ', highlighted: false },
      { text: 'memory', highlighted: true },
      { text: '.', highlighted: false },
    ],
  )
})

test('empty search queries do not create highlighted segments', () => {
  assert.deepEqual(
    getSearchHighlightSegments('Nothing to highlight.', ''),
    [{ text: 'Nothing to highlight.', highlighted: false }],
  )
  assert.deepEqual(
    getSearchHighlightSegments('Nothing to highlight.', '   '),
    [{ text: 'Nothing to highlight.', highlighted: false }],
  )
})

test('clearing search from its button returns focus to the search input', () => {
  let searchQuery = 'memory'
  let focusReturned = false

  clearSearchAndFocus(
    () => {
      searchQuery = getClearedSearchState().query
    },
    { focus: () => { focusReturned = true } },
  )

  assert.equal(searchQuery, '')
  assert.equal(focusReturned, true)
})

test('search result focus resolves the existing graph node position', () => {
  const graphNodes: ApiNode[] = [
    {
      id: 'answer',
      conversation_id: 'demo',
      parent_id: 'welcome',
      branch_id: 'main',
      role: 'assistant',
      content: 'Existing answer',
      kind: 'message',
    },
  ]
  const nodes = [
    { id: 'welcome', position: { x: 10, y: 20 } },
    { id: 'answer', position: { x: 30, y: 40 } },
  ]

  assert.deepEqual(resolveSearchSelection('answer', graphNodes, nodes), {
    node: graphNodes[0],
    position: { x: 30, y: 40 },
  })
  assert.equal(resolveSearchSelection('missing', graphNodes, nodes), null)
})
