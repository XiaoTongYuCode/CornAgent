import type { AgentContentPart } from './types'
import type { AgentOperationChange } from './operationEvidence'

export interface AgentHostTarget {
  type: string
  id: string
}

export interface AgentHostSource extends AgentHostTarget {
  title: string
  version?: string
}

export interface AgentHostPrompt {
  id: string
  label: string
  prompt: string
}

export interface AgentHostCommit {
  sessionId: string
  runId: string
  receiptId: string
  changes: readonly AgentOperationChange[]
  truncated: boolean
}

export interface AgentHostAdapter {
  /** Optional current page/selection accessor. Called only by an explicit host launcher. */
  readCurrentPage?: () => AgentHostSource | null
  /** Resolve a typed target through the host router and enforce its access policy. Never trust a model URL. */
  navigate?: (target: AgentHostTarget) => boolean | Promise<boolean>
  /** Default off. Only actions from runs started by this open workspace are eligible; history is not. */
  navigateOnLiveRequest?: boolean
  /** Idempotent host-cache invalidation, not a request to repeat the write. */
  onCommittedChanges?: (receipt: AgentHostCommit) => void | Promise<void>
  suggestedPrompts?: (source: AgentHostSource) => readonly AgentHostPrompt[]
}

export function sourceReference(source: AgentHostSource) {
  return { source_type: source.type, source_id: source.id,
    ...(source.version !== undefined ? { source_version: source.version } : {}) }
}

export function sourceFromSession(value: Record<string, unknown> | undefined): AgentHostSource | null {
  if (!value || typeof value.source_type !== 'string' || typeof value.source_id !== 'string') return null
  const payload = value.verified_payload
  const title = payload && typeof payload === 'object' && 'title' in payload ? payload.title : null
  return { type: value.source_type, id: value.source_id,
    title: typeof title === 'string' && title.trim() ? title : value.source_id,
    ...(typeof value.source_version === 'string' ? { version: value.source_version } : {}) }
}

export function navigationRequest(part: AgentContentPart): AgentHostTarget | null {
  const metadata = part.metadata as Record<string, unknown> | undefined
  if (part.kind !== 'tool_call' || metadata?.tool_name !== 'open_host_resource' ||
      metadata.status !== 'completed' || metadata.failed === true) return null
  const result = metadata.result
  if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true ||
      !('host_navigation' in result)) return null
  const target = result.host_navigation
  if (!target || typeof target !== 'object' || !('type' in target) || !('id' in target) ||
      typeof target.type !== 'string' || typeof target.id !== 'string' ||
      !/^[\w.:-]{1,100}$/.test(target.type) || !target.id.trim() || target.id.length > 200 ||
      [...target.id].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null
  return { type: target.type, id: target.id }
}
