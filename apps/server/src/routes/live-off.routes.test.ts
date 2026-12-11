// The switch of the live stream: with LIVE_STREAM=false the route answers
// 404, which every client reads as "this server has no stream" and polls.
// Nothing else is answered first, so the answer is the same for every request.
import { afterAll, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.LIVE_STREAM = "false";

const { mongoose } = await import("@hype/db");
const { createApp } = await import("../app");
const { liveStreamCount } = await import("../services/live/streams");
const { LIVE_CONNECTS_PER_MINUTE, LIVE_CURSOR_QUERY_MAX } = await import(
	"./live"
);

const app = createApp();

afterAll(async () => {
	await mongoose.disconnect();
});

describe("GET /api/live with LIVE_STREAM=false", () => {
	test("answers 404 FEATURE_OFF and opens nothing", async () => {
		const res = await app.request("/api/live", {
			headers: { accept: "text/event-stream" },
		});
		expect(res.status).toBe(404);
		expect(res.headers.get("content-type")).toContain("application/json");
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"FEATURE_OFF"
		);
		expect(liveStreamCount()).toBe(0);
	});

	test("404 comes before every other answer: a bad query, HEAD and the connect limit", async () => {
		const answers = new Set<number>();
		// More connects than a minute allows, with a query that is not valid.
		for (let i = 0; i < LIVE_CONNECTS_PER_MINUTE + 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			const res = await app.request(
				`/api/live?presence=nope&live=${"a".repeat(LIVE_CURSOR_QUERY_MAX + 1)}`,
				{ method: i % 2 === 0 ? "GET" : "HEAD" }
			);
			answers.add(res.status);
		}
		expect([...answers]).toEqual([404]);
		expect(liveStreamCount()).toBe(0);
	});
});
