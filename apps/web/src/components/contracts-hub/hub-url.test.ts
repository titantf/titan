import { describe, expect, test } from "bun:test";

import { DEFAULT_FILTER, filterFromParams, filterHref } from "./hub-url";

describe("hub filter in the URL", () => {
	test("reads known values and falls back on the rest", () => {
		expect(filterFromParams({ kind: "side", show: "ready" })).toEqual({
			kind: "side",
			show: "ready",
		});
		expect(filterFromParams({ kind: "boss", show: ["done", "open"] })).toEqual({
			kind: "all",
			show: "done",
		});
		expect(filterFromParams({})).toEqual(DEFAULT_FILTER);
	});

	test("writes only what differs from the default", () => {
		expect(filterHref(DEFAULT_FILTER)).toBe("/contracts");
		expect(filterHref({ kind: "quest", show: "open" })).toBe(
			"/contracts?kind=quest"
		);
		expect(filterHref({ kind: "all", show: "done" })).toBe(
			"/contracts?show=done"
		);
	});
});
