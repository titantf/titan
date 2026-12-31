// Scheduled announcements (legacy event_report*.php, dailyraid.php).
// Every job claims an EventAnnouncement row (unique kind+slot), saved together
// with its post, so re-running a job, or two instances racing, never
// double-posts, and a claim is never left without its post (#3506). A claim is
// made even while the feed has no webhook, so switching it on later does not
// bring up old events. The posts themselves go through services/discord-feeds.
import { wholeDayNoon } from "@hype/contracts/utc-day";
import {
	ActivityModel,
	DAILY_RAID_GAMEMODES,
	DailyRaidModel,
	EventAnnouncementModel,
	EventModel,
} from "@hype/db";
import { pick } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { SITE_ORIGIN } from "../../lib/site";
import { type Card, cardMessage } from "../discord-feeds/card";
import { type PostResult, postToFeed } from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { type EventLean, VISIBLE } from "./access";
import { tellGameServers } from "./game-chat";
import { previewText } from "./queries";
import {
	DAY_MS,
	daySlot,
	effectiveEnd,
	HOUR_MS,
	isAllDay,
	singaporeDay,
} from "./schedule";
import type { ObjectIdT } from "./types";

const MINUTE_MS = 60_000;

/** How an event that is about to start is announced, longest wait first. */
export const EVENT_LEADS = [
	{ kind: "hourly", maxMs: 60 * MINUTE_MS, minMs: 30 * MINUTE_MS },
	{ kind: "half-hour", maxMs: 30 * MINUTE_MS, minMs: 5 * MINUTE_MS },
	{ kind: "five-minutes", maxMs: 5 * MINUTE_MS, minMs: 0 },
] as const;
export type EventLead = (typeof EVENT_LEADS)[number]["kind"];

type AnnouncementKind = EventLead | "created" | "daily" | "live" | "raid";

type Post = typeof postToFeed;

/** One thing a post tells. */
interface Told {
	eventIds?: ObjectIdT[];
	slot: string;
}

const isPosted = (result: PostResult) =>
	result === "sent" || result === "queued";

/**
 * Claims every (kind, slot) of `told` and posts the card, both or neither.
 * "duplicate": one of them was claimed before.
 */
async function postOnce(
	kind: AnnouncementKind,
	told: Told[],
	card: Card,
	{ post, staleAt }: { post: Post; staleAt?: Date }
): Promise<PostResult> {
	const slots = told.map((one) => one.slot);
	const result = await post(
		kind === "raid" ? "raids" : "events",
		`${kind}:${slots[0]}`,
		cardMessage(card),
		{
			claim: async (session) => {
				await EventAnnouncementModel.insertMany(
					told.map((one) => ({ ...one, kind })),
					{ session }
				);
				return true;
			},
			staleAt,
		}
	);
	if (isPosted(result)) {
		await EventAnnouncementModel.updateMany(
			{ kind, slot: { $in: slots } },
			{ $set: { sent: true } }
		);
	}
	return result;
}

/* ---------------------------------- cards --------------------------------- */

const LIST_MAX = 10;
const stamp = (at: Date, style: "F" | "R" | "t") =>
	`<t:${Math.floor(at.getTime() / 1000)}:${style}>`;

const DAY_SHORT = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
});
const DAY_FULL = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
	weekday: "long",
	year: "numeric",
});
/** A whole day has one date for every reader: no Discord time, which would move it. */
const wholeDay = (event: EventLean, format: Intl.DateTimeFormat): string =>
	`${format.format(wholeDayNoon(event.startAt))}, all day`;

/** A time is shown in every reader's own time zone. */
const when = (event: EventLean): string =>
	isAllDay(event)
		? wholeDay(event, DAY_SHORT)
		: `${stamp(event.startAt, "t")} (${stamp(event.startAt, "R")})`;

const eventPath = (event: { _id: ObjectIdT }) => `/events/${event._id}`;

