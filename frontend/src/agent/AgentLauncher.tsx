import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import type { AgentHostSource } from './hostIntegration'
import { useAgent } from './AgentContext'

export function AgentLauncher({
  children,
  className = '', source, useCurrentPage = false,
}: {
  children?: ReactNode
  className?: string
  source?: AgentHostSource
  useCurrentPage?: boolean
}) {
  const workspace = useAgent()
  const { t } = useI18n()
  return (
    <button
      type="button"
      className={`agent-launcher ${className}`}
      onClick={() => {
        const selected = source ?? (useCurrentPage ? workspace.host?.readCurrentPage?.() : null)
        if (selected) workspace.openForSource(selected)
        else workspace.setOpen(true)
      }}
    >
      <MessageCircle size={16} aria-hidden="true" />
      {children ?? t('openAgent')}
    </button>
  )
}
