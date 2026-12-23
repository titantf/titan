// Secret Santa copy helpers. The schedule is stored in UTC; its times are
// written on the viewer's clock with the zone's name (#1476). Components pass
// `useShownZone()`, which is UTC until the browser takes over.

import type { SantaEventView } from "@hype/contracts/secret-santa";
import { zoneLabel } from "@/lib/zone";

/** "11 Dec" on the clock of `zone`. */
export function dayText(iso: string, zone: string): string {
	return new Intl.DateTimeFormat("en-GB", {
		day: "numeric",
		month: "short",
		timeZone: zone,
	}).format(new Date(iso));
}

/** "11 Dec, 08:00 SGT" on the clock of `zone`. */
export function stampText(iso: string, zone: string): string {
	const at = new Date(iso);
	const time = new Intl.DateTimeFormat("en-GB", {
		hour: "2-digit",
		hourCycle: "h23",
		minute: "2-digit",
		timeZone: zone,
	}).format(at);
	return `${dayText(iso, zone)}, ${time} ${zoneLabel(at, zone)}`;
}

export interface Countdown {
	days: number;
	hours: number;
	minutes: number;
	seconds: number;
}

export function countdownTo(iso: string, nowMs: number): Countdown {
	const left = Math.max(0, Math.floor((Date.parse(iso) - nowMs) / 1000));
	return {
		days: Math.floor(left / 86_400),
		hours: Math.floor((left % 86_400) / 3600),
		minutes: Math.floor((left % 3600) / 60),
		seconds: left % 60,
	};
}

/** "3 d 4 h", "4 h 12 min", "12 min", "under a minute". */
export function countdownText(c: Countdown): string {
	if (c.days > 0) {
		return `${c.days} d ${c.hours} h`;
	}
	if (c.hours > 0) {
		return `${c.hours} h ${c.minutes} min`;
	}
	return c.minutes > 0 ? `${c.minutes} min` : "under a minute";
}

/** The next moment that matters at this stage, and what happens then. */
export function nextMoment(
	event: SantaEventView
): { at: string; label: string } | null {
	const s = event.schedule;
	switch (event.stage) {
		case "upcoming":
			return { at: s.signupOpensAt, label: "Joining opens in" };
		case "join":
			return { at: s.signupClosesAt, label: "Joining closes in" };
		case "waiting":
			return { at: s.opensAt, label: "Gifts open in" };
		case "open":
			return { at: s.deliverAt, label: "Unopened gifts are delivered in" };
		default:
			return null;
	}
}
