"use client";

/**
 * The daily and weekly limits of the arcade start again at 00:00 UTC. A page
 * that stays open past it asks the server again, or its buttons keep the old
 * day's limits until a reload.
 */
import { nextUtcDay } from "@hype/contracts/utc-day";
import { useEffect } from "react";

/** A clock that is looked at also notices the time a PC slept. */
const LOOK_MS = 5000;
/** A question that failed is asked again after this. */
export const ASK_AGAIN_MS = 60_000;

/**
 * When the UTC day of an answer ends, on this device's clock: `now` is the
 * server's time in the answer, `answeredAt` the device's when it came in.
 */
export function dayEndsAt(now: string, answeredAt: number): number {
	const server = new Date(now);
	return answeredAt + nextUtcDay(server).getTime() - server.getTime();
}

/** Whether to ask for the new day at `clock`; `askedAt` is the last time. */
export const asksForNewDay = (
	clock: number,
	endsAt: number,
	askedAt: number | null
): boolean =>
	clock >= endsAt && (askedAt === null || clock - askedAt >= ASK_AGAIN_MS);

/** Runs `refresh` when a new UTC day began since the answer on the page. */
export function useNewDay(
	now: string,
	answeredAt: number,
	refresh: () => void
): void {
	useEffect(() => {
		const endsAt = dayEndsAt(now, answeredAt);
		let askedAt: number | null = null;
		const id = window.setInterval(() => {
			const clock = Date.now();
			if (asksForNewDay(clock, endsAt, askedAt)) {
				askedAt = clock;
				refresh();
			}
		}, LOOK_MS);
		return () => window.clearInterval(id);
	}, [answeredAt, now, refresh]);
}
