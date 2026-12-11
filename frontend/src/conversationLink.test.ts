import assert from 'node:assert/strict'
import test from 'node:test'
import { getConversationLink } from './conversationLink.ts'

test('conversation link preserves the existing frontend route', () => {
  assert.equal(
    getConversationLink('demo', 'https://memory.example.com/workspace?panel=graph#inspector'),
    'https://memory.example.com/workspace',
  )
})

test('conversation link requires a conversation ID', () => {
  assert.throws(
    () => getConversationLink('  ', 'https://memory.example.com/'),
    { message: 'A conversation must be selected' },
  )
})
