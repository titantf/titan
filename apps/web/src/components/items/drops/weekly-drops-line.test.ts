/// <reference types="bun" />
// A page left open kept "7 of 7 weekly drops" after the week had ended (#5956).
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import type { WeeklyDrops } from "@hype/contracts/item-history";
import { utcWeek } from "@hype/contracts/utc-day";
import { QueryClient } from "@tanstack/react-query";

import { WEEKLY_DROPS_READ } from "./weekly-drops-line";

const SUNDAY_NIGHT = Date.parse("2027-01-03T23:59:30.000Z");
const LAST_WEEK = "2026-12-28";

const realFetch = globalThis.fetch;

beforeEach(() => {
	setSystemTime(SUNDAY_NIGHT);
	globalThis.fetch = (() =>
		Promise.resolve(
			Response.json({
				count: utcWeek(new Date()) === LAST_WEEK ? 7 : 0,
				goal: 7,
			})
		)) as unknown as typeof fetch;
});

afterEach(() => {
	setSystemTime();
	globalThis.fetch = realFetch;
});

test("an open page reads the new week's count after Monday 00:00 UTC", async () => {
	const { queryFn, queryKey, refetchInterval } = WEEKLY_DROPS_READ;
	const client = new QueryClient();
	const read = () => client.fetchQuery({ queryFn, queryKey, retry: false });
	expect(await read()).toEqual({ count: 7, goal: 7 });

	const query = client.getQueryCache().find<WeeklyDrops>({ queryKey });
	const wait = query ? refetchInterval(query) : false;
	expect(wait).toBe(60_000);

	setSystemTime(SUNDAY_NIGHT + Number(wait));
	expect(await read()).toEqual({ count: 0, goal: 7 });
	client.clear();
});
