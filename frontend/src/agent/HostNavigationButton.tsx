import { useRef, useState } from 'react'
import { useI18n } from '../i18n'
import type { AgentHostAdapter, AgentHostTarget } from './hostIntegration'

export function HostNavigationButton({ target, navigate }: {
  target: AgentHostTarget
  navigate: NonNullable<AgentHostAdapter['navigate']>
}) {
  const { t } = useI18n()
  const inFlight = useRef(false)
  const [status, setStatus] = useState<'idle' | 'opening' | 'failed'>('idle')
  return <div className="agent-host-navigation">
    <button className="agent-host-button" type="button" disabled={status === 'opening'} onClick={() => {
      if (inFlight.current) return
      inFlight.current = true
      setStatus('opening')
      void Promise.resolve().then(() => navigate(target)).then(
        (opened) => setStatus(opened ? 'idle' : 'failed'),
        () => setStatus('failed'),
      ).finally(() => { inFlight.current = false })
    }}>{t('operationOpenRecord')}</button>
    {status === 'failed' && <span role="status">{t('hostNavigationUnavailable')}</span>}
  </div>
}
