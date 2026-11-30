import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { CalendarDays, PanelsTopLeft } from 'lucide-react'
import { AgentLauncher, AgentSidebar, CornAgentWorkspaceProvider, type AgentHostAdapter } from '../agent'
import { useI18n } from '../i18n'
import { translate } from '../i18n/catalog'
import { createSidebarDemoTransport, demoProjects, demoProjectType, sidebarDemoTitle, type DemoProject } from './sidebarDemoTransport'

const getSelected = () => new URLSearchParams(window.location.search).get('project') ?? 'website'
const subscribe = (listener: () => void) => {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

function selectProject(id: string) {
  if (getSelected() === id) return
  const next = new URL(window.location.href)
  next.searchParams.set('project', id)
  window.history.pushState({}, '', next.pathname + next.search + next.hash)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function SidebarExamplePage() {
  const { locale } = useI18n()
  const [demo] = useState(() => createSidebarDemoTransport(locale))
  useLayoutEffect(() => { demo.setLocale(locale) }, [demo, locale])
  const [rows, setRows] = useState(demoProjects)
  const selectedId = useSyncExternalStore(subscribe, getSelected, () => 'website')
  const selected = rows.find(project => project.id === selectedId) ?? rows[0]
  const host = useMemo<AgentHostAdapter>(() => ({
    readCurrentPage: () => ({
      type: demoProjectType, id: selected.id, title: sidebarDemoTitle(selected, locale), version: String(selected.version),
    }),
    navigate: ({ type, id }) => {
      if (type !== demoProjectType || !demo.project(id)) return false
      selectProject(id)
      return true
    },
    navigateOnLiveRequest: true,
    onCommittedChanges: ({ changes, truncated }) => {
      const ids = new Set(changes.filter(change => change.resource_type === demoProjectType).map(change => change.resource_id))
      if (ids.size || truncated) setRows(current => current.map(row =>
        ids.has(row.id) || truncated ? demo.project(row.id) ?? row : row))
    },
    suggestedPrompts: (source) => {
      if (source.type !== demoProjectType) return []
      const other = source.id === 'website' ? 'hostDemoGuide' : 'hostDemoWebsite'
      const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate(locale, key, params)
      return [
        { id: 'summarize', label: t('hostDemoSummarize'), prompt: t('hostDemoSummarizePrompt') },
        { id: 'reschedule', label: t('hostDemoReschedule'), prompt: t('hostDemoReschedulePrompt') },
        { id: 'open-other', label: t('hostDemoOpenOther'), prompt: t('hostDemoOpenOtherPrompt', { title: t(other) }) },
      ]
    },
  }), [demo, locale, selected])

  return <CornAgentWorkspaceProvider principalKey="cornagent-sidebar-demo" transport={demo.transport} host={host}>
    <DemoProjectPage rows={rows} selected={selected} />
  </CornAgentWorkspaceProvider>
}

function DemoProjectPage({ rows, selected }: { rows: readonly DemoProject[]; selected: DemoProject }) {
  const { t, locale } = useI18n()
  return <div className="sidebar-example-shell">
    <section className="sidebar-example-workspace">
      <header className="topbar">
        <strong>{t('sidebarExample')}</strong><span className="spacer" />
        <AgentLauncher useCurrentPage />
      </header>
      <div className="sidebar-example-projects">
        <h1>{t('hostDemoTitle')}</h1>
        <p>{t('hostDemoDescription')}</p>
        <div className="sidebar-example-project-tabs" role="group" aria-label={t('hostDemoTitle')}>
          {rows.map(row => <button type="button" className="agent-host-button" aria-pressed={row.id === selected.id}
            key={row.id} onClick={() => selectProject(row.id)}>{sidebarDemoTitle(row, locale)}</button>)}
        </div>
        <article className="sidebar-example-project" aria-labelledby="sidebar-example-title">
          <div className="sidebar-example-project-heading">
            <PanelsTopLeft size={20} aria-hidden="true" />
            <h2 id="sidebar-example-title">{sidebarDemoTitle(selected, locale)}</h2>
          </div>
          <div className="sidebar-example-project-meta">
            <span><CalendarDays size={16} aria-hidden="true" />{t('hostDemoDueDate')}</span>
            <time dateTime={selected.due}>{selected.due}</time>
          </div>
          <div className="sidebar-example-project-meta">
            <span>{t('hostContextVersion', { version: String(selected.version) })}</span>
          </div>
        </article>
        <p className="sidebar-example-hint">{t('hostDemoHint')}</p>
      </div>
    </section>
    <AgentSidebar layout="docked" />
  </div>
}
