import { describe, expect, test } from "bun:test";

import { assetChecks, checkFiles, passes, rateLimited } from "./asset-check";

const answer = (status: number, type: string) =>
	new Response(null, { headers: { "content-type": type }, status });

describe("asset check", () => {
	test("a file passes only with 200 and its extension's type", () => {
		expect(
			passes({ path: "/a.glb", status: 200, type: "model/gltf-binary" })
		).toBe(true);
		expect(passes({ path: "/a.glb", status: 200, type: "text/plain" })).toBe(
			false
		);
		expect(
			passes({ path: "/a.glb", status: 404, type: "model/gltf-binary" })
		).toBe(false);
		expect(passes({ path: "/a.txt", status: 200, type: "text/plain" })).toBe(
			false
		);
	});

	test("HEAD each path, fall back to GET on 405, retry 429, keep the order", async () => {
		const calls: string[] = [];
		let limited = false;
		const typeOf = (url: string) => {
			if (url.endsWith(".json")) {
				return "application/json; charset=utf-8";
			}
			return url.endsWith(".webp") ? "image/webp" : "model/gltf-binary";
		};
		const fake = ((url: string, init?: RequestInit) => {
			const method = init?.method ?? "GET";
			calls.push(`${method} ${url}`);
			if (url.endsWith("/head-refused.json") && method === "HEAD") {
				return Promise.resolve(answer(405, "text/plain"));
			}
			if (url.endsWith("/busy.webp") && !limited) {
				limited = true;
				return Promise.resolve(answer(429, "text/plain"));
			}
			if (url.endsWith("/missing.glb")) {
				return Promise.resolve(answer(404, "text/plain; charset=utf-8"));
			}
			return Promise.resolve(answer(200, typeOf(url)));
		}) as unknown as typeof fetch;
		const results = await checkFiles(
			"https://x",
			["/ok.glb", "/head-refused.json", "/missing.glb", "/busy.webp"],
			2,
			fake
		);
		expect(results.map((r) => [r.path, r.status, r.type])).toEqual([
			["/ok.glb", 200, "model/gltf-binary"],
			["/head-refused.json", 200, "application/json"],
			["/missing.glb", 404, "text/plain"],
			["/busy.webp", 200, "image/webp"],
		]);
		expect(calls).toContain("GET https://x/head-refused.json");
		const summary = assetChecks(results);
		expect(summary.ok).toBe(3);
		expect(summary.failures.map((f) => f.path)).toEqual(["/missing.glb"]);
		expect(summary.byKind.glb).toEqual({ failed: 1, ok: 1 });
	});

	test("a rate limit starts call n no earlier than n gaps after the first, even when they are made at once", async () => {
		const starts: number[] = [];
		const fake = (() => {
			starts.push(Date.now());
			return Promise.resolve(answer(200, "model/gltf-binary"));
		}) as unknown as typeof fetch;
		const limited = rateLimited(fake, 50);
		await Promise.all(Array.from({ length: 5 }, () => limited("https://x/a")));
		expect(starts).toHaveLength(5);
		// 50 a second: call n has its own slot n * 20 ms after the first, and no
		// call starts before its slot (a timer may fire a millisecond early). So
		// by time t after the first call at most t / 20 + 1 calls have started.
		// Two neighbours may still sit closer when a busy timer fires one of them
		// late, or start together after a stall of the event loop.
		const first = starts[0] ?? 0;
		for (let i = 1; i < starts.length; i += 1) {
			expect((starts[i] ?? 0) - first).toBeGreaterThanOrEqual(i * 20 - 1);
		}
	});
});
