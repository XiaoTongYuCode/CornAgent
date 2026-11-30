import { useMemo, type ReactNode } from 'react'
import { HttpAgentTransport } from '../api/client'
import type { CornAgentApiTransport } from '../api/transport'
import { AppProviders } from '../app/AppProviders'
import { I18nProvider } from '../i18n'
import { AgentContext } from './AgentContext'
import type { AgentHostAdapter } from './hostIntegration'
import { HttpAgentGateway } from './gateway'
import { useAgentWorkspace } from './useAgentWorkspace'

export interface CornAgentProviderProps {
  children: ReactNode
  apiBaseUrl?: string
  principalKey?: string
  /** null starts a blank conversation; undefined lets the workspace select its latest session. */
  sessionId?: string | null
  transport?: CornAgentApiTransport
  host?: AgentHostAdapter
}

export function CornAgentProvider({ children, ...options }: CornAgentProviderProps) {
  return (
    <I18nProvider>
      <AppProviders>
        <CornAgentWorkspaceProvider {...options}>{children}</CornAgentWorkspaceProvider>
      </AppProviders>
    </I18nProvider>
  )
}

/** An isolated workspace inside an existing application theme and locale boundary. */
export function CornAgentWorkspaceProvider({
  children,
  apiBaseUrl = '/api/v1',
  principalKey = 'cornagent-local',
  sessionId,
  transport,
  host,
}: CornAgentProviderProps) {
  const gateway = useMemo(
    () => new HttpAgentGateway(transport ?? new HttpAgentTransport(apiBaseUrl)),
    [apiBaseUrl, transport],
  )
  const workspace = useAgentWorkspace(gateway, principalKey, sessionId, host)
  return <AgentContext.Provider value={workspace}>{children}</AgentContext.Provider>
}
