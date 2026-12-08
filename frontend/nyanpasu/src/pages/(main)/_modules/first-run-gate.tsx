import ShieldRounded from '~icons/material-symbols/shield-rounded'
import { PropsWithChildren, useState } from 'react'
import { Button } from '@nyanpasu/ui/button'
import { EmptyState } from '@nyanpasu/ui/empty-state'
import { LoadingIndicator } from '@nyanpasu/ui/loading-indicator'
import { DefaultHeader, MacOSHeader } from '@/components/window/system-titlebar'
import { m } from '@/paraglide/messages'
import { formatError } from '@/utils'
import { useLockFn } from '@nyanpasu/hooks'
import { usePlatform } from '@nyanpasu/platform/react'
import { useRpc, useUsageNoticeRequired } from '@nyanpasu/query'

function GateFrame({ children }: PropsWithChildren) {
  const platform = usePlatform()
  const Header = platform.clientOs === 'macos' ? MacOSHeader : DefaultHeader
  return (
    <div
      data-slot="first-run-gate"
      className="bg-surface-container-low text-on-surface dark:bg-surface flex h-dvh min-w-0 flex-col"
    >
      {platform.surface === 'desktop' && (
        <Header>
          <span data-tauri-drag-region className="text-sm font-medium">
            Clash Nyanpasu
          </span>
        </Header>
      )}
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4">
        {children}
      </main>
    </div>
  )
}

export function FirstRunGate({ children }: PropsWithChildren) {
  const required = useUsageNoticeRequired()
  const platform = usePlatform()
  const rpc = useRpc()
  const [entryError, setEntryError] = useState<string>()
  const continueSetup = useLockFn(async () => {
    setEntryError(undefined)
    try {
      await rpc.createMainWindow()
    } catch (error) {
      setEntryError(formatError(error))
    }
  })

  // Do not mount the main UI until the host's gate decision is known.
  if (required.isError) {
    return (
      <GateFrame>
        <EmptyState
          message={m.first_run_notice_status_failed({
            error: formatError(required.error),
          })}
        >
          <Button variant="stroked" onClick={() => required.refetch()}>
            {m.first_run_notice_retry()}
          </Button>
        </EmptyState>
      </GateFrame>
    )
  }
  if (required.data === false) return children
  if (required.isPending) {
    return (
      <GateFrame>
        <LoadingIndicator />
      </GateFrame>
    )
  }
  return (
    <GateFrame>
      <EmptyState
        icon={ShieldRounded}
        className="max-w-xl"
        message={
          <h1 className="text-on-surface text-xl font-semibold">
            {m.first_run_gate_browser()}
          </h1>
        }
        description={m.first_run_gate_description()}
      >
        {platform.surface === 'desktop' && (
          <Button variant="flat" className="min-h-12" onClick={continueSetup}>
            {m.first_run_gate_desktop_action()}
          </Button>
        )}
        {entryError && (
          <p role="alert" className="text-error text-sm">
            {entryError}
          </p>
        )}
      </EmptyState>
    </GateFrame>
  )
}
