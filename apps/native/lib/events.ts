// Pure event helpers (bun-tested).
import {
	type AgentTagsLeft,
	agentTagsLine,
	isAgentTagsTag,
} from "@hype/contracts/agent-tags";
import { eventEffectOf, eventEffects } from "@hype/contracts/event-effects";
import type { EventItem, RsvpResponse } from "@hype/contracts/events";
import { wholeDayNoon } from "@hype/contracts/utc-day";

import { formatCountdown, formatDateTime, otherYear } from "./format";

const DAY_MS = 86_400_000;

type EventTimes = Pick<EventItem, "allDay" | "endAt" | "startAt">;

/**
 * When an event is over, in ms: an all-day event 24 hours after its start,
 * one without an end at its start (`effectiveEnd` of the server).
 */
export function eventEnd(event: EventTimes): number {
	const start = new Date(event.startAt).getTime();
	if (event.allDay) {
		return start + DAY_MS;
	}
	return event.endAt ? new Date(event.endAt).getTime() : start;
}

export type EventPhase = "ended" | "live" | "upcoming";

/**
 * Where an event is at `now` (`useNow()`). `event.live` is what it was when
 * the server answered: on an open screen or without a network it gets old.
 */
export function eventPhase(event: EventTimes, now: number): EventPhase {
	if (now < new Date(event.startAt).getTime()) {
		return "upcoming";
	}
	return now <= eventEnd(event) ? "live" : "ended";
}

/**
 * "Fri, Dec 25": an all-day event has a date, no hours. It is the date its
 * maker picked, in every zone (#4255), with its year when that is another one.
 */
function formatDay(startAt: string, now: number): string {
	const noon = wholeDayNoon(startAt);
	const day = new Date(
		noon.getUTCFullYear(),
		noon.getUTCMonth(),
		noon.getUTCDate()
	);
	return day.toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		weekday: "short",
		...otherYear(day, now),
	});
}

/** The time rows of an event's page. */
export function eventTimes(
	event: EventTimes,
	now: number = Date.now()
): { label: string; value: string }[] {
	if (event.allDay) {
		return [{ label: "All day", value: formatDay(event.startAt, now) }];
	}
	const start = {
		label: "Starts",
		value: formatDateTime(event.startAt, now),
	};
	return event.endAt
		? [start, { label: "Ends", value: formatDateTime(event.endAt, now) }]
		: [start];
}

/** The time line of an event in the list. */
export function eventWhen(event: EventTimes, now: number): string {
	const phase = eventPhase(event, now);
	if (phase !== "upcoming") {
		return phase === "live" ? "Live now" : "Ended";
	}
	const at = event.allDay
		? `${formatDay(event.startAt, now)}, all day`
		: formatDateTime(event.startAt, now);
	return `${at} · in ${formatCountdown(event.startAt, now)}`;
}

/** Tags to show: those that switch something on in the game are codes. */
export const shownTags = (tags: readonly string[]): string[] =>
	tags.filter((tag) => !(eventEffectOf(tag) || isAgentTagsTag(tag)));

/** What an event brings, one line each: its effects, name tags and boosts. */
export function eventPerks({
	agentTags,
	boosts,
	event,
}: {
	agentTags?: AgentTagsLeft | null;
	boosts: readonly { id: string; text: string }[];
	event: { tags: readonly string[] };
}): { id: string; text: string }[] {
	return [
		...eventEffects(event.tags).map((e) => ({ id: e.tag, text: e.label })),
		...(agentTags
			? [{ id: "agent-tags", text: agentTagsLine(agentTags) }]
			: []),
		...boosts.map(({ id, text }) => ({ id, text })),
	];
}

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
	const end = new Date(start.getTime() + days * DAY_MS);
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
		.filter((e) => eventPhase(e, now) !== "ended")
		.sort((a, b) => a.startAt.localeCompare(b.startAt));
}

const SERVER_ADDRESS_RE = /^[\w.-]+(?::\d{1,5})?$/;

/** `steam://connect/<ip>` for an event server address, when it looks like one. */
export function connectUrlFor(serverIp: string): string | null {
	const ip = serverIp.trim();
	return SERVER_ADDRESS_RE.test(ip) ? `steam://connect/${ip}` : null;
}

const DISCORD_RE = /^https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.(?:gg|com)\//i;
const WEB_LINK_RE = /^https?:\/\/(?:www\.)?([^/?#\s@]+)(?:[/?#]|$)/i;

/** Where an event without a server is held: its web link, in the website's words. */
export function eventPlace(
	event: Pick<EventItem, "link" | "serverIp">
): { label: string; url: string } | null {
	const host = WEB_LINK_RE.exec(event.link)?.[1];
	if (event.serverIp || !host) {
		return null;
	}
	const place = DISCORD_RE.test(event.link) ? "On Discord" : "Online";
	return { label: `${place} · ${host}`, url: event.link };
}

export const RSVP_LABEL: Record<RsvpResponse, string> = {
	maybe: "Maybe",
	no: "Can't go",
	yes: "Going",
};