const eventLine = (event: EventLean): string =>
	`[${discordText(event.title, 100)}](${SITE_ORIGIN}${eventPath(event)}) ${when(event)}`;

/** One event gets its own card, with its banner; several share a list. */
function eventsCard(label: string, events: EventLean[]): Card {
	const [only] = events;
	if (only && events.length === 1) {
		return {
			author: label,
			description: [
				isAllDay(only)
					? wholeDay(only, DAY_FULL)
					: `${stamp(only.startAt, "F")} (${stamp(only.startAt, "R")})`,
				discordText(previewText(only.description), 600),
			]
				.filter(Boolean)
				.join("\n"),
			image: only.banner,
			title: discordText(only.title, 256),
			url: eventPath(only),
		};
	}
	const more = events.length - LIST_MAX;
	return {
		description: [
			...events.slice(0, LIST_MAX).map(eventLine),
			...(more > 0 ? [`and ${more} more`] : []),
		].join("\n"),
		title: label,
		url: "/events",
	};
}

/* --------------------------------- reports -------------------------------- */

/** An event moved to another time is announced again for that time. */
const startSlot = (event: EventLean) =>
	`${event._id}@${event.startAt.getTime()}`;

/** The events nobody told yet. */
async function untold(kind: AnnouncementKind, events: EventLean[]) {
	const told = await EventAnnouncementModel.distinct("slot", {
		kind,
		slot: { $in: events.map(startSlot) },
	});
	return events.filter((event) => !told.includes(startSlot(event)));
}

/** Runs at the same moment may each tell some of the events first. */
const CLAIM_TRIES = 3;

export interface ReportResult {
	events: string[];
	posted: boolean;
	skipped?: "already-posted" | "nothing";
}

async function reportEvents(
	kind: EventLead | "live",
	label: string,
	events: EventLean[],
	{
		alsoTell,
		post,
		staleAt,
	}: {
		/** Told of the newly claimed events as well as the Discord feed. */
		alsoTell?: (events: EventLean[]) => Promise<unknown>;
		post: Post;
		staleAt?: Date;
	}
): Promise<ReportResult> {
	if (events.length === 0) {
		return { events: [], posted: false, skipped: "nothing" };
	}
	for (let i = 0; i < CLAIM_TRIES; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each try looks at what the last one left
		const fresh = await untold(kind, events);
		if (fresh.length === 0) {
			break;
		}
		const result = await postOnce(
			kind,
			fresh.map((e) => ({ eventIds: [e._id], slot: startSlot(e) })),
			eventsCard(label, fresh),
			{ post, staleAt }
		);
		if (result !== "duplicate") {
			await alsoTell?.(fresh);
			return {
				events: fresh.map((e) => String(e._id)),
				posted: isPosted(result),
			};
		}
	}
	return { events: [], posted: false, skipped: "already-posted" };
}

const byStart = { startAt: 1, _id: 1 } as const;

/** Window a missed minute can still be caught up in (legacy: exact minute). */
export const LIVE_CATCHUP_MS = 10 * MINUTE_MS;

/**
 * event_report.php: events whose start has just arrived, on Discord and in the
 * chat of every game server.
 */
export async function reportLiveNow(
	now = new Date(),
	post: Post = postToFeed
): Promise<ReportResult> {
	const started = await EventModel.find({
		...VISIBLE,
		startAt: { $gt: new Date(now.getTime() - LIVE_CATCHUP_MS), $lte: now },
	})
		.sort(byStart)
		.lean<EventLean[]>();
	// An event without an end has started all the same; one already over is not news.
	const live = started.filter((e) => !e.endAt || effectiveEnd(e) >= now);
	return await reportEvents("live", "Starting now", live, {
		alsoTell: tellGameServers,
		post,
		staleAt: new Date(now.getTime() + LIVE_CATCHUP_MS),
	});
}

/**
 * event_report_hourly.php: events starting within an hour, half an hour or
 * five minutes. Each event falls in one lead at a time, so one created late
 * gets the post that fits and not the ones it missed.
 */
