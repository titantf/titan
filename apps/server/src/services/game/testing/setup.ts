// Shared bootstrap of the game test suites: points the app at the test
// database BEFORE importing it (the app connects at import time), resets it
// (documents deleted, every index ensured and awaited) and keeps the
// connection for every game test file of the run. The database is this
// process's shared `hype_test_server_p<pid>` (src/testing/db.ts): concurrent
// runs and `--parallel` workers never drop each other's data.
import { mongoose } from "@hype/db";

import type { App } from "../../../app";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

let ready: Promise<App> | null = null;

/** Required server env for an in-process app (CI has no .env file). Never secrets of a real deployment. */
const TEST_ENV_DEFAULTS: Record<string, string> = {
	BETTER_AUTH_SECRET: "test-only-secret-for-game-api-suites-0123456789",
	BETTER_AUTH_URL: "http://localhost:3001",
	CORS_ORIGIN: "http://localhost:3001",
	POLAR_SUCCESS_URL: "http://localhost:3001/success",
};

async function init(): Promise<App> {
	for (const [k, v] of Object.entries(TEST_ENV_DEFAULTS)) {
		process.env[k] ??= v;
	}
	process.env.DATABASE_URL = TEST_DB_URL;
	process.env.NODE_ENV = "test";
	process.env.JOBS_ENABLED = "false";
	process.env.GAME_REV_WATCHER = "false";
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(TEST_DB_URL, { autoIndex: false });
	}
	const { db } = mongoose.connection;
	if (!db?.databaseName.includes("test")) {
		throw new Error(`Refusing to run game tests against ${db?.databaseName}`);
	}
	await resetTestDatabase();
	const { createApp } = await import("../../../app");
	return createApp();
}

/**
 * The app bound to the (freshly reset) test database. Idempotent per module
 * registry (once per file under --isolate).
 * Domain suites pass the model names whose indexes they need (`extraModels`).
 *
 * Every domain is registered in the one test process, so economy's XP boost
 * providers (wall clock: twilight, Friday, low player count...) and level-up
 * rewards (RNG credits + chest) would change the exact balances and XP other
 * suites assert. They are suspended unless a suite opts in with
 * `{ rewardPlugins: true }` (economy, the end-to-end simulation).
 */
export async function setupGameTests(
	extraModels: readonly string[] = [],
	opts: { rewardPlugins?: boolean } = {}
): Promise<App> {
	ready ??= init();
	const app = await ready;
	const on = opts.rewardPlugins ?? false;
	// Imported after `init()`: the app's typed `ENV` must load once the test
	// env (NODE_ENV, DATABASE_URL, …) is set, not at this module's import.
	const { suspendRewardPluginsForTests } = await import("../core/rewards");
	suspendRewardPluginsForTests({ levelUp: !on, xpBoosts: !on });
	await Promise.all(
		extraModels.map((name) => mongoose.connection.models[name]?.syncIndexes())
	);
	return app;
}

/** Delete every document but keep collections and indexes. */
export async function clearGameDb(): Promise<void> {
	await clearTestDatabase();
}
