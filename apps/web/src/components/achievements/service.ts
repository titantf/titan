/**
 * Years of service: a patch for every full year since a player enlisted
 * (the profile's `enlisted.at`). Players from before Titan kept enlistment
 * dates have no date, so they wear the First Generation patch instead of a
 * number.
 *
 * The patch's rim is a metal: Bronze for years 1 and 2, Silver for 3 and 4,
 * Gold from 5 and Australium from 10.
 */
import type { ProfileView } from "@/components/social/types";
import type { CoinMetal } from "./catalog";

export type Service =
	/** Enlisted less than a year ago: no patch yet. */
	| { kind: "recruit"; nextAt: Date; since: Date }
	| { kind: "years"; nextAt: Date; since: Date; years: number }
	/** 1st Gen: enlisted before dates were kept. */
	| { kind: "first-gen" };

/** The same day `years` later (29 February lands on 1 March off leap years). */
function anniversary(since: Date, years: number): Date {
	const d = new Date(since.getTime());
	d.setUTCFullYear(since.getUTCFullYear() + years);
	return d;
}

/** A player's service for their enlistment, as of `now`. */
export function serviceOf(
	enlisted: ProfileView["enlisted"],
	now: Date = new Date()
): Service {
	if (!enlisted.at) {
		return { kind: "first-gen" };
	}
	const since = new Date(enlisted.at);
	if (Number.isNaN(since.getTime()) || since.getTime() > now.getTime()) {
		return { kind: "recruit", nextAt: anniversary(now, 1), since: now };
	}
	let years = now.getUTCFullYear() - since.getUTCFullYear();
	if (anniversary(since, years).getTime() > now.getTime()) {
		years -= 1;
	}
	const nextAt = anniversary(since, years + 1);
	return years < 1
		? { kind: "recruit", nextAt, since }
		: { kind: "years", nextAt, since, years };
}

/** The rim metal for a number of years. */
export function serviceMetal(years: number): CoinMetal {
	if (years >= 10) {
		return "australium";
	}
	if (years >= 5) {
		return "gold";
	}
	return years >= 3 ? "silver" : "bronze";
}

/** Whole days from `now` until `at`, at least 1. */
export function daysUntil(at: Date, now: Date = new Date()): number {
	return Math.max(1, Math.ceil((at.getTime() - now.getTime()) / 86_400_000));
}

/** "3 years of service", "First Generation" or "New recruit". */
export function serviceTitle(service: Service): string {
	if (service.kind === "first-gen") {
		return "First Generation";
	}
	if (service.kind === "recruit") {
		return "New recruit";
	}
	return `${service.years} ${service.years === 1 ? "year" : "years"} of service`;
}
