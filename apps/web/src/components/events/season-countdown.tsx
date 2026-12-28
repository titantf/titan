"use client";

import type { SeasonalEvent } from "@hype/contracts/seasonal-events";

import { useNow } from "@/components/market/auctions/use-now";

import { seasonalCountdown } from "./seasonal-dates";

/**
 * "Starts in 2 days" of a seasonal event. It counts on by itself from the
 * server's `now`, so a page left open keeps saying what is true.
 */
export function SeasonCountdown({
	endsAt,
	now,
	startsAt,
	status,
}: Pick<SeasonalEvent, "endsAt" | "startsAt" | "status"> & { now: number }) {
	return seasonalCountdown({ endsAt, startsAt, status }, useNow(now));
}
