// Pure event helpers (bun-tested).
import type { EventItem, RsvpResponse } from "@hype/contracts/events";

type RsvpFields = Pick<EventItem, "counts" | "myRsvp">;

/** Optimistic RSVP: move the viewer's vote between the counters. */
export function applyRsvp<T extends RsvpFields>(
	event: T,
	response: RsvpResponse | null
): T {
	const counts = { ...event.counts };
	if (event.myRsvp) {
		counts[event.myRsvp] = Math.max(0, counts[event.myRsvp] - 1);
	}
	if (response) {
		counts[response] += 1;
	}
	return { ...event, counts, myRsvp: response };
}

/** Day-aligned [from, to) window so the query key stays stable all day. */
export function upcomingWindow(
	now: number,
	days: number
): { from: string; to: string } {
	const start = new Date(now);
	start.setUTCHours(0, 0, 0, 0);
	const end = new Date(start.getTime() + days * 86_400_000);
	return { from: start.toISOString(), to: end.toISOString() };
}

/** Upcoming events not already listed as live/soon, soonest first, ended ones dropped. */
export function mergeUpcoming(
	shown: { id: string }[],
	range: EventItem[],
	now: number
): EventItem[] {
	const seen = new Set(shown.map((e) => e.id));
	return range
		.filter((e) => !(seen.has(e.id) || e.deleted))
		.filter((e) => new Date(e.endAt ?? e.startAt).getTime() >= now)
		.sort((a, b) => a.startAt.localeCompare(b.startAt));
}

const SERVER_ADDRESS_RE = /^[\w.-]+(?::\d{1,5})?$/u;

/** `steam://connect/<ip>` for an event server address, when it looks like one. */
export function connectUrlFor(serverIp: string): string | null {
	const ip = serverIp.trim();
	return SERVER_ADDRESS_RE.test(ip) ? `steam://connect/${ip}` : null;
}

export const RSVP_LABEL: Record<RsvpResponse, string> = {
	maybe: "Maybe",
	no: "Can't go",
	yes: "Going",
};
