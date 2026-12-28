import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Background, Controls, Handle, MiniMap, Position as FlowPosition, ReactFlow, addEdge,
  type Connection, type Edge, type Node, type ReactFlowInstance,
  type NodeProps,
  useEdgesState, useNodesState,
} from '@xyflow/react'
import {
  ArrowUp, Bot, Brain, Check, Copy, GitBranch, LayoutGrid, MessageSquare, Network, Plus,
  Maximize, RotateCw, Search, Send, UserRound,
} from 'lucide-react'
import {
  calculateGraphLayout,
  getSessionPositions,
  getGraphStatistics,
  NODE_HEIGHT,
  NODE_WIDTH,
  saveSessionPositions,
  updateSingleSessionPosition,
  type ApiNode,
  type ApiEdge,
  type Position,
} from './layout'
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
  type SearchResult,
} from './search'
import {
  apiFetch,
  getFollowUpRequestErrorMessage,
  parseApiError,
  parseFollowUpApiError,
  resolveFollowUpRequest,
  type ApiCredentials,
  type FollowUpRequest,
} from './api'
import { copyTextToClipboard } from './clipboard'
import { getConversationLink } from './conversationLink'
import { getConversationNodeText } from './conversationNodeText'
import {
  fitGraph,
  shouldClearSearchOnEscape,
  shouldEnableFitGraph,
  shouldFocusSearchOnSlash,
  shouldHandleFitViewShortcut,
} from './keyboard'
import './search.css'

type GraphResponse = { nodes: ApiNode[]; edges: ApiEdge[] }
type SearchResponse = { results: SearchResult[] }
const AUTHENTICATION_ERROR = 'Authentication failed. Check the username and password, then try again.'
const DEMO_CONVERSATION_ID = 'demo'

type ConversationNodeData = {
  kind: string
  role: string
  content: string
  preview: string
  createdAt?: string | null
}

function formatNodeTimestamp(createdAt: string | null | undefined): string | null {
  if (!createdAt) return null
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function ConversationNode({ data }: NodeProps<Node<ConversationNodeData>>) {
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null)
  const feedbackTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isTopic = data.kind === 'topic'
  const variant = isTopic ? 'is-topic' : data.role === 'user' ? 'is-user' : data.role === 'assistant' ? 'is-assistant' : 'is-other'
  const title = isTopic ? 'TOPIC / MEMORY' : data.role.toUpperCase()
  const NodeIcon = isTopic ? Brain : data.role === 'user' ? UserRound : Bot
  const timestamp = formatNodeTimestamp(data.createdAt)

  useEffect(() => () => {
    if (feedbackTimeout.current) clearTimeout(feedbackTimeout.current)
  }, [])

  async function handleCopy() {
    try {
      await copyTextToClipboard(data.content)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }

    if (feedbackTimeout.current) clearTimeout(feedbackTimeout.current)
    feedbackTimeout.current = setTimeout(() => setCopyState(null), 1800)
  }

  return (
    <>
      <Handle type="target" position={FlowPosition.Left} className="conversation-node-handle" />
      <article className={`conversation-node-card ${variant}`}>
        <header className="conversation-node-header">
          <span className="conversation-node-icon"><NodeIcon size={12} /></span>
          <span className="conversation-node-title">{title}</span>
          {timestamp && <time className="conversation-node-timestamp" dateTime={data.createdAt || undefined}>{timestamp}</time>}
          <button
            type="button"
            className={`conversation-node-copy nodrag nopan${copyState ? ` is-${copyState}` : ''}`}
            aria-label={copyState === 'copied' ? 'Message copied' : copyState === 'failed' ? 'Copy failed' : 'Copy message'}
            title={copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy message'}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              void handleCopy()
            }}
          >
            {copyState === 'copied' ? <Check size={11} /> : <Copy size={11} />}
            {copyState && <span>{copyState === 'copied' ? 'Copied' : 'Copy failed'}</span>}
          </button>
        </header>
        <p>{data.preview}</p>
      </article>
      <Handle type="source" position={FlowPosition.Right} className="conversation-node-handle" />
    </>
  )
}

