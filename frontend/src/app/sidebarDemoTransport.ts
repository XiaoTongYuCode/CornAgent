import type { AgentContentPart, AgentRunStatus } from '../agent/types'
import { CornAgentApiError, type CornAgentApiTransport } from '../api/transport'
import { translate, type Locale } from '../i18n/catalog'

export interface DemoProject { id: string; title: string; due: string; version: number }
export const demoProjectType = 'demo.project'
export const demoProjects: readonly DemoProject[] = [
  { id: 'website', title: 'Website refresh', due: '2026-12-02', version: 1 },
  { id: 'guide', title: 'Help center', due: '2026-12-03', version: 1 },
]

interface DemoRun {
  id: string; session_id: string; user_message_id: string; assistant_message_id: string
  status: AgentRunStatus; kind: 'create'; stream_epoch: number; next_sequence: number
  provider_usage: Record<string, never>; error_code: null; error_message: null; created_at: string; updated_at: string
}
interface Message {
  id: string; session_id: string; role: 'user' | 'assistant'; markdown: string
  parent_message_id: string | null; content_parts: AgentContentPart[]; attachments: []
  version_group_id: string; version_index: number; previous_version_id: null; next_version_id: null
  version_count: number; supersedes_message_id: null; process_started_at: string; process_completed_at: string | null
  run: DemoRun | null; created_at: string; updated_at: string
}
interface Session {
  id: string; title: string; context: Record<string, unknown>; active_leaf_message_id: string | null
  messages: Message[]; active_run: DemoRun | null; next_before: null; created_at: string; updated_at: string
}
interface Execution {
  run: DemoRun
  session: Session
  message: Message
  parts: AgentContentPart[]
  navigation?: AgentContentPart
  pending?: { projectId: string; due: string; expectedVersion: number }
  subscribers: Set<(event: string, data: unknown) => void>
}

/** Isolated, deterministic sample host. No network, model, real project or shared session writes. */
export function sidebarDemoTitle(project: DemoProject, locale: Locale) {
  return translate(locale, project.id === 'website' ? 'hostDemoWebsite' : 'hostDemoGuide')
}

