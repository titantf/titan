// The one place where test harnesses outside *.test.ts files touch the
// process environment (scripts/hygiene/code-quality.test.ts allows this file
// next to the preload): they set the test variables before the app modules
// load and read the per-suite database overrides.

/** Sets test variables; call it before importing anything that reads ENV. */
export function setTestEnv(vars: Record<string, string>): void {
	Object.assign(process.env, vars);
}

/** A test-only override such as MARKET_TEST_DATABASE_URL, when it is set. */
export const testEnvOverride = (name: string): string | undefined =>
	process.env[name];
