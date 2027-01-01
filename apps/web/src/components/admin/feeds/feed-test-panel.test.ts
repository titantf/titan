/// <reference types="bun" />
// "Test this feed" from the list: the window shows the answer of its own feed.
import { describe, expect, test } from "bun:test";

import { answered, type TestState } from "./feed-test-panel";

const A = "https://a.example/rss";
const B = "https://b.example/rss";
const failed: TestState = { message: "No answer.", status: "error" };

describe("answered", () => {
	test("the answer of the feed under test is shown", () => {
		expect(answered({ status: "pending", url: A }, A, failed)).toBe(failed);
	});

	test("the late answer of an earlier feed is not", () => {
		const waiting: TestState = { status: "pending", url: B };
		expect(answered(waiting, A, failed)).toBe(waiting);
		const done: TestState = {
			result: { code: "TIMEOUT", message: "Too slow.", ok: false },
			status: "done",
			url: B,
		};
		expect(answered(done, A, failed)).toBe(done);
	});
});
