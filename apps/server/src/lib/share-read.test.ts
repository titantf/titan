// Run: cd apps/server && bun test src/lib/share-read.test.ts
import { describe, expect, test } from "bun:test";

import { SHARE_MS, shareRead } from "./share-read";

/** Reads that end when the test says so, and a clock it moves. */
function setup() {
	const reads: {
		fail: (error: Error) => void;
		finish: (rows: string) => void;
		question: string;
	}[] = [];
	const time = { now: 1000 };
	const ask = shareRead<string, string>(
		(question) =>
			new Promise((finish, fail) => {
				reads.push({ fail, finish, question });
			}),
		(a, b) => a === b,
		() => time.now
	);
	return { ask, reads, time };
}

describe("shareRead", () => {
	test("requests of the same moment share one read", async () => {
		const { ask, reads, time } = setup();
		const first = ask("packs");
		time.now += SHARE_MS;
		const second = ask("packs");
		expect(reads).toHaveLength(1);
		reads[0]?.finish("rows");
		expect(await Promise.all([first, second])).toEqual(["rows", "rows"]);
	});

	test("a later request reads again, also while a slow read still runs", async () => {
		const { ask, reads, time } = setup();
		const slow = ask("packs");
		time.now += SHARE_MS + 1;
		const later = ask("packs");
		expect(reads).toHaveLength(2);
		reads[0]?.finish("old");
		expect(await slow).toBe("old");
		// The end of the slow read does not end the sharing of the newer one.
		const third = ask("packs");
		expect(reads).toHaveLength(2);
		reads[1]?.finish("new");
		expect(await Promise.all([later, third])).toEqual(["new", "new"]);
	});

	test("nothing is kept once the read is done", async () => {
		const { ask, reads } = setup();
		const first = ask("packs");
		reads[0]?.finish("old");
		await first;
		const next = ask("packs");
		reads[1]?.finish("new");
		expect(await next).toBe("new");
	});

	test("another question gets its own read", () => {
		const { ask, reads } = setup();
		ask("packs");
		ask("steps");
		expect(reads.map((read) => read.question)).toEqual(["packs", "steps"]);
	});

	test("a failed read fails who shared it, not the next request", async () => {
		const { ask, reads } = setup();
		const both = Promise.allSettled([ask("packs"), ask("packs")]);
		reads[0]?.fail(new Error("down"));
		expect((await both).map((end) => end.status)).toEqual([
			"rejected",
			"rejected",
		]);
		const next = ask("packs");
		reads[1]?.finish("rows");
		expect(await next).toBe("rows");
	});
});
