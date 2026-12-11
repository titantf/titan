import { describe, expect, test } from "bun:test";

import {
	CLIENT_ERRORS_PATH,
	clientErrorReport,
	MAX_CLIENT_ERROR_REPORTS,
	reportClientError,
} from "./client-errors";

describe("client error reports", () => {
	test("the report keeps the digest, request id and path only", () => {
		const error = Object.assign(new Error("boom"), {
			digest: "123abc",
			requestId: "req-12345678",
		});
		expect(clientErrorReport(error, "/market?page=2")).toMatchObject({
			app: "web",
			digest: "123abc",
			message: "boom",
			requestId: "req-12345678",
			route: "/market",
		});
	});

	test("each error is sent once, and at most a few per page load", () => {
		const calls: { body: string; url: string }[] = [];
		const fakeFetch = ((url: string, init: RequestInit) => {
			calls.push({ body: String(init.body), url });
			return Promise.resolve(new Response(null, { status: 204 }));
		}) as unknown as typeof fetch;
		const first = new Error("first");
		expect(reportClientError(first, "/a", fakeFetch)).toBe(true);
		expect(reportClientError(first, "/a", fakeFetch)).toBe(false);
		for (let i = 0; i < MAX_CLIENT_ERROR_REPORTS + 3; i += 1) {
			reportClientError(new Error(`e${i}`), "/b", fakeFetch);
		}
		expect(calls).toHaveLength(MAX_CLIENT_ERROR_REPORTS);
		expect(calls[0]?.url).toBe(CLIENT_ERRORS_PATH);
		expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({
			message: "first",
			route: "/a",
		});
	});
});
