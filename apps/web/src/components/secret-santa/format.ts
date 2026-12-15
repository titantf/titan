// Secret Santa copy helpers. The schedule is fixed in UTC, so its times are
// written in UTC with the label (never in the viewer's zone).

import { fullNumber } from "@hype/contracts/number-format";
import type {
	SantaEventView,
	SantaMissing,
	SantaScheduleKey,
} from "@hype/contracts/secret-santa";

const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
] as const;

const two = (n: number) => String(n).padStart(2, "0");

/** "11 Dec". */
export function utcDay(iso: string): string {
	const d = new Date(iso);
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ""}`;
}

/** "11 Dec, 00:00 UTC". */
export function utcStamp(iso: string): string {
	const d = new Date(iso);
	return `${utcDay(iso)}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

/** "11 Dec 2029". */
export function utcDate(iso: string): string {
	return `${utcDay(iso)} ${new Date(iso).getUTCFullYear()}`;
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

/** What is missing to take part, as one sentence each. */
export function missingText(m: SantaMissing): string {
	switch (m.code) {
		case "LEVEL":
			return `Level ${fullNumber(m.need ?? 0)} needed. You are level ${fullNumber(m.have ?? 0)}.`;
		case "HOURS":
			return `${m.need} hours played on the Titan servers needed. You have ${m.have}.`;
		case "BANNED":
			return "Your account is banned, so you cannot take part.";
		case "GRINCH_BAN":
			return `You were matched in an earlier Secret Santa and gave nothing. You can take part again after ${m.until ? utcDate(m.until) : "your ban ends"}.`;
		default:
			return "Your profile is not set up yet.";
	}
}

/** The five postmarks of the stage strip. */
export const POSTMARKS: {
	key: SantaScheduleKey;
	label: string;
	/** Short line under the date. */
	note: string;
}[] = [
	{ key: "signupClosesAt", label: "Sign up", note: "closes" },
	{ key: "confirmClosesAt", label: "Confirm", note: "closes" },
	{ key: "confirmClosesAt", label: "Matched", note: "from" },
	{ key: "giftDeadlineAt", label: "Wrap", note: "by" },
	{ key: "opensAt", label: "Open", note: "from" },
];

/** Index of the postmark the event is at (0 to 4), or 5 when all are done. */
export function postmarkIndex(event: SantaEventView): number {
	switch (event.stage) {
		case "upcoming":
		case "signup":
			return 0;
		case "confirm":
			return 1;
		case "wrap":
			return event.matched ? 3 : 2;
		case "final":
		case "waiting":
		case "open":
			return 4;
		default:
			return 5;
	}
}

/** The next moment that matters at this stage, and what happens then. */
export function nextMoment(
	event: SantaEventView
): { at: string; label: string } | null {
	const s = event.schedule;
	switch (event.stage) {
		case "upcoming":
			return { at: s.signupOpensAt, label: "Sign-ups open in" };
		case "signup":
			return { at: s.signupClosesAt, label: "Sign-ups close in" };
		case "confirm":
			return { at: s.confirmClosesAt, label: "Confirmation closes in" };
		case "wrap":
			return { at: s.giftDeadlineAt, label: "Gift submissions close in" };
		case "final":
		case "waiting":
			return { at: s.opensAt, label: "Parcels open in" };
		case "open":
			return { at: s.deliverAt, label: "Unopened parcels are delivered in" };
		default:
			return null;
	}
}
