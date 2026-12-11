// Scheduled announcements (legacy event_report*.php, dailyraid.php).
// Every job claims an EventAnnouncement row (unique kind+slot) before posting,
// so re-running a job — or two instances racing — never double-posts.
import {
	ActivityModel,
	DAILY_RAID_GAMEMODES,
	DailyRaidModel,
	EventAnnouncementModel,
	EventModel,
} from "@hype/db";
import { pick } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import type { EventLean } from "./access";
import { VISIBLE } from "./access";
import type { DiscordMessage } from "./discord";
import {
	eventsWebhookUrl,
	hexColor,
	raidsWebhookUrl,
	sendDiscord,
	siteUrl,
} from "./discord";
import {
	DAY_MS,
	daySlot,
	HOUR_MS,
	isLive,
	overlaps,
	startOfUtcDay,
} from "./schedule";
import type { ObjectIdT } from "./types";

type AnnouncementKind = "live" | "hourly" | "daily" | "created" | "raid";

/** Claim (kind, slot). Returns false when it was already claimed. */
export async function claimAnnouncement(
	kind: AnnouncementKind,
	slot: string,
	eventIds: ObjectIdT[] = []
): Promise<boolean> {
	try {
		await EventAnnouncementModel.create({ eventIds, kind, slot });
		return true;
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			return false;
		}
		throw error;
	}
}

const markSent = (kind: AnnouncementKind, slot: string) =>
	EventAnnouncementModel.updateOne({ kind, slot }, { $set: { sent: true } });

const REPORT_COLOR = hexColor("#727b98");
const eventLinks = (events: { _id: ObjectIdT }[]) =>
	events.map((e) => `${siteUrl()}/events/${e._id}`).join("\n");

/** Claim each event individually; returns the ones newly claimed. */
async function claimEach(kind: AnnouncementKind, events: EventLean[]) {
	const claimed: EventLean[] = [];
	for (const e of events) {
		// biome-ignore lint/performance/noAwaitInLoops: per-event claims keep the job idempotent
		if (await claimAnnouncement(kind, String(e._id), [e._id])) {
			claimed.push(e);
		}
	}
	return claimed;
}

export interface ReportResult {
	events: string[];
	posted: boolean;
	skipped?: "already-posted" | "nothing";
}

/** Window a missed minute can still be caught up in (legacy: exact minute). */
export const LIVE_CATCHUP_MS = 10 * 60_000;

/** event_report.php — "LIVE NOW": events whose start minute has just arrived. */
export async function reportLiveNow(
	now = new Date(),
	send = sendDiscord
): Promise<ReportResult> {
	const candidates = await EventModel.find({
		...VISIBLE,
		startAt: { $gt: new Date(now.getTime() - LIVE_CATCHUP_MS), $lte: now },
	})
		.sort({ _id: -1 })
		.lean<EventLean[]>();
	const live = candidates.filter((e) => isLive(e, now));
	if (live.length === 0) {
		return { events: [], posted: false, skipped: "nothing" };
	}
	const claimed = await claimEach("live", live);
	if (claimed.length === 0) {
		return { events: [], posted: false, skipped: "already-posted" };
	}
	const posted = await send(eventsWebhookUrl(), [
		{
			embeds: [
				{
					color: REPORT_COLOR,
					description: "These events are starting now!",
					title: "LIVE NOW",
					url: `${siteUrl()}/events`,
				},
			],
		},
		{ content: eventLinks(claimed) },
	]);
	await Promise.all(claimed.map((e) => markSent("live", String(e._id))));
	return { events: claimed.map((e) => String(e._id)), posted };
}

