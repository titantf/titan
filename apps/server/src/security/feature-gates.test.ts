// Restored features that wait on a security fix stay off by default
// (lib/feature-gate.ts, apps/server/.env.schema): with their flags unset,
// every route under a gated mount answers 404 FEATURE_OFF, signed in or not,
// before any other middleware, except the few paths listed open under their
// mount (OPEN_UNDER_GATE: the drops feed), which answer with the flag off.
// The gates under them are tested with the flag on by each feature's own
// suites (e.g. routes/guilds-test-kit.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
for (const flag of [
	"FACTIONS_API_ENABLED",
	"GUILDS_API_ENABLED",
	"ITEMS_HISTORY_ENABLED",
	"PLAYER_JOBS_COMMUNITY_ENABLED",
]) {
	delete process.env[flag];
}

const { mongoose } = await import("@hype/db");
const { createApp } = await import("../app");
const { featureOn, GATED_MOUNTS, heldOffBy, OPEN_UNDER_GATE } = await import(
	"../lib/feature-gate"
);

const { ENV } = await import("../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const OBJECT_ID = "0123456789abcdef01234567";
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("feature flags held off by default", () => {
	test("every flag is off when unset", () => {
		expect(featureOn("FACTIONS_API_ENABLED")).toBe(false);
		expect(featureOn("GUILDS_API_ENABLED")).toBe(false);
		expect(featureOn("ITEMS_HISTORY_ENABLED")).toBe(false);
		expect(featureOn("PLAYER_JOBS_COMMUNITY_ENABLED")).toBe(false);
	});

	for (const [mount, flag] of Object.entries(GATED_MOUNTS)) {
		test(`every ${mount} route answers 404 FEATURE_OFF (${flag})`, async () => {
			const routes = app.routes.filter(
				(r) =>
					METHODS.has(r.method) &&
					!r.path.includes("*") &&
					r.path.startsWith(`${mount}/`) &&
					!OPEN_UNDER_GATE.has(r.path)
			);
			expect(routes.length).toBeGreaterThan(0);
			const open: string[] = [];
			for (const { method, path } of routes) {
				const url = path.replace(
					/:\w+(?<constraint>\{[^}]*\})?\??/gu,
					OBJECT_ID
				);
				expect(heldOffBy(url)).toBe(flag);
				// biome-ignore lint/performance/noAwaitInLoops: one route at a time
				const res = await app.request(url, {
					body: method === "GET" ? undefined : "{}",
					headers: { "content-type": "application/json", origin: ORIGIN },
					method,
				});
				const code = res.status === 404 ? await res.json() : null;
				if (
					(code as { error?: { code?: string } } | null)?.error?.code !==
					"FEATURE_OFF"
				) {
					open.push(`${method} ${path}: ${res.status}`);
				}
			}
			expect(open).toEqual([]);
		});
	}
});

describe("paths open under a gated mount", () => {
	test("the drops feed and its summary answer with item history off", async () => {
		expect([...OPEN_UNDER_GATE].sort()).toEqual([
			"/api/items/drops",
			"/api/items/drops/summary",
		]);
		for (const path of OPEN_UNDER_GATE) {
			expect(heldOffBy(path)).toBeUndefined();
			// biome-ignore lint/performance/noAwaitInLoops: one route at a time
			const res = await app.request(path, { headers: { origin: ORIGIN } });
			expect(res.status).toBe(200);
		}
		// Only those exact paths: the rest of /api/items stays off.
		expect(heldOffBy("/api/items/drops/x")).toBe("ITEMS_HISTORY_ENABLED");
		expect(heldOffBy("/api/items/history/1")).toBe("ITEMS_HISTORY_ENABLED");
	});
});
