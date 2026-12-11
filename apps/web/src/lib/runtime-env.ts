/**
 * Environment variables as the process was STARTED with, read at call time.
 *
 * In the standalone image there is no varlock binary, so varlock loads the
 * init bundle `next build` captured and overwrites `process.env.<KEY>` (and
 * `ENV.<KEY>`) with the BUILD-time values at boot; it keeps the original in
 * `__varlockEnvState.originalProcessEnv` (varlock's
 * `getPreInjectionProcessEnv()`). Switches that operators flip on a running
 * container (maintenance, the log drain endpoint) must be read through here.
 * Pinned by scripts/ops/web-maintenance-smoke.ts on a standalone build.
 */
export type RuntimeEnv = Record<string, string | undefined>;

export function containerEnv(): RuntimeEnv | undefined {
	return (
		globalThis as {
			__varlockEnvState?: { originalProcessEnv?: RuntimeEnv };
		}
	).__varlockEnvState?.originalProcessEnv;
}

/**
 * A key the process was started with wins; otherwise `env` (development:
 * varlock loads apps/web/.env into process.env).
 */
export function readRuntimeEnv(
	key: string,
	env: RuntimeEnv = process.env,
	original: RuntimeEnv | undefined = env === process.env
		? containerEnv()
		: undefined
): string {
	return (original && key in original ? original[key] : env[key])?.trim() ?? "";
}
