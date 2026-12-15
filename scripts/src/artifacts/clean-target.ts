import { join } from 'node:path'
import { runCommand } from '../shared/command.ts'
import { WORKSPACE_ROOT } from '../shared/repo-paths.ts'

const DEFAULT_DAYS = '14'

/** Remove stale Cargo build artifacts from backend/target using cargo-sweep. */
export async function main(args: string[]): Promise<void> {
  const days = args[0] ?? DEFAULT_DAYS
  if (!/^\d+$/.test(days) || args.length > 1) {
    throw new Error('Usage: pnpm run clean:target-stale [days]')
  }

  const probe = await runCommand('cargo', {
    cwd: WORKSPACE_ROOT,
    args: ['sweep', '--version'],
  })
  if (!probe.success) {
    throw new Error(
      'cargo-sweep is not installed. Install it with `cargo binstall cargo-sweep` or `cargo install cargo-sweep`.',
    )
  }

  const backendDir = join(WORKSPACE_ROOT, 'backend')
  for (const sweepArgs of [
    ['sweep', '--installed'],
    ['sweep', '--time', days],
  ]) {
    const result = await runCommand('cargo', {
      cwd: backendDir,
      args: sweepArgs,
      stdout: 'inherit',
      stderr: 'inherit',
    })
    if (!result.success) {
      throw new Error(`cargo ${sweepArgs.join(' ')} failed (${result.code})`)
    }
  }
}

if (import.meta.main) {
  await main(process.argv.slice(2))
}