/** event_report_hourly.php — "Coming Up Next": starting within the next hour. */
export async function reportComingUp(
	now = new Date(),
	send = sendDiscord
): Promise<ReportResult> {
	const upcoming = await EventModel.find({
		...VISIBLE,
		startAt: { $gte: now, $lte: new Date(now.getTime() + HOUR_MS) },
	})
		.sort({ _id: -1 })
		.lean<EventLean[]>();
	if (upcoming.length === 0) {
		return { events: [], posted: false, skipped: "nothing" };
	}
	const claimed = await claimEach("hourly", upcoming);
	if (claimed.length === 0) {
		return { events: [], posted: false, skipped: "already-posted" };
	}
	const posted = await send(eventsWebhookUrl(), [
		{
			embeds: [
				{
					color: REPORT_COLOR,
					description:
						"Listen up lads. These events are starting in the next hour, be ready before it starts.",
					title: "Coming Up Next",
					url: `${siteUrl()}/events`,
				},
			],
		},
		{ content: eventLinks(claimed) },
	]);
	await Promise.all(claimed.map((e) => markSent("hourly", String(e._id))));
	return { events: claimed.map((e) => String(e._id)), posted };
}

/** event_report_daily.php — "Today's Calendar" (always posted once per day). */
export async function reportToday(
	now = new Date(),
	send = sendDiscord
): Promise<ReportResult> {
	const today = startOfUtcDay(now);
	const tomorrow = new Date(today.getTime() + DAY_MS);
	const slot = daySlot(today);
	const candidates = await EventModel.find({
		...VISIBLE,
		$or: [
			{ endAt: { $gte: new Date(today.getTime() - DAY_MS) } },
			{ endAt: null, startAt: { $gte: today } },
		],
		startAt: { $lte: tomorrow },
	})
		.sort({ _id: -1 })
		.lean<EventLean[]>();
	const events = candidates.filter((e) => overlaps(e, today, tomorrow));
	if (
		!(await claimAnnouncement(
			"daily",
			slot,
			events.map((e) => e._id)
		))
	) {
		return { events: [], posted: false, skipped: "already-posted" };
	}
	const messages: DiscordMessage[] = [
		{
			embeds: [
				{
					color: REPORT_COLOR,
					description:
						events.length > 0
							? "Here is a summary of what's happening today lads."
							: "It's a free day today lads. Nothing is happening.",
					title: "Today's Calendar",
					url: `${siteUrl()}/events`,
				},
			],
		},
	];
	if (events.length > 0) {
		messages.push({ content: eventLinks(events) });
	}
	const posted = await send(eventsWebhookUrl(), messages);
	await markSent("daily", slot);
	return { events: events.map((e) => String(e._id)), posted };
}

/** event_new.php — "New Event <link>" on every creation (once per event). */
export async function announceNewEvent(eventId: ObjectIdT, send = sendDiscord) {
	if (!(await claimAnnouncement("created", String(eventId), [eventId]))) {
		return false;
	}
	const posted = await send(eventsWebhookUrl(), [
		{ content: `New Event ${siteUrl()}/events/${eventId}` },
	]);
	await markSent("created", String(eventId));
	return posted;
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

export async function currentRaid() {
	return await DailyRaidModel.findOne().sort({ startedAt: -1, _id: -1 }).lean();
}

/** dailyraid.php — start today's raid (idempotent per UTC day). */
export async function startDailyRaid(now = new Date(), send = sendDiscord) {
	const day = daySlot(now);
	const existing = await DailyRaidModel.findOne({ day }).lean();
	if (existing) {
		return { created: false, raid: existing };
	}
	const previous = await currentRaid();
	const gamemode = pickRaidGamemode(previous?.gamemode);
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
	if (await claimAnnouncement("raid", day)) {
		await send(raidsWebhookUrl(), [
			{
				embeds: [
					{
						color: hexColor("#64e765"),
						description: `A new daily raid started. Play on **${gamemode}** servers for a boost in gems and experience points!`,
						title: "Daily Raid",
						url: `${siteUrl()}/raids`,
					},
				],
			},
		]);
		await markSent("raid", day);
	}
	return { created: true, raid };
}

export async function raidHistory(limit = 30) {
	return await DailyRaidModel.find()
		.sort({ startedAt: -1, _id: -1 })
		.limit(limit)
		.lean();
}
