import { describe, expect, test } from "bun:test";

import { BODY_HEAD_CHARS, evidenceOf, linksOf } from "../src/evidence";
import type { Timed } from "../src/http";
import { page } from "./fixtures";

describe("evidence", () => {
	const answer = (
		status: number,
		body: string,
		extra: Partial<Timed> = {}
	): Timed => ({
		body,
		contentType: "application/json",
		status,
		totalMs: 1,
		ttfbMs: 1,
		...extra,
	});

	test("a healthy answer has none; a failing one keeps id, code and head", () => {
		expect(evidenceOf(answer(200, "{}"), [])).toBeUndefined();
		const body = JSON.stringify({
			error: { code: "INTERNAL", message: "x".repeat(400) },
		});
		const evidence = evidenceOf(answer(500, body, { requestId: "req-1" }), [
			"5xx",
		]);
		expect(evidence).toMatchObject({
			errorCode: "INTERNAL",
			requestId: "req-1",
		});
		expect(evidence?.bodyHead).toHaveLength(BODY_HEAD_CHARS);
		const html = evidenceOf(
			answer(200, page("Something went wrong on our side."), {
				contentType: "text/html; charset=utf-8",
			}),
			["error-boundary"]
		);
		expect(html?.bodyHead).toBe("Something went wrong on our side.");
		expect(
			evidenceOf(answer(0, "", { error: "TimeoutError" }), ["network"])
		).toEqual({ bodyHead: "(TimeoutError) " });
	});

	test("links of a page and of a sitemap", () => {
		expect(
			linksOf(
				'<a href="/factions?x=1">F</a><a href="https://other.test/">O</a><a href="/guilds/">G</a><a href="//cdn/x">C</a>'
			)
		).toEqual(["/factions", "/guilds"]);
		expect(
			linksOf(
				"<url><loc>https://x.test/drops</loc></url><url><loc>https://x.test</loc></url>",
				"https://x.test"
			)
		).toEqual(["/drops", "/"]);
	});
});
