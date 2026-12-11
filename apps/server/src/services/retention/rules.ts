// The retention rules by age: chat, joins and leaves, device list entries and
// notifications. Chat, joins and leaves and notifications are the source of
// the stats and the profile history, so they are kept and not run (see
// STATS_SOURCE_RULES). Closed tickets: ./ticket-rule; decided staff applications:
// ./application-rule; open tickets with no reply for 12 months, which are
// closed, not deleted: ./idle-ticket-rule. Every deleting rule skips held
// players (./holds); the device rule also skips entries of sign-in sessions
// that are still valid. Chat lines are deleted quietly: viewers get no live
// delete event for them (services/chat/live/quiet-delete.ts).
import {
	ChatMessageModel,
	DeviceSessionModel,
	NotificationModel,
	ServerConnectModel,
	ServerDisconnectModel,
	SessionModel,
} from "@hype/db";

import { deleteChatLinesQuietly } from "../chat/live/quiet-delete";
import { decidedApplicationRule } from "./application-rule";
import { notHeldPlayer } from "./hold-filters";
import { idleTicketRule } from "./idle-ticket-rule";
import {
	CHAT_MESSAGE_RETENTION_DAYS,
	DEVICE_SESSION_RETENTION_DAYS,
	JOIN_HISTORY_RETENTION_DAYS,
	NOTIFICATION_RETENTION_DAYS,
} from "./periods";
import type { RetentionRule, RuleContext } from "./rule";
import { closedTicketRule } from "./ticket-rule";

const olderThan = (field: string) => (cutoff: Date) => ({
	[field]: { $lt: cutoff },
});

const playerRule = (
	model: RetentionRule["model"],
	days: number
): RetentionRule => ({
	ageField: "createdAt",
	days,
	expired: olderThan("createdAt"),
	model,
	notHeld: ({ holds }) =>
		notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] }),
});

export const chatMessageRule: RetentionRule = {
	...playerRule(ChatMessageModel, CHAT_MESSAGE_RETENTION_DAYS),
	remove: async (ids, filter) => ({
		deleted: await deleteChatLinesQuietly({
			$and: [{ _id: { $in: ids } }, filter],
		}),
	}),
};
export const serverConnectRule = playerRule(
	ServerConnectModel,
	JOIN_HISTORY_RETENTION_DAYS
);
export const serverDisconnectRule = playerRule(
	ServerDisconnectModel,
	JOIN_HISTORY_RETENTION_DAYS
);

export const notificationRule: RetentionRule = {
	ageField: "createdAt",
	days: NOTIFICATION_RETENTION_DAYS,
	expired: olderThan("createdAt"),
	model: NotificationModel,
	notHeld: ({ holds }) =>
		notHeldPlayer(holds, { users: ["recipientId", "senderId"] }),
};

/**
 * Sessions still valid among the ones old device entries point at. A
 * session never becomes valid again once it has expired, so a set read at
 * the start of a run stays correct for the run.
 */
async function validSessionIds(cutoff: Date, now: Date) {
	const referenced = await DeviceSessionModel.collection.distinct("sessionId", {
		createdAt: { $lt: cutoff },
		sessionId: { $type: "objectId" },
	});
	if (referenced.length === 0) {
		return [];
	}
	return await SessionModel.collection.distinct("_id", {
		_id: { $in: referenced },
		expiresAt: { $gt: now },
	});
}

export const deviceSessionRule: RetentionRule = {
	ageField: "createdAt",
	days: DEVICE_SESSION_RETENTION_DAYS,
	expired: olderThan("createdAt"),
	model: DeviceSessionModel,
	notHeld: async ({ cutoff, holds, now }: RuleContext) => ({
		...notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] }),
		sessionId: { $nin: await validSessionIds(cutoff, now) },
	}),
};

/**
 * Kept, not run: these collections are the source of the stats (servers,
 * overview, series, maps) and of each player's profile history and activity.
 * Every server went dark on 15 Mar 2025, so deleting by age would wipe all of
 * that history. Jia Wei, 11 Dec 2026: keep the data the stats are built on.
 * A test fails if any of these is put back in RETENTION_RULES.
 */
export const STATS_SOURCE_RULES: readonly RetentionRule[] = [
	chatMessageRule,
	serverConnectRule,
	serverDisconnectRule,
	notificationRule,
];

/**
 * Every rule a run applies, in order: the device list, closed tickets,
 * decided applications and idle tickets. Idle tickets close last, so the
 * holds they still make apply to every deleting rule of the same run. The
 * stats source collections are not here (STATS_SOURCE_RULES).
 */
export const RETENTION_RULES: readonly RetentionRule[] = [
	deviceSessionRule,
	closedTicketRule,
	decidedApplicationRule,
	idleTicketRule,
];
