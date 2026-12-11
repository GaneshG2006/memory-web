export function getConversationLink(conversationId: string, currentUrl: string): string {
  if (!conversationId.trim()) {
    throw new Error('A conversation must be selected')
  }

  const url = new URL(currentUrl)
  url.search = ''
  url.hash = ''
  return url.toString()
}
