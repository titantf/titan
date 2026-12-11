/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { memoizeFor, onceReporter } from "./once";

describe("onceReporter", () => {
	test("reports the first item of each kind only", () => {
		const seen: string[] = [];
		const report = onceReporter<{ kind: string; n: number }>(
			({ kind }) => kind,
			({ kind, n }) => seen.push(`${kind} ${n}`)
		);
		report({ kind: "feed.missing", n: 1 });
		report({ kind: "feed.missing", n: 2 });
		report({ kind: "sidecar.missing", n: 3 });
		report({ kind: "sidecar.http", n: 4 });
		report({ kind: "sidecar.missing", n: 5 });
		expect(seen).toEqual([
			"feed.missing 1",
			"sidecar.missing 3",
			"sidecar.http 4",
		]);
	});
});

describe("memoizeFor", () => {
	test("one load per window, failures included; a new load after it", async () => {
		let clock = 0;
		let loads = 0;
		const load = memoizeFor(
			() => {
				loads += 1;
				return Promise.resolve(loads);
			},
			300_000,
			() => clock
		);
		expect(await Promise.all([load(), load()])).toEqual([1, 1]);
		clock = 299_999;
		expect(await load()).toBe(1);
		clock = 300_000;
		expect(await load()).toBe(2);
		expect(loads).toBe(2);
	});
});