const nodeTypes = { conversation: ConversationNode }

function buildFlowNodes(items: ApiNode[], positions: Record<string, Position>): Node[] {
  return items.map((item) => ({
    id: item.id,
    position: positions[item.id] || { x: 100, y: 80 },
    type: 'conversation',
    data: {
      kind: item.kind,
      role: item.role,
      content: item.content,
      preview: getConversationNodeText(item.content).preview,
      createdAt: item.created_at,
    },
    style: {
      width: 235,
      minHeight: 95,
    },
  }))
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const graphStatistics = getGraphStatistics(nodes, edges)
  const [selected, setSelected] = useState<ApiNode | null>(null)
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [allMessages, setAllMessages] = useState<ApiNode[]>([])
  const [mode, setMode] = useState<'continue' | 'branch'>('branch')
  const [prompt, setPrompt] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [searchCopyFeedback, setSearchCopyFeedback] = useState<{ id: string; status: 'copied' | 'failed' } | null>(null)
  const [conversationLinkCopyFeedback, setConversationLinkCopyFeedback] = useState<'copied' | 'failed' | null>(null)
  const [searchError, setSearchError] = useState('')
  const [searchBusy, setSearchBusy] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [credentials, setCredentials] = useState<ApiCredentials | null>(null)
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [status, setStatus] = useState('Enter API credentials to connect.')
  const [busy, setBusy] = useState(false)
  const [followUpError, setFollowUpError] = useState('')
  const [retryRequest, setRetryRequest] = useState<FollowUpRequest | null>(null)
  const [showBackToTop, setShowBackToTop] = useState(false)
  const flowInstance = useRef<ReactFlowInstance | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const searchRequestId = useRef(0)
  const inspectorRef = useRef<HTMLElement | null>(null)
  const searchCopyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const conversationLinkCopyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const followUpSubmissionInProgress = useRef(false)

  useEffect(() => {
    return () => {
      if (searchCopyTimeout.current) clearTimeout(searchCopyTimeout.current)
      if (conversationLinkCopyTimeout.current) clearTimeout(conversationLinkCopyTimeout.current)
    }
  }, [])

  const fitGraphView = useCallback(() => {
    fitGraph(flowInstance.current, nodes.length)
  }, [nodes.length])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (shouldHandleFitViewShortcut(event, event.target)) {
        event.preventDefault()
        fitGraphView()
        return
      }

      if (shouldFocusSearchOnSlash(event, event.target)) {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [fitGraphView])

  useEffect(() => {
    const inspector = inspectorRef.current
    const updateVisibility = () => {
      setShowBackToTop(window.scrollY > 0 || (inspector?.scrollTop ?? 0) > 0)
    }

    window.addEventListener('scroll', updateVisibility, { passive: true })
    inspector?.addEventListener('scroll', updateVisibility, { passive: true })
    updateVisibility()

    return () => {
      window.removeEventListener('scroll', updateVisibility)
      inspector?.removeEventListener('scroll', updateVisibility)
    }
  }, [])

  function handleUnauthorized() {
    setCredentials(null)
    setAllMessages([])
    setNodes([])
    setEdges([])
    setSelected(null)
    setActiveConversationId(null)
    setSearchResults([])
    setAuthError(AUTHENTICATION_ERROR)
    setStatus('Authentication required.')
  }

  const refresh = useCallback(async () => {
    if (!credentials) {
      setStatus('Enter API credentials to connect.')
      return
    }

    setAuthBusy(true)
    try {
      const response = await apiFetch(`/api/conversations/${DEMO_CONVERSATION_ID}/graph`, credentials)
      if (response.status === 401) {
        handleUnauthorized()
        return
      }
      if (!response.ok) {
        const errorMsg = await parseApiError(response)
        throw new Error(errorMsg)
      }
      let graph: GraphResponse
      try {
        graph = await response.json()
      } catch {
        throw new Error('Received invalid JSON from API')
      }
      setAllMessages(graph.nodes)

      const saved = getSessionPositions(DEMO_CONVERSATION_ID)
      const positions = calculateGraphLayout(graph.nodes, graph.edges, saved)
      saveSessionPositions(DEMO_CONVERSATION_ID, positions)

      setNodes(buildFlowNodes(graph.nodes, positions))
      setEdges(graph.edges.map((edge) => ({
        id: edge.id, source: edge.source, target: edge.target,
        label: edge.type, animated: edge.type === 'branch',
        style: { stroke: edge.type === 'branch' ? '#A0A0A0' : '#707070', strokeWidth: 1.8 },
        labelStyle: { fill: '#C3C3C3', fontSize: 10, fontWeight: 500 },
        labelBgStyle: { fill: '#171717', fillOpacity: 0.94 },
        labelBgPadding: [5, 3],
        labelBgBorderRadius: 5,
      })))
      setActiveConversationId(DEMO_CONVERSATION_ID)
      setStatus('Connected · demo conversation')
    } catch (error) {
      setActiveConversationId(null)
      setStatus(
        error instanceof TypeError && error.message.includes('fetch')
          ? 'API offline · start FastAPI in the backend folder'
          : error instanceof Error
            ? error.message
            : 'API offline · start FastAPI in the backend folder',
      )
    } finally {
      setAuthBusy(false)
    }
  }, [credentials, setEdges, setNodes])

  useEffect(() => { void refresh() }, [refresh])

  function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthError('')
    if (!username || !password) {
      setAuthError('Enter both a username and password.')
      return
    }
    setCredentials({ username, password })
  }

  const selectedNode = useMemo(
    () => selected ? allMessages.find((item) => item.id === selected.id) ?? selected : null,
    [selected, allMessages],
  )

  function clearSearch() {
    clearSearchAndFocus(() => {
      searchRequestId.current += 1
      const clearedSearch = getClearedSearchState()
      setSearchQuery(clearedSearch.query)
      setSearchResults(clearedSearch.results)
      setSearchError(clearedSearch.error)
      setHasSearched(clearedSearch.hasSearched)
      setSearchBusy(false)
    }, searchInputRef.current)
  }

  async function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const requestId = ++searchRequestId.current
    const query = normalizeSearchQuery(searchQuery)
    setSearchError('')
    setSearchResults([])
    setHasSearched(true)
    if (!query) {
      setSearchBusy(false)
      return
    }

    setSearchBusy(true)
    try {
      if (!credentials) {
        setSearchError('Enter API credentials to search.')
        return
      }
      const response = await apiFetch(
        `/api/conversations/${DEMO_CONVERSATION_ID}/search?q=${encodeURIComponent(query)}`,
        credentials,
      )
      if (!isCurrentSearchRequest(requestId, searchRequestId.current)) return
      if (response.status === 401) {
        handleUnauthorized()
        setSearchError(AUTHENTICATION_ERROR)
        return
      }
      if (!response.ok) {
        throw new Error(await parseApiError(response))
      }
      let result: SearchResponse
      try {
        result = await response.json()
      } catch {
        throw new Error('Received invalid JSON from API')
      }
      if (!isCurrentSearchRequest(requestId, searchRequestId.current)) return
      setSearchResults(result.results)
    } catch (error) {
      if (isCurrentSearchRequest(requestId, searchRequestId.current)) {
        setSearchError(error instanceof Error ? error.message : 'Could not search conversation')
      }
    } finally {
      if (isCurrentSearchRequest(requestId, searchRequestId.current)) {
        setSearchBusy(false)
      }
    }
  }

  async function copySearchResult(result: SearchResult) {
    const content = allMessages.find((message) => message.id === result.id)?.content ?? result.excerpt
    let status: 'copied' | 'failed'
    try {
      await copyTextToClipboard(content)
      status = 'copied'
    } catch {
      status = 'failed'
    }

    setSearchCopyFeedback({ id: result.id, status })
    if (searchCopyTimeout.current) clearTimeout(searchCopyTimeout.current)
    searchCopyTimeout.current = setTimeout(() => setSearchCopyFeedback(null), 1800)
  }

  async function copyConversationLink() {
    if (!activeConversationId) return

    try {
      const url = getConversationLink(activeConversationId, window.location.href)
      await copyTextToClipboard(url)
      setConversationLinkCopyFeedback('copied')
    } catch {
      setConversationLinkCopyFeedback('failed')
    }

    if (conversationLinkCopyTimeout.current) clearTimeout(conversationLinkCopyTimeout.current)
    conversationLinkCopyTimeout.current = setTimeout(() => setConversationLinkCopyFeedback(null), 1800)
  }

  function selectSearchResult(result: SearchResult) {
    const selection = resolveSearchSelection(result.id, allMessages, nodes)
    if (!selection) {
      setSearchError('This node is no longer in the graph. Refresh the graph and search again.')
      return
    }
    setFollowUpError('')
    setFollowUpError('')
    setSelected(selection.node)
    setNodes((current) => current.map((node) => ({
      ...node,
      selected: node.id === result.id,
    })))
    flowInstance.current?.setCenter(
      selection.position.x + NODE_WIDTH / 2,
      selection.position.y + NODE_HEIGHT / 2,
      { zoom: 1.15, duration: 500 },
    )
  }

  const onConnect = useCallback((connection: Connection) => {
    setEdges((current) => addEdge(connection, current))
  }, [setEdges])

  const onNodeDragStop = useCallback((_: unknown, node: Node) => {
    updateSingleSessionPosition(DEMO_CONVERSATION_ID, node.id, node.position)
  }, [])

  const handleNodesChange: typeof onNodesChange = useCallback(
    (changes) => {
      onNodesChange(changes)
      for (const change of changes) {
        if (change.type === 'position' && change.position && !change.dragging) {
          updateSingleSessionPosition(DEMO_CONVERSATION_ID, change.id, change.position)
        }
      }
    },
    [onNodesChange],
  )

  async function submitFollowUp(isRetry = false) {
    if (followUpSubmissionInProgress.current) return
    if (isRetry && !retryRequest) return
    if (!isRetry && (!selectedNode || !prompt.trim())) return
    if (!credentials) {
      setAuthError('Enter API credentials to create a follow-up.')
      return
    }

    const request = resolveFollowUpRequest(
      {
        conversation_id: DEMO_CONVERSATION_ID,
        parent_node_id: selectedNode?.id ?? '',
        mode,
        prompt,
      },
      isRetry ? retryRequest : null,
    )
    followUpSubmissionInProgress.current = true
    setFollowUpError('')
    setRetryRequest(request)
    setBusy(true)
    try {
      const response = await apiFetch('/api/follow-ups', credentials, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })
      if (response.status === 401) {
        handleUnauthorized()
        return
      }
      if (!response.ok) {
        throw new Error(await parseFollowUpApiError(response))
      }
      setRetryRequest(null)
      setPrompt('')
      await refresh()
      setStatus(`Follow-up added · ${request.mode} mode`)
    } catch (error) {
      setRetryRequest(request)
      const errorMessage = getFollowUpRequestErrorMessage(error)
      setFollowUpError(errorMessage)
      setStatus(errorMessage)
    } finally {
      followUpSubmissionInProgress.current = false
      setBusy(false)
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon"><Network size={19} /></span>
          <div><strong>Memory Web</strong><small>Conversation workspace</small></div>
        </div>
        <nav className="sidebar-nav" aria-label="Workspace navigation">
          <button className="sidebar-nav-item active" onClick={fitGraphView}>
            <LayoutGrid size={16} /><span>Conversation graph</span>
          </button>
          <button className="sidebar-nav-item" onClick={() => searchInputRef.current?.focus()}>
            <Search size={16} /><span>Search messages</span>
          </button>
        </nav>
        <div className="sidebar-divider" />
        <section className="sidebar-connection" aria-label="API connection">
          <div className="sidebar-section-heading"><span>WORKSPACE</span><span className="local-badge">LOCAL</span></div>
          <form className="auth-form" onSubmit={submitCredentials}>
            <span className="connection-title">API connection</span>
            <label>
              <span>API username</span>
              <input
                autoComplete="off"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
            <label>
              <span>API password</span>
              <input
                type="password"
                autoComplete="off"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <button className="search-button" type="submit" disabled={authBusy}>
              {authBusy ? 'Connecting…' : 'Connect'}
            </button>
          </form>
          {authError && <p className="search-message search-error" role="alert">{authError}</p>}
        </section>
        <div className="sidebar-foot"><span className="sidebar-foot-mark" /><span>Private conversation space</span></div>
      </aside>
      <div className="workspace-shell">
        <header className="topbar">
          <div className="topbar-title">
            <span className="topbar-kicker">CONVERSATIONS <span>/</span> DEMO</span>
            <h1>Conversation graph</h1>
          </div>
          <div className="top-actions">
            <span className={`connection-status${status.startsWith('Connected') ? ' is-connected' : ''}`}>
              <span className="status-dot" />{status}
            </span>
            <button
              className={`conversation-link-button${conversationLinkCopyFeedback ? ` is-${conversationLinkCopyFeedback}` : ''}`}
              type="button"
              disabled={!activeConversationId}
              aria-label={conversationLinkCopyFeedback === 'copied'
                ? 'Conversation link copied'
                : conversationLinkCopyFeedback === 'failed'
                  ? 'Copy conversation link failed'
                  : 'Copy conversation link'}
              title="Copy conversation link"
              onClick={() => void copyConversationLink()}
            >
              {conversationLinkCopyFeedback === 'copied' ? <Check size={14} /> : <Copy size={14} />}
              {conversationLinkCopyFeedback && (
                <span>{conversationLinkCopyFeedback === 'copied' ? 'Copied' : 'Copy failed'}</span>
              )}
            </button>
            <button
              className="fit-graph-button"
              type="button"
              onClick={fitGraphView}
              disabled={!shouldEnableFitGraph(nodes.length)}
              aria-label="Fit Graph"
              title="Fit Graph (F)"
            >
              <Maximize size={14} />
              <span>Fit Graph</span>
            </button>
            <button className="refresh-button" onClick={() => void refresh()} disabled={!credentials || authBusy}>
              <RotateCw size={14} className={authBusy ? 'is-spinning' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </header>
        <section className="workspace">
          <div className="graph-area">
          <section className="conversation-search" aria-label="Search conversation">
            <form
              className="search-form"
              onSubmit={(event) => void submitSearch(event)}
              aria-busy={shouldShowSearchLoading(searchBusy)}
            >
              <div className="search-input-wrap">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  maxLength={SEARCH_MAX_LENGTH}
                  value={searchQuery}
                  onChange={(event) => {
                    searchRequestId.current += 1
                    setSearchQuery(limitSearchQuery(event.target.value))
                    setSearchResults([])
                    setSearchError('')
                    setHasSearched(false)
                    setSearchBusy(false)
                  }}
                  onKeyDown={(event) => {
                    if (shouldClearSearchOnEscape(event.key, event.target, searchInputRef.current)) {
                      clearSearch()
                    }
                  }}
                  placeholder="Search messages and topics…"
                  aria-label="Search messages and topics"
                />
                {shouldShowClearSearchButton(searchQuery) && (
                  <button
                    className="search-clear-button"
                    type="button"
                    aria-label="Clear search"
                    onClick={clearSearch}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                )}
                <span
                  className="search-character-count"
                  aria-label={`${getSearchCharacterCount(searchQuery)} characters`}
                >
                  {getSearchCharacterCount(searchQuery)}
                </span>
                {shouldShowSearchShortcutHint(searchQuery) && (
                  <span className="search-shortcut-hint-wrap">
                    <kbd
                      className="search-shortcut-hint"
                      tabIndex={0}
                      aria-describedby="search-shortcut-tooltip"
                      title={SEARCH_SHORTCUT_TOOLTIP}
                    >/</kbd>
                    <span
                      className="search-shortcut-tooltip"
                      id="search-shortcut-tooltip"
                      role="tooltip"
                    >
                      {SEARCH_SHORTCUT_TOOLTIP}
                    </span>
                  </span>
                )}
              </div>
              <button className="search-button" type="submit" disabled={!credentials || shouldShowSearchLoading(searchBusy)}>
                {shouldShowSearchLoading(searchBusy) ? 'Searching…' : 'Search'}
              </button>
            </form>
            {searchError ? (
              <p className="search-message search-error" role="alert">{searchError}</p>
            ) : shouldShowSearchLoading(searchBusy) ? (
              <p className="search-message" role="status" aria-live="polite">
                <><RotateCw size={10} className="is-spinning" aria-hidden="true" /> Searching conversation…</>
              </p>
            ) : shouldShowSearchEmptyState(searchQuery, searchResults.length, hasSearched, searchBusy, searchError) ? (
              <div className="search-empty-state" role="status" aria-live="polite">
                <Search size={18} aria-hidden="true" />
                <strong>No matching conversations found.</strong>
                <span>Try another search term.</span>
              </div>
            ) : (
              <p className="search-message" aria-live="polite">
                {getSearchStatus(searchQuery, searchResults.length, hasSearched)}
              </p>
            )}
            {searchResults.length > 0 && (
              <ul className="search-results" aria-label="Search results">
                {searchResults.map((result) => (
                  <li className="search-result-item" key={result.id}>
                    <button
                      className="search-result"
                      type="button"
                      onClick={() => selectSearchResult(result)}
                    >
                      <span className="search-result-meta">{result.kind} · {result.role}</span>
                      <span className="search-result-excerpt">
                        {getSearchHighlightSegments(result.excerpt, normalizeSearchQuery(searchQuery)).map((segment, index) => (
                          segment.highlighted
                            ? <mark className="search-result-highlight" key={index}>{segment.text}</mark>
                            : <span key={index}>{segment.text}</span>
                        ))}
                      </span>
                    </button>
                    <button
                      className={`search-result-copy${searchCopyFeedback?.id === result.id ? ` is-${searchCopyFeedback.status}` : ''}`}
                      type="button"
                      aria-label={searchCopyFeedback?.id === result.id && searchCopyFeedback.status === 'failed' ? 'Copy failed' : 'Copy matching message'}
                      title={searchCopyFeedback?.id === result.id ? (searchCopyFeedback.status === 'copied' ? 'Copied' : 'Copy failed') : 'Copy matching message'}
                      onClick={() => void copySearchResult(result)}
                    >
                      {searchCopyFeedback?.id === result.id && searchCopyFeedback.status === 'copied'
                        ? <Check size={11} />
                        : <Copy size={11} />}
                      {searchCopyFeedback?.id === result.id && (
                        <span>{searchCopyFeedback.status === 'copied' ? 'Copied' : 'Copy failed'}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="graph-canvas">
            <div className="canvas-heading">
              <div><span className="canvas-heading-icon"><Network size={14} /></span><span>Conversation map</span></div>
              <span className="demo-pill">DEMO DATA</span>
            </div>
            <div className="graph-stats" aria-label="Conversation graph statistics" aria-live="polite">
              <span><strong>{graphStatistics.nodeCount}</strong> Nodes</span>
              <span><strong>{graphStatistics.edgeCount}</strong> Connections</span>
            </div>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={handleNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeDragStop={onNodeDragStop}
              onConnect={onConnect}
              onInit={(instance) => { flowInstance.current = instance }}
              onNodeClick={(_, node) => {
                const item = allMessages.find((message) => message.id === node.id)
                if (item) {
                  setSelected(item)
                  setFollowUpError('')
                }
              }}
              onPaneClick={() => {
              setSelected(null)
              setFollowUpError('')
              }}
              fitView
              fitViewOptions={{ padding: 0.22 }}
            >
              <Background color="#292929" gap={24} size={1.1} />
              <Controls position="bottom-left" />
              {nodes.length > 0 && (
                <MiniMap
                  position="bottom-right"
                  nodeColor="#A0A0A0"
                  maskColor="rgba(10, 10, 10, 0.72)"
                />
              )}
            </ReactFlow>
            {authBusy || nodes.length === 0 ? (
              <div className="canvas-empty-state" role="status" aria-live="polite">
                <span className="canvas-empty-icon" aria-hidden="true">{authBusy ? <RotateCw size={19} className="is-spinning" /> : <Network size={19} />}</span>
                <strong>{authBusy ? 'Connecting to your graph' : status.startsWith('Connected') ? 'The conversation graph is empty' : credentials ? 'Graph unavailable' : 'Connect to load your graph'}</strong>
                {authBusy ? (
                  <span>Loading conversation nodes…</span>
                ) : status.startsWith('Connected') ? (
                  <span>Start a conversation to see nodes appear.</span>
                ) : credentials ? (
                  <span>Check the connection status above and refresh to try again.</span>
                ) : (
                  <span>Connect to load your conversation map.</span>
                )}
              </div>
            ) : null}
          </div>
        </div>
        <aside ref={inspectorRef} className="inspector">
          <div className="inspector-heading">
            <div className="panel-title"><MessageSquare size={16} /><h2>Node inspector</h2></div>
            <span className="inspector-indicator" />
          </div>
          {selectedNode ? (
            <>
              <div className={`inspector-node-type${selectedNode.kind === 'topic' ? ' is-topic' : selectedNode.role === 'user' ? ' is-user' : ' is-assistant'}`}>
                {selectedNode.kind === 'topic' ? <Brain size={13} /> : selectedNode.role === 'user' ? <UserRound size={13} /> : <Bot size={13} />}
                <span>{selectedNode.kind === 'topic' ? 'Topic / memory' : selectedNode.role}</span>
              </div>
              <div className="message-content-section">
                <span className="message-content-label">FULL MESSAGE</span>
                <div className="message-content" aria-label="Full message">
                  {getConversationNodeText(selectedNode.content).fullMessage}
                </div>
              </div>
              <div className="metadata-card">
                <span className="metadata-heading">NODE DETAILS</span>
                <div className="meta-row"><span>Node ID</span><code>{selectedNode.id.slice(0, 12)}</code></div>
                <div className="meta-row"><span>Type</span><span className="metadata-value">{selectedNode.kind}</span></div>
                <div className="meta-row"><span>Role</span><span className="metadata-value">{selectedNode.role}</span></div>
              </div>
              <div className="divider" />
              <div className="follow-up-heading"><h3>Follow-up</h3><span>AI RESPONSE</span></div>
              <p className="hint">Your question uses this node's conversation ancestry as context. Gemini generates the response.</p>
              <div className="mode-switch">
                <button className={mode === 'branch' ? 'mode active' : 'mode'} disabled={busy} onClick={() => {
                  setMode('branch')
                  setFollowUpError('')
                }}><GitBranch size={15} /> Branch</button>
                <button className={mode === 'continue' ? 'mode active' : 'mode'} disabled={busy} onClick={() => {
                  setMode('continue')
                  setFollowUpError('')
                }}><Plus size={15} /> Continue</button>
              </div>
              <textarea disabled={busy} value={prompt} onChange={(event) => {
                setPrompt(event.target.value)
                setFollowUpError('')
              }} placeholder="Ask a follow-up about this node…" rows={4} />
              <button className="primary" onClick={() => void submitFollowUp()} disabled={!credentials || busy || !prompt.trim()}><Send size={14} />{busy ? 'Adding…' : 'Add follow-up'}</button>
              {retryRequest && <button className="primary" onClick={() => void submitFollowUp(true)} disabled={!credentials || busy}><RotateCw size={14} />Retry follow-up</button>}
              {followUpError && <p className="follow-up-error" role="alert">{followUpError}</p>}
            </>
          ) : (
            <div className="empty-state"><span className="empty-state-icon"><Network size={21} /></span><strong>Select a node to inspect</strong><p>Choose a message or topic in the graph to read its full message and create a follow-up.</p></div>
          )}
          <div className="panel-foot"><span className="panel-foot-dot" />Memory Web <span>·</span> Local workspace</div>
        </aside>
        </section>
      </div>
      {showBackToTop && (
        <button
          className="back-to-top"
          type="button"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => {
            window.scrollTo({ top: 0, behavior: 'smooth' })
            inspectorRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
      )}
    </main>
  )
}