export async function reportStartingSoon(
	kind: EventLead,
	now = new Date(),
	post: Post = postToFeed
): Promise<ReportResult> {
	const lead = EVENT_LEADS.find((l) => l.kind === kind);
	if (!lead) {
		throw new Error(`Unknown lead ${kind}`);
	}
	const upcoming = await EventModel.find({
		...VISIBLE,
		startAt: {
			$gt: new Date(now.getTime() + lead.minMs),
			$lte: new Date(now.getTime() + lead.maxMs),
		},
	})
		.sort(byStart)
		.lean<EventLean[]>();
	return await reportEvents(kind, "Starting soon", upcoming, {
		post,
		// Once the first one starts, "soon" is wrong.
		staleAt: upcoming[0]?.startAt,
	});
}

/** The first midnight of a date, at UTC+12, is this long before Singapore's. */
const EARLIEST_MIDNIGHT = 4 * HOUR_MS;

/**
 * event_report_daily.php: what is still to come, or going on, this Singapore
 * day. Posted once a day, also on a free day. A whole day is listed on its own
 * date, wherever its maker lives: midnight there may be hours before or after
 * midnight in Singapore.
 */
export async function reportToday(
	now = new Date(),
	post: Post = postToFeed
): Promise<ReportResult> {
	const day = singaporeDay(now);
	const candidates = await EventModel.find({
		...VISIBLE,
		$or: [
			{ endAt: { $gte: now } },
			{ startAt: { $gte: new Date(day.start.getTime() - EARLIEST_MIDNIGHT) } },
		],
		startAt: { $lt: day.end },
	})
		.sort(byStart)
		.lean<EventLean[]>();
	const events = candidates.filter((e) =>
		isAllDay(e)
			? daySlot(wholeDayNoon(e.startAt)) === day.slot
			: effectiveEnd(e) >= now
	);
	const ids = events.map((e) => e._id);
	const card: Card =
		events.length > 0
			? eventsCard("Today's events", events)
			: {
					description: "It's a free day today. Nothing is on the calendar.",
					title: "Today's events",
					url: "/events",
				};
	const told = [{ eventIds: ids, slot: day.slot }];
	const result = await postOnce("daily", told, card, {
		post,
		staleAt: day.end,
	});
	if (result === "duplicate") {
		return { events: [], posted: false, skipped: "already-posted" };
	}
	return { events: ids.map(String), posted: isPosted(result) };
}

/**
 * event_new.php: a new event, once, as soon as everybody can see it (a
 * player's event waits for its approval). A series is one post, for its root.
 */
export async function announceNewEvent(
	eventId: ObjectIdT | string,
	now = new Date(),
	post: Post = postToFeed
): Promise<boolean> {
	const event = await EventModel.findById(eventId).lean<EventLean>();
	const root = event?.parentId
		? await EventModel.findById(event.parentId).lean<EventLean>()
		: event;
	if (!root || root.deleted || root.pending) {
		return false;
	}
	const last = Math.max(
		effectiveEnd(root).getTime(),
		root.repeatEnd?.getTime() ?? 0
	);
	if (last < now.getTime()) {
		return false;
	}
	const told = [{ eventIds: [root._id], slot: String(root._id) }];
	const card = eventsCard("New event", [root]);
	const result = await postOnce("created", told, card, {
		post,
		// Once it is over it is not news any more.
		staleAt: new Date(Math.min(last, now.getTime() + DAY_MS)),
	});
	return isPosted(result);
}

/* -------------------------------- daily raid ------------------------------ */

/**
 * Uniformly pick the next raid gamemode, never repeating the current one
 * (legacy `rand(0, sizeof)` over an array with a hole could pick nothing).
 */
export function pickRaidGamemode(
	previous: string | null | undefined,
	pool: readonly string[] = DAILY_RAID_GAMEMODES
): string {
	const choices = pool.filter((g) => g !== previous);
	return pick(choices.length > 0 ? choices : pool);
}

