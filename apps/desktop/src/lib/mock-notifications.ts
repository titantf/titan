// The notifications of the browser mock's account (mock-account.ts). Scenario:
// `notifications-old`: 20 read ones that are newer than the unread ones.
import type { NotificationItem } from "./types";

const MINUTE = 60_000;
/** What the API gives at once. */
const PAGE = 20;

export function mockNotifications(
	scenarios: ReadonlySet<string>,
	ago: (ms: number) => string,
	oid: (n: number) => string
): NotificationItem[] {
	const newer = scenarios.has("notifications-old") ? PAGE : 0;
	return [
		...Array.from({ length: newer }, (_, i) => ({
			category: "system",
			createdAt: ago((i + 1) * 20_000),
			href: null,
			id: oid(950 - i),
			message: "",
			read: true,
			title: `Restart ${i + 1} is done`,
		})),
		{
			category: "items",
			createdAt: ago(10 * MINUTE),
			href: "/wallet",
			id: oid(901),
			message: "You received 500 credits from a giveaway.",
			read: false,
			title: "Giveaway won",
		},
		{
			category: "activity",
			createdAt: ago(120 * MINUTE),
			href: "/forum",
			id: oid(902),
			message: "kiwi.mock liked your post.",
			read: false,
			title: "New like",
		},
		{
			category: "system",
			createdAt: ago(1440 * MINUTE),
			href: null,
			id: oid(903),
			message: "Titan EU #3 is now online.",
			read: false,
			title: "Server update",
		},
	];
}

/** `GET /core/notifications?limit=20`, with `unread=1` only the unread ones. */
export const notificationPage = (
	notifications: readonly NotificationItem[],
	unread: boolean
) => notifications.filter((n) => !(unread && n.read)).slice(0, PAGE);
