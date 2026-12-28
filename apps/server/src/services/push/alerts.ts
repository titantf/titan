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
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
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

/**
 * Notify RSVPs of events starting within EVENT_REMINDER_LEAD_MS. Exactly once
 * per (event, start time): the PushOnce claim and the notifications commit
 * together, so reruns and concurrent runners skip it. Each occurrence of a
 * recurring series is its own event (own startAt and RSVPs). Players who
 * switched off `notificationPrefs.eventReminders` get nothing.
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
		.select({ startAt: 1, title: 1 })
		.limit(200)
		.lean();
	for (const event of events) {
		if (signal?.aborted) {
			break;
		}
		const key = `event-starting:${String(event._id)}:${event.startAt.getTime()}`;
		const minutes = Math.max(
			1,
			Math.round((event.startAt.getTime() - now.getTime()) / 60_000)
		);
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per event (exactly-once claim)
			const notified = await withTransaction(async (session) => {
				await PushOnceModel.create(
					[
						{
							expiresAt: new Date(event.startAt.getTime() + 86_400_000),
							key,
						},
					],
					{ session }
				);
				const rsvps = await EventRegistrationModel.find(
					{ eventId: event._id, response: { $in: ["yes", "maybe"] } },
					{ userId: 1 },
					{ session }
				).lean();
				const regs = await withoutReminderOptOuts(rsvps, session);
				if (regs.length === 0) {
					return 0;
				}
				await NotificationModel.insertMany(
					regs.map((r) => ({
						category: "activity",
						message: `${event.title} starts in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
						payload: {
							eventId: String(event._id),
							href: `/events/${String(event._id)}`,
						},
						recipientId: r.userId,
						title: "Event starting soon",
						type: "event.starting_soon",
					})),
					{ session }
				);
				return regs.length;
			});
			stats.events += 1;
			stats.notified += notified;
		} catch (error) {
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
	}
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
