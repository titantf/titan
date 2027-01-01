// Scheduled push sources: "event starting soon" reminders and seeding alerts
// for favourite servers. Both create ordinary in-app notifications; the push
// dispatcher turns them into pushes (respecting preferences and quiet hours).
import { playsMvm } from "@hype/contracts/servers-limits";
import {
	EventModel,
	EventRegistrationModel,
	FavoriteServerModel,
	GameServerModel,
	type mongoose,
	NotificationModel,
	ProfileModel,
	PushOnceModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { EVENT_REMINDER_NOTICE, stillInGuild } from "../events/guild-exits";
import { cleanHostname, isSeeding, prettyMapName } from "../servers/format";
import { liveRows } from "../servers/live-state/read";

type ObjectId = mongoose.Types.ObjectId;

/* --------------------------- event starting soon -------------------------- */

/** Remind "yes"/"maybe" RSVPs this long before an event starts. */
export const EVENT_REMINDER_LEAD_MS = 30 * 60_000;

export interface EventReminderStats {
	events: number;
	notified: number;
}

/** Drop RSVPs whose owner switched event reminders off in notification settings. */
async function withoutReminderOptOuts<T extends { userId: ObjectId }>(
	rsvps: T[],
	session: mongoose.ClientSession
): Promise<T[]> {
	if (rsvps.length === 0) {
		return rsvps;
	}
	const off = await ProfileModel.find(
		{
			"notificationPrefs.eventReminders": false,
			userId: { $in: rsvps.map((r) => r.userId) },
		},
		{ userId: 1 },
		{ session }
	).lean();
	if (off.length === 0) {
		return rsvps;
	}
	const skip = new Set(off.map((p) => String(p.userId)));
	return rsvps.filter((r) => !skip.has(String(r.userId)));
}

interface ReminderEvent {
	_id: ObjectId;
	guildId?: ObjectId | null;
	guildOnly?: boolean | null;
	startAt: Date;
	title: string;
}

interface Reminder {
	event: ReminderEvent;
	/** The PushOnce claim of this event and start time. */
	key: string;
	now: Date;
}

const pushOnceRow = ({ event }: Reminder, key: string) => ({
	expiresAt: new Date(event.startAt.getTime() + 86_400_000),
	key,
});

/** The Going/Maybe players to remind, all of them or the late ones. */
async function playersToRemind(
	{ event }: Reminder,
	answeredSince: Date | null,
	session: mongoose.ClientSession
): Promise<{ userId: ObjectId }[]> {
	const rsvps = await EventRegistrationModel.find(
		{
			eventId: event._id,
			response: { $in: ["yes", "maybe"] },
			...(answeredSince ? { respondedAt: { $gte: answeredSince } } : {}),
		},
		{ userId: 1 },
		{ session }
	).lean();
	return await withoutReminderOptOuts(
		event.guildOnly && rsvps.length > 0
			? await stillInGuild(rsvps, event.guildId, session)
			: rsvps,
		session
	);
}

async function remind(
	{ event, now }: Reminder,
	players: { userId: ObjectId }[],
	session: mongoose.ClientSession
): Promise<number> {
	if (players.length === 0) {
		return 0;
	}
	const minutes = Math.max(
		1,
		Math.round((event.startAt.getTime() - now.getTime()) / 60_000)
	);
	await NotificationModel.insertMany(
		players.map((r) => ({
			category: "activity",
			message: `${event.title} starts in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
			payload: {
				eventId: String(event._id),
				href: `/events/${String(event._id)}`,
			},
			recipientId: r.userId,
			title: "Event starting soon",
			type: EVENT_REMINDER_NOTICE,
		})),
		{ session }
	);
	return players.length;
}

/** The first run for this event and start time: everyone who answered. */
const remindAll = (reminder: Reminder): Promise<number> =>
	withTransaction(async (session) => {
		await PushOnceModel.create([pushOnceRow(reminder, reminder.key)], {
			session,
		});
		const players = await playersToRemind(reminder, null, session);
		return await remind(reminder, players, session);
	});

/**
 * A later run: who answered since the first one (`since`) and was not told
 * yet (#6443). Each of them gets a claim of their own, so two runs at once or
 * a changed answer never remind twice.
 */
const remindLate = (reminder: Reminder, since: Date): Promise<number> =>
	withTransaction(async (session) => {
		const late = await playersToRemind(reminder, since, session);
		if (late.length === 0) {
			return 0;
		}
		const claimOf = (userId: ObjectId) => `${reminder.key}:${String(userId)}`;
		const told = await NotificationModel.find(
			{
				createdAt: { $gte: since },
				"payload.eventId": String(reminder.event._id),
				recipientId: { $in: late.map((r) => r.userId) },
				type: EVENT_REMINDER_NOTICE,
			},
			{ recipientId: 1 },
			{ session }
		).lean();
		const claims = await PushOnceModel.find(
			{ key: { $in: late.map((r) => claimOf(r.userId)) } },
			{ key: 1 },
			{ session }
		).lean();
		const skip = new Set([
			...told.map((n) => claimOf(n.recipientId)),
			...claims.map((c) => c.key),
		]);
		const players = late.filter((r) => !skip.has(claimOf(r.userId)));
		if (players.length === 0) {
			return 0;
		}
		await PushOnceModel.insertMany(
			players.map((r) => pushOnceRow(reminder, claimOf(r.userId))),
			{ session }
		);
		return await remind(reminder, players, session);
	});

/**
 * Notify RSVPs of events starting within EVENT_REMINDER_LEAD_MS. Once per
 * player, event and start time: the PushOnce claim and the notifications
 * commit together. The first run tells everyone who answered, the runs after
 * it who answered since (#6443). Each occurrence of a recurring series is its
 * own event (own startAt and RSVPs). Players who switched off
 * `notificationPrefs.eventReminders` get nothing, and only the members its
 * guild has now hear of a guild-only event (#6338). An event that fails does
 * not hold up the others; the next run tries it again.
 */
export async function runEventReminders({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<EventReminderStats> {
	const stats: EventReminderStats = { events: 0, notified: 0 };
	const events = await EventModel.find({
		deleted: false,
		pending: false,
		startAt: {
			$gt: now,
			$lte: new Date(now.getTime() + EVENT_REMINDER_LEAD_MS),
		},
	})
		.setOptions(WITH_GUILD_ONLY)
		.select({ guildId: 1, guildOnly: 1, startAt: 1, title: 1 })
		.limit(200)
		.lean<ReminderEvent[]>();
	const failures = new Failures();
	for (const event of events) {
		if (signal?.aborted) {
			break;
		}
		const eventId = String(event._id);
		const key = `event-starting:${eventId}:${event.startAt.getTime()}`;
		const reminder: Reminder = { event, key, now };
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per event (exactly-once claim)
		await failures.run(
			{ action: "push.event_reminder_failed", eventId },
			async () => {
				const first = await PushOnceModel.findOne({ key }, { _id: 1 }).lean<{
					_id: ObjectId;
				}>();
				try {
					const notified = first
						? await remindLate(reminder, first._id.getTimestamp())
						: await remindAll(reminder);
					stats.events += first ? 0 : 1;
					stats.notified += notified;
				} catch (error) {
					// Another run was first.
					if (!isDuplicateKeyError(error)) {
						throw error;
					}
				}
			}
		);
	}
	failures.throwIfAny("event reminders could not be sent");
	return stats;
}

/* ----------------------------- seeding alerts ----------------------------- */

/** At most one seeding alert per (user, server) in this window. */
export const SEEDING_ALERT_DEBOUNCE_MS = 6 * 3_600_000;

/** Humans needed before a seeding server is worth an alert (MvM: 1). */
export const seedingMinimum = (map: string, tags: readonly string[]): number =>
	playsMvm(map, tags) ? 1 : 2;

/** Server state worth an alert: live, unlocked, someone on it, still seeding. */
export function isSeedingAlertState(
	ping: { locked: boolean; map: string; players: number },
	tags: readonly string[]
): boolean {
	const humans = ping.players;
	return (
		!ping.locked &&
		humans >= seedingMinimum(ping.map, tags) &&
		isSeeding(ping.map, humans, tags)
	);
}

export interface SeedingAlertStats {
	notified: number;
	servers: number;
}

/**
 * Alert users who favourited a server (with `seedingAlerts`) when its live
 * state shows it seeding. Starts from the few live servers (not from
 * every favourite row). Debounced per (user, server): due favourites are
 * claimed in bulk (`lastAlertAt = now`) inside the same transaction as the
 * notifications, so a failed insert releases the claim.
 * Players already on the server are skipped, and a user gets at most one
 * seeding alert per run: their other due favourites that are seeding now are
 * claimed too (silenced for the window) instead of alerting on the next run.
 */
export async function runSeedingAlerts({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<SeedingAlertStats> {
	const stats: SeedingAlertStats = { notified: 0, servers: 0 };
	const servers = await GameServerModel.find({ enabled: true })
		.select({ _id: 1, tags: 1 })
		.lean();
	if (servers.length === 0) {
		return stats;
	}
	const tags = new Map(servers.map((s) => [String(s._id), s.tags]));
	const pings = await liveRows(
		now,
		servers.map((s) => s._id)
	);
	const debounced = new Date(now.getTime() - SEEDING_ALERT_DEBOUNCE_MS);
	const due = {
		$or: [
			{ lastAlertAt: { $exists: false } },
			{ lastAlertAt: null },
			{ lastAlertAt: { $lt: debounced } },
		],
	};
	const alerted = new Set<string>();
	for (const ping of pings) {
		if (signal?.aborted) {
			break;
		}
		if (!isSeedingAlertState(ping, tags.get(String(ping.serverId)) ?? [])) {
			continue;
		}
		const steamIds = ping.playerList.flatMap((p) =>
			p.steamId ? [p.steamId] : []
		);
		// biome-ignore lint/performance/noAwaitInLoops: few seeding servers per run
		const present = await ProfileModel.find({ steamId: { $in: steamIds } })
			.select({ userId: 1 })
			.lean();
		const candidates = await FavoriteServerModel.find({
			seedingAlerts: true,
			serverId: ping.serverId,
			userId: {
				$nin: present.flatMap((p) => (p.userId ? [p.userId] : [])),
			},
			...due,
		})
			.select({ _id: 1 })
			.lean<{ _id: ObjectId }[]>();
		if (candidates.length === 0) {
			continue;
		}
		stats.servers += 1;
		const humans = ping.players;
		const name = cleanHostname(ping.hostname) || "A favourite server";
		const map = prettyMapName(ping.map) || ping.map;
		const recipients = await withTransaction(async (session) => {
			// Snapshot read + write in one transaction: a concurrent claim of
			// the same rows is a write conflict, and the transaction retries.
			const claimed = await FavoriteServerModel.find(
				{ _id: { $in: candidates.map((c) => c._id) }, ...due },
				{ userId: 1 },
				{ session }
			).lean<{ _id: ObjectId; userId: ObjectId }[]>();
			if (claimed.length === 0) {
				return [];
			}
			await FavoriteServerModel.updateMany(
				{ _id: { $in: claimed.map((c) => c._id) } },
				{ $set: { lastAlertAt: now } },
				{ session }
			);
			const users = claimed
				.map((c) => c.userId)
				.filter((userId) => !alerted.has(String(userId)));
			if (users.length > 0) {
				await NotificationModel.insertMany(
					users.map((recipientId) => ({
						category: "activity",
						message: `${humans}/${ping.slots} players on ${map}. Jump in and help it fill up!`,
						payload: {
							href: `/servers/${String(ping.serverId)}`,
							serverId: String(ping.serverId),
						},
						recipientId,
						title: `${name} is seeding`,
						type: "server.seeding",
					})),
					{ session }
				);
			}
			return users;
		});
		for (const userId of recipients) {
			alerted.add(String(userId));
		}
		stats.notified += recipients.length;
	}
	return stats;
}
