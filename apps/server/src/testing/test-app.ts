// The app under test for the suites that drive it over HTTP. The server env
// is read once, when `../env.server` is first imported, so `loadTestApp`
// copies the test environment (plus the suite's own variables) into
// `process.env` first and imports the app only then.

import { SERVER_TEST_DB_URL } from "./db";
import type { TestAuthEnv } from "./session-users";

/** Environment every app suite runs with: the shared test database, no jobs. */
export const APP_TEST_ENV = {
	DATABASE_URL: SERVER_TEST_DB_URL,
	JOBS_ENABLED: "false",
} as const;

/**
 * Sets `APP_TEST_ENV` and `env` (e.g. webhook URLs), then imports and builds
 * the app. Returns the app, what signing users in needs and the server env.
 */
export async function loadTestApp(env: Record<string, string> = {}) {
	Object.assign(process.env, APP_TEST_ENV, env);
	const { createApp } = await import("../app");
	const { auth } = await import("../services");
	const { ENV } = await import("../env.server");
	const app = createApp();
	const authEnv: TestAuthEnv = {
		auth,
		origin: new URL(ENV.BETTER_AUTH_URL).origin,
		secret: ENV.BETTER_AUTH_SECRET,
	};
	return { app, authEnv, ENV };
}
