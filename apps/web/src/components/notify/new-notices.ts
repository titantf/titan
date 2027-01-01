// Which notifications slide in in the corner (system-notice.tsx).
import type { NotificationItem } from "@/lib/types";

type Notice = Pick<NotificationItem, "createdAt" | "id" | "read">;

/** The server's answers give its time in whole seconds, some seconds late. */
const SLACK_MS = 10_000;

/**
 * Of the newest notifications, those to show now: unread, not shown yet, and
 * made after the page was opened (`since`, by titan.tf's clock).
 */
export const newNotices = <T extends Notice>(
	newest: readonly T[],
	shown: ReadonlySet<string>,
	since: number
): T[] =>
	newest.filter(
		({ createdAt, id, read }) =>
			!(read || shown.has(id)) &&
			new Date(createdAt).getTime() > since - SLACK_MS
	);
