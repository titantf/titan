// GET /api/core/email/hat/<year>/<avatar>.png through the real app: the
// birthday email's one picture (hat on avatar), public and cacheable, and
// nothing for a year without a hat or a name that is not a picture hash.
import { describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { createApp } = await import("../../app");

const app = createApp();
const get = (path: string) => app.request(`/api/core/email/hat/${path}`);

describe("email hat picture route", () => {
	test("the default avatar with the year's hat is a cacheable PNG", async () => {
		const res = await get("2027/default.png");
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("image/png");
		expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("set-cookie")).toBeNull();
		// Mail apps and webmail embed it from their own origin.
		expect(res.headers.get("cross-origin-resource-policy")).toBe(
			"cross-origin"
		);
		const png = new Uint8Array(await res.arrayBuffer());
		expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
	});

	test("the rest of the API stays same-site", async () => {
		const res = await app.request("/api/core/email/hatx");
		expect(res.headers.get("cross-origin-resource-policy")).toBe("same-site");
	});

	test("a year without a hat is 404", async () => {
		expect((await get("2025/default.png")).status).toBe(404);
		expect((await get("2031/default.png")).status).toBe(404);
	});

	test("a name that is not a Steam hash or default is refused", async () => {
		for (const file of [
			"2027/default.jpg",
			"2027/abc.png",
			"2027/..%2F..%2Fsecret.png",
			`2027/${"g".repeat(40)}.png`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time keeps failures readable
			const res = await get(file);
			expect(res.status).toBeGreaterThanOrEqual(400);
			expect(res.status).toBeLessThan(500);
		}
	});
});
