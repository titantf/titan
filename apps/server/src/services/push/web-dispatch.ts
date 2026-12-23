// What browsers get (#1532): the web half of the push dispatcher
// (./dispatch.ts) and the "read somewhere else" message.
import type { PushCategory, WebPushMessage } from "@hype/contracts/push";
import {
	LauncherPresenceModel,
	mongoose,
	WEB_PUSH_SHOWN_MAX,
	WebPushSubscriptionModel,
} from "@hype/db";

import { linkFor } from "../core/notifications";
import { takeBudget } from "./budget";
import { deviceTextFor, GROUP_LABELS } from "./content";
import { switchCategoryOf } from "./prefs";
import {
	inBatches,
	sendWebPush,
	type VapidKeys,
	vapidKeys,
	type WebPushFetch,
	type WebPushTarget,
} from "./web-push";

type ObjectId = mongoose.Types.ObjectId;

/** Most ids one message names; the rest of a burst is still in the bell. */
const MESSAGE_IDS_MAX = 40;
/**
 * Silent "close it" messages one browser gets per day. Chrome shows a notice
 * of its own when a site sends many pushes that show nothing.
 */
export const CLEARS_PER_DAY = 3;
const DAY_MS = 24 * 3_600_000;
/**
 * Only Chromium accepts a push that shows nothing (within that limit).
 * Safari ends the subscription for it and Firefox counts it against the
 * site; there an open page closes what was read.
 */
const SILENT_HOSTS = ["fcm.googleapis.com", "notify.windows.com"];

export interface WebPushRow extends WebPushTarget {
	_id: ObjectId;
	network: string;
	phone: boolean;
	sessionId: ObjectId;
	userId: ObjectId;
}

export interface WebNotificationRow {
	_id: ObjectId;
	category?: string | null;
	message?: string | null;
	payload?: unknown;
	title?: string | null;
	type: string;
}

/** One message per group: the text of a single row, or the ids of several. */
export function buildWebMessages(
	rows: WebNotificationRow[],
	viewer: { showPrivateText: boolean; steamId: string | null }
): Extract<WebPushMessage, { kind: "show" }>[] {
	const groups = new Map<PushCategory, WebNotificationRow[]>();
	for (const row of rows) {
		const group = switchCategoryOf(row);
		const list = groups.get(group);
		if (list) {
			list.push(row);
		} else {
			groups.set(group, [row]);
		}
	}
	return [...groups].map(([group, list]) => {
		const [only] = list;
		return {
			group,
			groupLabel: GROUP_LABELS[group],
			ids: list.slice(-MESSAGE_IDS_MAX).map((row) => String(row._id)),
			kind: "show" as const,
			...(only && list.length === 1
				? {
						single: {
							...deviceTextFor(only, viewer.showPrivateText),
							url: linkFor(only, viewer.steamId) ?? "/notifications",
						},
					}
				: {}),
		};
	});
}

/** `<userId>:<network>` of every launcher that is running and shows them itself. */
export async function runningLaunchers(
	userIds: string[],
	now: Date
): Promise<Set<string>> {
	const rows = await LauncherPresenceModel.find({
		expiresAt: { $gt: now },
		userId: { $in: userIds },
	})
		.select({ network: 1, userId: 1 })
		.lean<{ network: string; userId: ObjectId }[]>();
	return new Set(rows.map((row) => `${String(row.userId)}:${row.network}`));
}

/** Browsers that show it now: a computer's stays quiet next to its launcher. */
export const audibleBrowsers = (
	browsers: WebPushRow[],
	launchers: ReadonlySet<string>,
	launcherOn: boolean
): WebPushRow[] =>
	browsers.filter(
		(b) =>
			b.phone ||
			!launcherOn ||
			!launchers.has(`${String(b.userId)}:${b.network}`)
	);

export interface OutgoingWebPush {
	browsers: WebPushRow[];
	message: WebPushMessage;
}

export interface WebPushStats {
	webGone: number;
	webSent: number;
}

/** Send, remember what each browser shows, and drop dead subscriptions. */
export async function sendWebPushes(
	outgoing: OutgoingWebPush[],
	keys: VapidKeys,
	send?: WebPushFetch
): Promise<WebPushStats> {
	const stats: WebPushStats = { webGone: 0, webSent: 0 };
	const gone: ObjectId[] = [];
	const jobs = outgoing.flatMap(({ browsers, message }) =>
		browsers.map((browser) => ({ browser, message }))
	);
	await inBatches(jobs, async ({ browser, message }) => {
		const result = await sendWebPush(browser, message, keys, send);
		if (result === "gone") {
			gone.push(browser._id);
		} else if (result === "sent") {
			stats.webSent += 1;
			const ids = message.ids.map((id) => new mongoose.Types.ObjectId(id));
			await WebPushSubscriptionModel.updateOne(
				{ _id: browser._id, userId: browser.userId },
				message.kind === "show"
					? {
							$push: {
								shown: { $each: ids, $slice: -WEB_PUSH_SHOWN_MAX },
							},
						}
					: { $pull: { shown: { $in: ids } } }
			);
		}
	});
	if (gone.length > 0) {
		const removed = await WebPushSubscriptionModel.deleteMany({
			_id: { $in: gone },
		});
		stats.webGone = removed.deletedCount;
	}
	return stats;
}

const showsSilently = (endpoint: string): boolean => {
	const { hostname } = new URL(endpoint);
	return SILENT_HOSTS.some(
		(host) => hostname === host || hostname.endsWith(`.${host}`)
	);
};

/**
 * Notifications were read (`"all"`: every one): close them in the account's
 * other browsers. The browser that read them closes its own.
 */
export async function clearReadInBrowsers(
	reader: { sessionId: string | null; userId: string },
	read: readonly string[] | "all",
	{ now = new Date(), send }: { now?: Date; send?: WebPushFetch } = {}
): Promise<void> {
	const keys = vapidKeys();
	if (!keys) {
		return;
	}
	const browsers = await WebPushSubscriptionModel.find({
		userId: reader.userId,
		...(read === "all"
			? { "shown.0": { $exists: true } }
			: { shown: { $in: read.map((id) => new mongoose.Types.ObjectId(id)) } }),
	}).lean<(WebPushRow & { shown: ObjectId[] })[]>();
	const readIds = read === "all" ? null : new Set(read);
	for (const browser of browsers) {
		const ids = browser.shown
			.map(String)
			.filter((id) => readIds === null || readIds.has(id));
		const silent =
			String(browser.sessionId) === reader.sessionId ||
			!showsSilently(browser.endpoint) ||
			// biome-ignore lint/performance/noAwaitInLoops: at most 10 browsers
			(await takeBudget(
				`webpush:clear:${String(browser._id)}`,
				1,
				{ limit: CLEARS_PER_DAY, windowMs: DAY_MS },
				now
			)) === 0;
		if (silent) {
			await WebPushSubscriptionModel.updateOne(
				{ _id: browser._id },
				{ $pull: { shown: { $in: ids } } }
			);
		} else {
			await sendWebPushes(
				[{ browsers: [browser], message: { ids, kind: "clear" } }],
				keys,
				send
			);
		}
	}
}
