import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fitGraph,
  isEditableKeyboardTarget,
  shouldClearSearchOnEscape,
  shouldEnableFitGraph,
  shouldFocusSearchOnSlash,
  shouldHandleFitViewShortcut,
} from './keyboard.ts'

function keyboardEvent(overrides: Partial<{
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  isComposing: boolean
}> = {}) {
  return {
    key: 'f',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    ...overrides,
  }
}

test('F triggers the fit-view shortcut', () => {
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent(), { tagName: 'BODY' }), true)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ key: 'F' }), null), true)
})

test('fit graph availability requires at least one node', () => {
  assert.equal(shouldEnableFitGraph(0), false)
  assert.equal(shouldEnableFitGraph(3), true)
})

test('fit graph invokes fitView with the existing padding', () => {
  let padding: number | null = null
  const fitter = {
    fitView: (options: { padding: number }) => {
      padding = options.padding
    },
  }

  assert.equal(fitGraph(fitter, 3), true)
  assert.equal(padding, 0.22)
  assert.equal(fitGraph(fitter, 0), false)
  assert.equal(fitGraph(null, 3), false)
})

test('fit-view shortcut ignores inputs, textareas, and editable elements', () => {
  assert.equal(isEditableKeyboardTarget({ tagName: 'INPUT' }), true)
  assert.equal(isEditableKeyboardTarget({ tagName: 'TEXTAREA' }), true)
  assert.equal(isEditableKeyboardTarget({ isContentEditable: true }), true)
  assert.equal(isEditableKeyboardTarget({
    closest: (selectors: string) => selectors.includes('[contenteditable]')
      ? {}
      : null,
  }), true)

  assert.equal(shouldHandleFitViewShortcut(keyboardEvent(), { tagName: 'INPUT' }), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent(), { tagName: 'TEXTAREA' }), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent(), { isContentEditable: true }), false)
})

test('fit-view shortcut does not interfere with modifier shortcuts', () => {
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ ctrlKey: true, key: 'k' }), null), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ ctrlKey: true }), null), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ metaKey: true }), null), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ altKey: true }), null), false)
  assert.equal(shouldHandleFitViewShortcut(keyboardEvent({ isComposing: true }), null), false)
})

test('slash focuses search outside editable elements', () => {
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/' }), { tagName: 'BODY' }), true)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/' }), null), true)
})

test('slash ignores inputs, textareas, editable elements, and modifiers', () => {
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/' }), { tagName: 'INPUT' }), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/' }), { tagName: 'TEXTAREA' }), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/' }), { isContentEditable: true }), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/', ctrlKey: true }), null), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/', metaKey: true }), null), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/', altKey: true }), null), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: '/', isComposing: true }), null), false)
  assert.equal(shouldFocusSearchOnSlash(keyboardEvent({ key: 'k', ctrlKey: true }), null), false)
})

test('Escape clears only when the search input is the target', () => {
  const searchInput = { tagName: 'INPUT' }

  assert.equal(shouldClearSearchOnEscape('Escape', searchInput, searchInput), true)
  assert.equal(shouldClearSearchOnEscape('Escape', { tagName: 'BODY' }, searchInput), false)
  assert.equal(shouldClearSearchOnEscape('Enter', searchInput, searchInput), false)
})