const RAID_COLOR = 0x64_e7_65;

/** The newest raid; with `at`, the one that ran at that moment (#3761). */
export async function currentRaid(at?: Date) {
	return await DailyRaidModel.findOne(at ? { startedAt: { $lte: at } } : {})
		.sort({ startedAt: -1, _id: -1 })
		.lean();
}

type RaidDoc = NonNullable<Awaited<ReturnType<typeof currentRaid>>>;

const isRaidMode = (gamemode: string) =>
	(DAILY_RAID_GAMEMODES as readonly string[]).includes(gamemode);

/**
 * Today's raid is on a mode that left the pool (#1300: Uberupgrades, no
 * server runs it): pick it again in place, not the day before's mode, and
 * point its feed entry at the new mode. The update is conditional on the old
 * mode, so two instances never both pick.
 */
async function repickRetiredRaid(raid: RaidDoc, pool: readonly string[]) {
	const before = await DailyRaidModel.findOne({ day: { $lt: raid.day } })
		.sort({ startedAt: -1, _id: -1 })
		.select("gamemode")
		.lean();
	const gamemode = pickRaidGamemode(before?.gamemode, pool);
	const res = await DailyRaidModel.updateOne(
		{ _id: raid._id, gamemode: raid.gamemode },
		{ $set: { gamemode } }
	);
	if (res.modifiedCount > 0 && raid.activityId) {
		await ActivityModel.updateOne(
			{ _id: raid.activityId },
			{ $set: { "payload.gamemode": gamemode } }
		);
	}
	return await DailyRaidModel.findById(raid._id).lean();
}

/** The post of the day's raid, once. */
const tellRaid = (day: string, gamemode: string, post: Post) =>
	postOnce(
		"raid",
		[{ slot: day }],
		{
			color: RAID_COLOR,
			description: `A new daily raid started. Play on **${gamemode}** servers for a boost in gems and experience points!`,
			title: "Daily raid",
			url: "/raids",
		},
		{ post }
	);

/**
 * dailyraid.php — start today's raid (idempotent per UTC day). `pool` is the
 * modes to pick from (the job passes the ones a live server runs); a raid
 * already set today on a retired mode is picked again.
 */
export async function startDailyRaid(
	now = new Date(),
	post: Post = postToFeed,
	pool: readonly string[] = DAILY_RAID_GAMEMODES
) {
	const day = daySlot(now);
	const existing = await DailyRaidModel.findOne({ day }).lean();
	if (existing) {
		const raid = isRaidMode(existing.gamemode)
			? existing
			: await repickRetiredRaid(existing, pool);
		// The run that made it may have stopped before its post.
		await tellRaid(day, raid?.gamemode ?? existing.gamemode, post);
		return { created: false, raid };
	}
	const previous = await currentRaid();
	const gamemode = pickRaidGamemode(previous?.gamemode, pool);
	let raid: Awaited<ReturnType<typeof currentRaid>>;
	try {
		raid = await withTransaction(async (session) => {
			const [activity] = await ActivityModel.create(
				[
					{
						payload: { gamemode, href: "/raids" },
						refType: "DailyRaid",
						type: "events.daily_raid", // legacy post type 2
					},
				],
				{ session }
			);
			const [created] = await DailyRaidModel.create(
				[{ activityId: activity?._id, day, gamemode, startedAt: now }],
				{ session }
			);
			if (activity && created) {
				await ActivityModel.updateOne(
					{ _id: activity._id },
					{ $set: { refId: String(created._id) } },
					{ session }
				);
			}
			return created?.toObject() ?? null;
		});
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			return {
				created: false,
				raid: await DailyRaidModel.findOne({ day }).lean(),
			};
		}
		throw error;
	}
	await tellRaid(day, gamemode, post);
	return { created: true, raid };
}

export async function raidHistory(limit = 30) {
	return await DailyRaidModel.find()
		.sort({ startedAt: -1, _id: -1 })
		.limit(limit)
		.lean();
}
