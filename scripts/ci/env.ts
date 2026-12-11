// Environment of the check command: the non-secret test defaults of the old
// ci.yml, turbo's argv with an optional concurrency cap, and the Node heap cap.

export const SITE_URL = "https://titan.tf";

/** The non-secret values of the old ci.yml `env:` block. */
export function defaultEnv(
	env: Record<string, string | undefined>
): Record<string, string> {
	const testMongo =
		env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
	const database = new URL(testMongo);
	database.pathname = "/hype_ci";
	return {
		BETTER_AUTH_SECRET: "ci-only-secret-0123456789abcdef0123456789abcdef",
		BETTER_AUTH_URL: "http://localhost:3001",
		CORS_ORIGIN: "http://localhost:3001",
		DATABASE_URL: database.toString(),
		EXPO_PUBLIC_SERVER_URL: "http://localhost:3000",
		EXPO_PUBLIC_SITE_URL: "http://localhost:3001",
		JOBS_ENABLED: "false",
		NEXT_PUBLIC_APP_URL: "http://localhost:3001",
		NEXT_PUBLIC_DOCS_URL: "http://localhost:4000",
		NEXT_TELEMETRY_DISABLED: "1",
		NODE_ENV: "test",
		POLAR_SUCCESS_URL: "http://localhost:3001/success",
		SERVER_URL: "http://localhost:3000",
		TEST_MONGO_URL: testMongo,
		TURBO_TELEMETRY_DISABLED: "1",
		// A production extension build refuses a missing / non-https origin.
		WXT_PUBLIC_SITE_URL: SITE_URL,
	};
}

/** `env` plus every default that is missing (empty counts as missing). */
export function withDefaults(
	env: Record<string, string | undefined>
): Record<string, string | undefined> {
	const merged = { ...env };
	for (const [key, value] of Object.entries(defaultEnv(env))) {
		if (!merged[key]) {
			merged[key] = value;
		}
	}
	return merged;
}

export function turbo(
	args: string[],
	env: Record<string, string | undefined>
): string[] {
	const cap = env.CI_CONCURRENCY?.trim();
	// Plain logs: the interactive turbo UI would repaint over the summary.
	return [
		"bun",
		"x",
		"turbo",
		...args,
		"--ui=stream",
		...(cap ? [`--concurrency=${cap}`] : []),
	];
}

/**
 * NODE_OPTIONS for the type check and the builds: CI_NODE_HEAP_MB=<n> caps
 * the heap of every tsc, next typegen and next build (the server build sets
 * it; the builder has 1.6 GB). Other steps keep the caller's NODE_OPTIONS.
 */
export function heapEnv(
	env: Record<string, string | undefined>
): Record<string, string> | undefined {
	const heap = env.CI_NODE_HEAP_MB?.trim();
	if (!heap) {
		return;
	}
	const cap = `--max-old-space-size=${Number.parseInt(heap, 10)}`;
	return { NODE_OPTIONS: [env.NODE_OPTIONS, cap].filter(Boolean).join(" ") };
}
