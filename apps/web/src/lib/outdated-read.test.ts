import { describe, expect, test } from "bun:test";

import { freshInstead, isOutdated } from "./outdated-read";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const URL = "http://api/bundles/starter";

const sentAgo = (seconds: number) =>
	new Response("old", {
		headers: { date: new Date(NOW - seconds * 1000).toUTCString() },
	});

const textOf = async (age: number, answer: () => Promise<Response>) => {
	let asked = 0;
	const ask = () => {
		asked += 1;
		return answer();
	};
	const res = await freshInstead(sentAgo(age), URL, 30, ask, NOW);
	return { asked, status: res.status, text: await res.text() };
};

const answers = (status: number) => () =>
	Promise.resolve(new Response("new", { status }));

describe("isOutdated", () => {
	test("only past its time and the grace", () => {
		expect(isOutdated(sentAgo(5), 30, NOW)).toBe(false);
		expect(isOutdated(sentAgo(80), 30, NOW)).toBe(false);
		expect(isOutdated(sentAgo(100), 30, NOW)).toBe(true);
	});

	test("never without a date", () => {
		expect(isOutdated(new Response("x"), 30, NOW)).toBe(false);
	});
});

describe("freshInstead", () => {
	test("a recent copy is shown without asking", async () => {
		const got = await textOf(40, answers(404));
		expect(got).toEqual({ asked: 0, status: 200, text: "old" });
	});

	test("something removed is gone, not its old copy (#314)", async () => {
		const got = await textOf(600, answers(404));
		expect(got).toEqual({ asked: 1, status: 404, text: "new" });
	});

	test("something made private is not shown from its old copy (#4987)", async () => {
		const got = await textOf(600, answers(403));
		expect(got).toEqual({ asked: 1, status: 403, text: "new" });
	});

	test("an outdated copy makes way for the new answer", async () => {
		expect((await textOf(600, answers(200))).text).toBe("new");
	});

	test("while the API is down the old copy stays", async () => {
		expect((await textOf(600, answers(503))).text).toBe("old");
		const down = () => Promise.reject(new TypeError("fetch failed"));
		expect((await textOf(600, down)).text).toBe("old");
	});
});
