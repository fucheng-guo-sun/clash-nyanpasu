import '@/assets/styles/tailwind.css'
import '@nyanpasu/theme/styles/theme.css'
import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { FirstRunGate } from '@/pages/(main)/_modules/first-run-gate'
import { m } from '@/paraglide/messages'
import { PlatformProvider } from '@nyanpasu/platform/react'

const backend = vi.hoisted(() => ({
  required: true as boolean | undefined,
  error: null as Error | null,
  createMainWindow: vi.fn(),
  refetch: vi.fn(),
}))
vi.mock('@nyanpasu/query', () => ({
  useUsageNoticeRequired: () => ({
    data: backend.required,
    isError: backend.error !== null,
    isPending: backend.required === undefined && backend.error === null,
    error: backend.error,
    refetch: backend.refetch,
  }),
  useRpc: () => ({ createMainWindow: backend.createMainWindow }),
}))
vi.mock('@/components/window/system-titlebar', () => ({
  DefaultHeader: ({ children }: { children: React.ReactNode }) => (
    <header>{children}</header>
  ),
  MacOSHeader: ({ children }: { children: React.ReactNode }) => (
    <header>{children}</header>
  ),
}))

async function open(
  surface: 'desktop' | 'browser',
  required: boolean | undefined,
  onTestFinished: (cleanup: () => Promise<void> | void) => void,
  error: Error | null = null,
) {
  backend.required = required
  backend.error = error
  backend.createMainWindow.mockClear()
  backend.refetch.mockClear()
  const view = await render(
    <PlatformProvider
      platform={{ surface, clientOs: 'windows' }}
      bridge={surface === 'desktop' ? 'tauri' : 'none'}
    >
      <FirstRunGate>
        <p>Original main UI</p>
      </FirstRunGate>
    </PlatformProvider>,
  )
  onTestFinished(async () => {
    await view.unmount()
  })
  return view
}

test('required on browser replaces the app and offers no desktop action', async ({
  onTestFinished,
}) => {
  await open('browser', true, onTestFinished)
  await expect.element(page.getByText(m.first_run_gate_browser())).toBeVisible()
  await expect
    .element(page.getByText('Original main UI'))
    .not.toBeInTheDocument()
  await expect
    .element(
      page.getByRole('button', { name: m.first_run_gate_desktop_action() }),
    )
    .not.toBeInTheDocument()
})

test('required on desktop routes Continue setup through the existing entry command', async ({
  onTestFinished,
}) => {
  await open('desktop', true, onTestFinished)
  await page
    .getByRole('button', { name: m.first_run_gate_desktop_action() })
    .click()
  await expect.poll(() => backend.createMainWindow).toHaveBeenCalledOnce()
  await expect
    .element(page.getByText('Original main UI'))
    .not.toBeInTheDocument()
})

test.for(['browser', 'desktop'] as const)(
  'accepted on %s renders the original main UI',
  async (surface, { onTestFinished }) => {
    await open(surface, false, onTestFinished)
    await expect.element(page.getByText('Original main UI')).toBeVisible()
    await expect
      .element(page.getByText(m.first_run_gate_browser()))
      .not.toBeInTheDocument()
  },
)

test('a failed gate query does not disclose main UI and may be retried', async ({
  onTestFinished,
}) => {
  await open('browser', undefined, onTestFinished, new Error('offline'))
  await expect
    .element(page.getByText('Original main UI'))
    .not.toBeInTheDocument()
  await page.getByRole('button', { name: m.first_run_notice_retry() }).click()
  expect(backend.refetch).toHaveBeenCalledOnce()
})
