// What the launcher shows as Windows notifications (#1532). The server
// applies the account's switches and hides quoted text, so the launcher only
// shows what it gets.
import type { LauncherNotifications } from "@hype/contracts/push";
import { NotificationModel, ProfileModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { linkFor } from "../core/notifications";
import { deviceTextFor, GROUP_LABELS } from "./content";
import {
	deliveryDecision,
	type ProfilePrefsSource,
	resolvePrefs,
	switchCategoryOf,
} from "./prefs";

/** Older notifications are not news (the launcher was closed or offline). */
export const LAUNCHER_FEED_WINDOW_MS = 10 * 60_000;
const LAUNCHER_FEED_MAX = 20;
/** Read before the switches are applied: likes that are off take no place. */
const LAUNCHER_FEED_READ = 500;

/** Of `ids`: the caller's notifications that are read or gone. */
export async function readOrGone(
	userId: string,
	ids: string[]
): Promise<string[]> {
	if (ids.length === 0) {
		return [];
	}
	const unread = await NotificationModel.find({
		_id: { $in: ids },
		read: { $ne: true },
		recipientId: userId,
	})
		.select({ _id: 1 })
		.lean();
	const open = new Set(unread.map((row) => String(row._id)));
	return ids.filter((id) => !open.has(id));
}

export async function launcherFeed(
	user: { id: string; steamId: string | null },
	shown: string[],
	now = new Date()
): Promise<LauncherNotifications> {
	const [profile, read] = await Promise.all([
		ProfileModel.findOne({ userId: user.id })
			.select({ notificationPrefs: 1, "settings.timezone": 1 })
			.lean<ProfilePrefsSource>(),
		readOrGone(user.id, shown),
	]);
	const prefs = resolvePrefs(profile?.notificationPrefs);
	const base = {
		enabled: prefs.launcher,
		quietInGame: prefs.launcherQuietInGame,
		read,
	};
	if (!prefs.launcher) {
		return { ...base, items: [] };
	}
	const rows = await NotificationModel.find({
		createdAt: { $gte: new Date(now.getTime() - LAUNCHER_FEED_WINDOW_MS) },
		// `false`: kept in the bell only (services/core/notifications.ts).
		push: { $ne: false },
		read: { $ne: true },
		recipientId: user.id,
	})
		.sort({ createdAt: -1 })
		.limit(LAUNCHER_FEED_READ)
		.lean();
	const items = rows
		.filter((row) => deliveryDecision(profile, row, now).allowed)
		.slice(0, LAUNCHER_FEED_MAX)
		.reverse()
		.map((row) => {
			const group = switchCategoryOf(row);
			return {
				...deviceTextFor(row, prefs.showPrivateText),
				category: row.category ?? "system",
				createdAt: isoOrNull(row.createdAt) ?? now.toISOString(),
				group,
				groupLabel: GROUP_LABELS[group],
				href: linkFor(row, user.steamId),
				id: String(row._id),
				type: row.type,
			};
		});
	return { ...base, items };
}
