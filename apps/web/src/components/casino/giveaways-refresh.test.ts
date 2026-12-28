/// <reference types="bun" />
// A giveaway that was drawn left the active list and came up nowhere until
// the page was loaded again (#4522).
import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

import { GIVEAWAYS_ACTIVE_KEY } from "@/lib/live/query-keys";
import {
	GIVEAWAYS_ENDED_KEY,
	refreshEndedGiveaways,
} from "./giveaways-refresh";

const A = { id: "a" };
const B = { id: "b" };

/** Which lists are read again after the active list went from `before` to `now`. */
function readAgain(before: { id: string }[] | undefined, now: typeof before) {
	const client = new QueryClient();
	client.setQueryData(GIVEAWAYS_ACTIVE_KEY, "shown");
	client.setQueryData(GIVEAWAYS_ENDED_KEY, "shown");
	refreshEndedGiveaways(client, before, now);
	const again = {
		active: client.getQueryState(GIVEAWAYS_ACTIVE_KEY)?.isInvalidated,
		ended: client.getQueryState(GIVEAWAYS_ENDED_KEY)?.isInvalidated,
	};
	client.clear();
	return again;
}

describe("the ended giveaways while the page is open", () => {
	test("one that left the active list: only the ended list is read again", () => {
		expect(readAgain([A, B], [B])).toEqual({ active: false, ended: true });
		expect(readAgain([A], [])).toEqual({ active: false, ended: true });
	});

	test("one ends and another starts in the same read", () => {
		expect(readAgain([A], [B]).ended).toBe(true);
	});

	test("the same ones, another order or a new one: nothing is read again", () => {
		expect(readAgain([A, B], [B, A]).ended).toBe(false);
		expect(readAgain([A], [A, B]).ended).toBe(false);
		expect(readAgain([], [A]).ended).toBe(false);
	});

	test("before the first answer nothing is known to have ended", () => {
		expect(readAgain(undefined, [A]).ended).toBe(false);
		expect(readAgain(undefined, undefined).ended).toBe(false);
	});
});
