/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ASK_AGAIN_MS, asksForNewDay, dayEndsAt } from "./new-day";

const MINUTE = 60_000;
/** A Sunday, ten minutes before the new day and the new week. */
const NOW = "2026-12-27T23:50:00.000Z";
const SERVER = Date.parse(NOW);
const HOOKS = ["fishing/use-fishing.ts", "mine/use-mine.ts"];

describe("a page that stays open past 00:00 UTC (#4609)", () => {
	test("asks again when the day of its answer is over", () => {
		const endsAt = dayEndsAt(NOW, SERVER);
		expect(new Date(endsAt).toISOString()).toBe("2026-12-28T00:00:00.000Z");
		expect(asksForNewDay(endsAt - 1, endsAt, null)).toBe(false);
		expect(asksForNewDay(endsAt, endsAt, null)).toBe(true);
	});

	test("goes by the server's clock, not the device's", () => {
		const wrong = SERVER + 3 * 60 * MINUTE;
		expect(dayEndsAt(NOW, wrong)).toBe(wrong + 10 * MINUTE);
	});

	test("asks at once when the PC slept through it", () => {
		const endsAt = dayEndsAt(NOW, SERVER);
		expect(asksForNewDay(endsAt + 500 * MINUTE, endsAt, null)).toBe(true);
	});

	test("an answer of the new day waits for the next one", () => {
		const midnight = Date.parse("2026-12-28T00:00:00.000Z");
		expect(dayEndsAt("2026-12-28T00:00:00.000Z", midnight)).toBe(
			midnight + 24 * 60 * MINUTE
		);
	});

	test("waits before it asks again after a failure", () => {
		const endsAt = dayEndsAt(NOW, SERVER);
		const again = endsAt + ASK_AGAIN_MS;
		expect(asksForNewDay(again - 1, endsAt, endsAt)).toBe(false);
		expect(asksForNewDay(again, endsAt, endsAt)).toBe(true);
	});

	test.each(HOOKS)("%s does it", (file) => {
		const source = readFileSync(join(import.meta.dir, file), "utf8");
		expect(source).toContain(
			"useNewDay(query.data.now, query.dataUpdatedAt, refresh);"
		);
	});
});
