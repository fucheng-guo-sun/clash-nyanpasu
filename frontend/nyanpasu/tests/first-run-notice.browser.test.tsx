import '@nyanpasu/theme/styles/theme.css'
import '@/assets/styles/tailwind.css'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { Route as WindowPage } from '@/pages/(first-run)/first-run/index'
import { Route as WindowLayout } from '@/pages/(first-run)/first-run/route'
import { m } from '@/paraglide/messages'
import {
  getLocale,
  locales,
  overwriteGetLocale,
  type Locale,
} from '@/paraglide/runtime'
import { PlatformProvider } from '@nyanpasu/platform/react'
import { QueryClient } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { TestQueryProvider } from './query-provider'

vi.hoisted(() => vi.stubGlobal('isTauri', true))
beforeEach(() => vi.stubGlobal('isTauri', true))
afterEach(() => vi.unstubAllGlobals())
vi.mock('@/components/providers/language-provider', () => ({
  useLanguage: () => ({ language: getLocale(), setLanguage: vi.fn() }),
}))
vi.mock('@/hooks/use-window-maximized', () => ({
  default: () => ({ isMaximized: false, toggleMaximize: vi.fn() }),
}))

type Mode = 'ready' | 'failed' | 'stale' | 'main-failed'

async function open(
  mode: Mode,
  onTestFinished: (cleanup: () => Promise<void> | void) => void,
  width = 640,
  height = 620,
  locale: Locale = 'en',
) {
  const previousGetLocale = getLocale
  overwriteGetLocale(() => locale)
  let revision = 1
  let accepted = false
  const calls: { method: string; params: Record<string, unknown> }[] = []
  mockIPC(
    (command, args) => {
      expect(command).toBe('call_rpc')
      const call = args as (typeof calls)[number]
      calls.push(call)
      if (call.method === 'get_first_run_status') {
        return accepted
          ? {
              notice: {
                kind: 'accepted',
                revision,
                accepted_at: '2026-12-08T08:00:00Z',
              },
            }
          : { notice: { kind: 'required', revision, previous: null } }
      }
      if (call.method === 'accept_usage_notice') {
        if (mode === 'failed') {
          const failure = {
            kind: 'application_error',
            message: 'disk unavailable',
          }
          return Promise.reject(failure)
        }
        if (mode === 'stale' && revision === 1) {
          revision = 2
          const failure = {
            kind: 'application_error',
            message: 'changed',
            domain_error: {
              kind: {
                domain: 'first_run',
                error: { kind: 'stale_revision', shown: 1, current: 2 },
              },
              message: 'changed',
            },
          }
          return Promise.reject(failure)
        }
        accepted = true
        return {
          status: 'committed',
          value: null,
          commits: [],
          notifications_pending: false,
        }
      }
      if (call.method === 'create_main_window') {
        expect(accepted).toBe(true)
        if (
          mode === 'main-failed' &&
          calls.filter((item) => item.method === 'create_main_window')
            .length === 1
        ) {
          const failure = {
            kind: 'application_error',
            message: 'main unavailable',
          }
          return Promise.reject(failure)
        }
        return null
      }
      if (call.method === 'quit_application') return null
      throw new Error(`Unexpected RPC ${call.method}`)
    },
    { shouldMockEvents: true },
  )
  await page.viewport(width, height)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const root = createRootRoute({
    component: () => (
      <PlatformProvider
        platform={{ surface: 'desktop', clientOs: 'windows' }}
        bridge="tauri"
      >
        <TestQueryProvider client={client}>
          <Outlet />
        </TestQueryProvider>
      </PlatformProvider>
    ),
  })
  const layout = WindowLayout.update({
    id: '/first-run',
    path: '/first-run',
    getParentRoute: () => root,
  } as never)
  const index = WindowPage.update({
    id: '/',
    path: '/',
    getParentRoute: () => layout,
  } as never)
  const router = createRouter({
    routeTree: root.addChildren([layout.addChildren([index])]),
    history: createMemoryHistory({ initialEntries: ['/first-run'] }),
  })
  const view = await render(<RouterProvider router={router as never} />)
  onTestFinished(async () => {
    await view.unmount()
    client.clear()
    clearMocks()
    overwriteGetLocale(previousGetLocale)
    await page.viewport(1280, 800)
  })
  const checkbox = page.getByRole('checkbox', {
    name: m.first_run_notice_agree(),
  })
  const agree = page.getByRole('button', { name: m.first_run_notice_accept() })
  await expect.element(checkbox).toBeEnabled()
  return { calls, checkbox, agree }
}

