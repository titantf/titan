/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { isStale, StaleNote } from "./stale-note";

const at = Date.UTC(2026, 11, 27, 12);
const query = {
	dataUpdatedAt: at,
	errorUpdatedAt: at + 60_000,
	isFetching: false,
	isRefetchError: true,
	refetch: () => undefined,
};

describe("data that could not be refreshed", () => {
	test("says so, with a way to try again", () => {
		const html = renderToStaticMarkup(
			<StaleNote query={query} what="Your progress" />
		);
		expect(html).toContain("Your progress could not be refreshed.");
		expect(html).toContain("Try again");
	});

	test("nothing while it is fresh, or after one missed refresh", () => {
		expect(isStale({ ...query, isRefetchError: false })).toBe(false);
		expect(isStale({ ...query, errorUpdatedAt: at + 10_000 })).toBe(false);
		expect(isStale(query)).toBe(true);
	});
});