export function createSidebarDemoTransport(initialLocale: Locale) {
  let locale = initialLocale
  const projectTitle = (project: DemoProject) => sidebarDemoTitle(project, locale)
  const projects = new Map(demoProjects.map(project => [project.id, { ...project }]))
  const sessions = new Map<string, Session>()
  const executions = new Map<string, Execution>()
  const mutationResults = new Map<string, unknown>()
  let sequence = 0
  const next = (name: string) => `demo-${name}-${++sequence}`
  const words = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const fail = (status: number, code: string) => new CornAgentApiError(status, code, code)
  const project = (id: string) => {
    const row = projects.get(id)
    return row ? { ...row } : null
  }
  const complete = (execution: Execution, message: string, change?: AgentContentPart) => {
    const markdown: AgentContentPart = { id: next('text'), kind: 'markdown', content: message }
    execution.parts = [...execution.parts, ...(change ? [change] : []), markdown]
    execution.run = { ...execution.run, status: 'completed', updated_at: new Date().toISOString() }
    Object.assign(execution.message, {
      markdown: message, content_parts: execution.parts, run: execution.run, process_completed_at: execution.run.updated_at,
    })
    execution.session.active_run = null
    for (const notify of execution.subscribers) notify('snapshot', snapshot(execution))
  }
  const snapshot = (execution: Execution) => ({
    run: execution.run, draft_markdown: execution.message.markdown, reasoning_markdown: '',
    content_parts: execution.parts, replace: true,
  })
  function message(session: Session, role: Message['role'], content: string, time: string): Message {
    const id = next(role)
    const row: Message = {
      id, role, markdown: content, session_id: session.id, attachments: [], content_parts: [],
      parent_message_id: session.active_leaf_message_id, version_group_id: id, version_index: 1,
      previous_version_id: null, next_version_id: null, version_count: 1, supersedes_message_id: null,
      process_started_at: time, process_completed_at: role === 'user' ? time : null,
      run: null, created_at: time, updated_at: time,
    }
    session.messages.push(row)
    session.active_leaf_message_id = id
    return row
  }
  const start = (session: Session, content: string) => {
    if (session.active_run) throw fail(409, 'agent_run_active')
    const now = new Date().toISOString()
    const user = message(session, 'user', content, now)
    const assistant = message(session, 'assistant', '', now)
    const run: DemoRun = {
      id: next('run'), session_id: session.id, user_message_id: user.id, assistant_message_id: assistant.id,
      status: 'running', kind: 'create', stream_epoch: 0, next_sequence: 4, provider_usage: {},
      error_code: null, error_message: null, created_at: now, updated_at: now,
    }
    const execution: Execution = { run, session, message: assistant, parts: [], subscribers: new Set() }
    session.active_run = run
    executions.set(run.id, execution)
    const bound = project(String(session.context.source_id ?? ''))
    const explicitOpen = /(?:^|\s)(?:open|navigate to)\s|^(?:请)?(?:打开|跳转到)/i.test(content.trim())
    if (explicitOpen) {
      const target = [...projects.values()].find(row => [row.title, projectTitle(row), row.id,
        row.id === 'website' ? '官网改版' : '帮助中心',
      ].some(name => content.toLocaleLowerCase().includes(name.toLocaleLowerCase()))) ?? (
        /^(?:请)?打开(?:当前记录|这条记录)[。！! ]*$|^open (?:the )?(?:current|this) (?:record|project)[.! ]*$/i.test(content.trim()) ? bound : null
      )
      if (target) execution.navigation = {
        id: next('open'), kind: 'tool_call', title: words('请求打开记录', 'Open record requested'), content: projectTitle(target),
        metadata: { tool_name: 'open_host_resource', status: 'completed',
          result: { ok: true, host_navigation: { type: demoProjectType, id: target.id } } },
      }
      else complete(execution, words('没有找到你指定的示例项目。', 'The requested demo project was not found.'))
    } else if (bound && /截止|due date|deadline/i.test(content) && /改|延|move|change|set/i.test(content)) {
      const due = content.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? (/周五|Friday/i.test(content) ? '2026-12-04' : null)
      if (!due || Number.isNaN(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due) {
        complete(execution, words('请输入有效的截止日期，如 2026-12-04。', 'Enter a valid due date, for example 2026-12-04.'))
      } else if (bound.due === due) {
        complete(execution, words('该日期没有变化，未写入。', 'That date is unchanged. Nothing was written.'))
      } else {
        execution.pending = { projectId: bound.id, due, expectedVersion: bound.version }
        run.status = 'waiting_for_user'
        execution.parts = [{
          id: next('approval'), kind: 'user_question',
          content: words(`将「${projectTitle(bound)}」的截止日期从 ${bound.due} 改为 ${due}？`,
            `Change the due date of “${projectTitle(bound)}” from ${bound.due} to ${due}?`),
          metadata: { question_id: run.id, run_id: run.id, tool_call_id: next('approval-tool'), status: 'pending',
            interaction: 'tool_approval', options: [
              { id: 'approve', content: words('确认', 'Confirm'), description: '' },
              { id: 'deny', content: words('取消', 'Cancel'), description: '' },
            ] },
        }]
      }
    } else {
      complete(execution, bound
        ? words(`当前项目：${projectTitle(bound)}。截止日期：${bound.due}（版本 ${bound.version}）。`,
          `Current project: ${projectTitle(bound)}. Due date: ${bound.due} (version ${bound.version}).`)
        : words('先从示例项目打开「询问AI」，将项目关联到新对话。', 'Open Ask AI from a demo project to attach it to a new conversation.'))
    }
    return run
  }

  const transport: CornAgentApiTransport = {
    kind: 'cornagent-http',
    async get<T>(path: string): Promise<T> {
      if (path === '/agent/status') return {
        available: true, file_input: { enabled: false, accepts: [], max_count: 0, max_total_bytes: 0 },
      } as T
      const [url, query = ''] = path.split('?')
      if (url === '/agent/sessions') {
        const filter = new URLSearchParams(query).get('query')?.toLocaleLowerCase() ?? ''
        return { data: [...sessions.values()].reverse().filter(row => row.title.toLocaleLowerCase().includes(filter)),
          next_cursor: null } as T
      }
      const id = url.match(/^\/agent\/sessions\/([^/]+)$/)?.[1]
      const session = id && sessions.get(decodeURIComponent(id))
      if (!session) throw fail(404, 'demo_session_not_found')
      return structuredClone(session) as T
    },
    async mutate<T>(path: string, options?: import('../api/transport').MutationOptions): Promise<T> {
      const body = (options?.body ?? {}) as { content?: string; context?: Record<string, unknown>; action?: string; option_id?: string }
      const key = options?.idempotencyKey ? `${path}:${options.idempotencyKey}` : null
      if (key && mutationResults.has(key)) return structuredClone(mutationResults.get(key)) as T
      const finish = (value: unknown) => {
        if (key) mutationResults.set(key, structuredClone(value))
        return structuredClone(value) as T
      }
      if (path === '/agent/sessions' && typeof body.content === 'string') {
        const source = body.context
        const bound = source?.source_type === demoProjectType ? project(String(source.source_id)) : null
        if (source && (!bound || String(bound.version) !== source.source_version)) throw fail(409, 'demo_source_changed')
        const context = bound ? { source_type: demoProjectType, source_id: bound.id,
          source_version: String(bound.version), verified_payload: { title: projectTitle(bound) } } : {}
        const now = new Date().toISOString()
        const session: Session = { id: next('session'), title: bound ? projectTitle(bound) : body.content.slice(0, 80),
          context, active_leaf_message_id: null, messages: [], active_run: null, next_before: null, created_at: now, updated_at: now }
        sessions.set(session.id, session)
        return finish({ session, run: start(session, body.content) })
      }
      const sessionId = path.match(/^\/agent\/sessions\/([^/]+)(?:\/messages)?$/)?.[1]
      const session = sessionId && sessions.get(decodeURIComponent(sessionId))
      if (session && options?.method === 'DELETE') {
        sessions.delete(session.id)
        for (const [id, entry] of executions) if (entry.session === session) executions.delete(id)
        return finish({ id: session.id, deleted: true })
      }
      if (session && path.endsWith('/messages') && typeof body.content === 'string') return finish(start(session, body.content))
      const id = path.match(/^\/agent\/questions\/([^/]+)\/respond$/)?.[1] ?? path.match(/^\/agent\/runs\/([^/]+)\/cancel$/)?.[1]
      const execution = id ? executions.get(decodeURIComponent(id)) : undefined
      if (!execution?.pending) throw fail(409, 'agent_question_already_resolved')
      const pending = execution.pending
      delete execution.pending
      const approved = body.action === 'answer' && body.option_id === 'approve'
      execution.parts = execution.parts.map(part => part.kind !== 'user_question' ? part : { ...part,
        metadata: { ...part.metadata, status: approved ? 'answered' : 'cancelled', ...(approved ? { selected_option_id: 'approve' } : {}) },
      })
      const existing = projects.get(pending.projectId)
      if (!approved || !existing || existing.version !== pending.expectedVersion) {
        complete(execution, approved
          ? words('记录已被其他操作更新。没有写入，请重新选中最新版本。', 'The project changed. Nothing was written. Open the latest version.')
          : words('已取消，没有修改项目。', 'Cancelled. No project changes were made.'))
        return finish({ ok: false })
      }
      const before = existing.due
      existing.due = pending.due
      existing.version += 1
      complete(execution, words('已更新项目的截止日期。', 'The project due date was updated.'), {
        id: next('receipt'), kind: 'tool_call', title: words('更新项目', 'Update project'), content: '',
        metadata: { tool_name: 'update_demo_project', status: 'completed',
          operation_outcome: { state: 'committed', counts: { committed: 1 } },
          changes: [{ resource_type: demoProjectType, resource_id: existing.id, action: 'update',
            title: projectTitle(existing), fields: [{ label: words('截止日期', 'Due date'), before, value: existing.due }] }],
        },
      })
      return finish({ ok: true })
    },
    async openEventStream({ path, signal: abort }) {
      const id = path?.match(/\/runs\/([^/]+)\/stream$/)?.[1]
      const execution = id ? executions.get(decodeURIComponent(id)) : undefined
      if (!execution) throw fail(404, 'demo_run_not_found')
      const encoder = new TextEncoder()
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          let cursor = 0
          let closed = false
          const close = () => {
            if (closed) return
            closed = true
            execution.subscribers.delete(emit)
            abort.removeEventListener('abort', close)
            controller.close()
          }
          const emit = (event: string, data: unknown) => {
            if (closed) return
            controller.enqueue(encoder.encode(`id: 0:${++cursor}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
            if (execution.run.status === 'completed') close()
          }
          if (abort.aborted) { close(); return }
          abort.addEventListener('abort', close, { once: true })
          emit('snapshot', snapshot(execution))
          if (execution.navigation) {
            const item = execution.navigation
            delete execution.navigation
            emit('tool_call', item)
            execution.parts.push(item)
            complete(execution, words('已提供打开记录的入口。', 'The open-record action is ready.'))
            emit('snapshot', snapshot(execution))
          } else if (!closed) execution.subscribers.add(emit)
        },
      }), { headers: { 'content-type': 'text/event-stream' } })
    },
  }
  return { transport, project, setLocale: (value: Locale) => { locale = value } }
}