test('the current notice requires a checked consent before accepting exactly once', async ({
  onTestFinished,
}) => {
  const ui = await open('ready', onTestFinished)
  await expect.element(ui.agree).toBeDisabled()
  await ui.checkbox.click()
  await expect.element(ui.agree).toBeEnabled()
  await ui.agree.click()
  await expect
    .poll(() =>
      ui.calls.filter((call) => call.method === 'accept_usage_notice'),
    )
    .toEqual([
      {
        method: 'accept_usage_notice',
        params: { revision: 1, language: 'en' },
      },
    ])
  await expect
    .poll(() =>
      ui.calls
        .filter(
          (call) =>
            call.method === 'accept_usage_notice' ||
            call.method === 'create_main_window',
        )
        .map((call) => call.method),
    )
    .toEqual(['accept_usage_notice', 'create_main_window'])
})

test('a failed save displays the error and allows another try', async ({
  onTestFinished,
}) => {
  const ui = await open('failed', onTestFinished)
  await ui.checkbox.click()
  await ui.agree.click()
  await expect
    .element(page.getByRole('alert'))
    .toHaveTextContent(m.first_run_notice_accept_failed())
  expect(page.getByRole('alert').element().textContent).not.toContain(
    'disk unavailable',
  )
  await expect.element(ui.agree).toBeEnabled()
  expect(
    page.getByRole('alert').element().getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(620)
  expect(ui.calls.some((call) => call.method === 'create_main_window')).toBe(
    false,
  )
})

test('stale revision refreshes the notice and requires new consent', async ({
  onTestFinished,
}) => {
  const ui = await open('stale', onTestFinished)
  await ui.checkbox.click()
  await ui.agree.click()
  await expect.element(ui.checkbox).not.toBeChecked()
  await expect.element(ui.agree).toBeDisabled()
  await expect
    .element(page.getByRole('alert'))
    .toHaveTextContent(m.error_first_run_stale_revision())
  await expect
    .poll(
      () =>
        ui.calls.filter((call) => call.method === 'get_first_run_status')
          .length,
    )
    .toBeGreaterThan(1)
  await ui.checkbox.click()
  await ui.agree.click()
  await expect
    .poll(
      () =>
        ui.calls.filter((call) => call.method === 'accept_usage_notice').at(-1)
          ?.params.revision,
    )
    .toBe(2)
})

test('declining only asks the shell to quit', async ({ onTestFinished }) => {
  const ui = await open('ready', onTestFinished)
  await page.getByRole('button', { name: m.first_run_notice_decline() }).click()
  await expect
    .poll(
      () =>
        ui.calls.filter((call) => call.method === 'quit_application').length,
    )
    .toBe(1)
  expect(ui.calls.some((call) => call.method === 'accept_usage_notice')).toBe(
    false,
  )
})

test('a committed acceptance with a failed main open offers a retry, not another acceptance', async ({
  onTestFinished,
}) => {
  const ui = await open('main-failed', onTestFinished)
  await ui.checkbox.click()
  await ui.agree.click()
  await expect
    .element(page.getByText(m.first_run_notice_open_failed()))
    .toBeVisible()
  await expect
    .element(page.getByText(m.first_run_notice_close_accepted_hint()))
    .toBeVisible()
  await page
    .getByRole('button', { name: m.first_run_notice_continue() })
    .click()
  await expect
    .poll(
      () =>
        ui.calls.filter((call) => call.method === 'create_main_window').length,
    )
    .toBe(2)
  expect(
    ui.calls.filter((call) => call.method === 'accept_usage_notice'),
  ).toHaveLength(1)
})

test.for(locales)(
  'the setup remains usable at 400 px in %s',
  async (locale, { onTestFinished }) => {
    const ui = await open('ready', onTestFinished, 400, 560, locale)
    await expect.element(ui.agree).toBeVisible()
    const consent = ui.checkbox.element().getBoundingClientRect()
    expect(consent.top).toBeGreaterThanOrEqual(0)
    expect(consent.bottom).toBeLessThanOrEqual(560)
    await expect
      .element(page.getByRole('button', { name: m.first_run_notice_decline() }))
      .toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(400)
    const rect = ui.agree.element().getBoundingClientRect()
    expect(rect.left).toBeGreaterThanOrEqual(0)
    expect(rect.right).toBeLessThanOrEqual(400)
    expect(rect.bottom).toBeLessThanOrEqual(560)
  },
)
