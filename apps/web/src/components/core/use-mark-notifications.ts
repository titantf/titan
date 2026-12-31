"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	type InstantView,
	instantView,
	useInstantSave,
} from "@/lib/instant-save";
import { ME_QUERY_KEY, NOTIFICATIONS_KEY } from "@/lib/live/query-keys";
import type { CursorPage, Me, NotificationItem } from "@/lib/types";
import { readParts } from "./notification-groups";

/** Notifications to mark: these ones, or every one the player has. */
export interface ReadMark {
	ids: string[] | "all";
	read: boolean;
}

export const ALL_READ: ReadMark = { ids: "all", read: true };

/** A page of notifications with the mark on it. */
export const markPage = (
	page: CursorPage<NotificationItem>,
	{ ids, read }: ReadMark
): CursorPage<NotificationItem> => ({
	...page,
	items: page.items.map((n) =>
		ids === "all" || ids.includes(n.id) ? { ...n, read } : n
	),
});

const BELL = instantView<Me | null, ReadMark>({
	queryKey: ME_QUERY_KEY,
	show: (me, { ids }) =>
		me && ids === "all" ? { ...me, unreadNotifications: 0 } : me,
});

/**
 * Mark notifications read or unread: shown at once in `views` and on the
 * bell, put back when it fails (#1533).
 */
export function useMarkNotifications(
	views: readonly InstantView<ReadMark, unknown>[]
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	return useInstantSave<ReadMark, unknown>({
		failed: ({ read }) =>
			read ? "Not marked as read" : "Not marked as unread",
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
			invalidateMe();
		},
		save: ({ ids, read }) =>
			ids === "all"
				? api.post("/api/core/notifications/read", { all: true })
				: Promise.all(
						readParts(ids).map((part) =>
							api.post("/api/core/notifications/read", {
								ids: part,
								read,
								// Also the likes of the row that this list did not load.
								row: read,
							})
						)
					),
		scope: NOTIFICATIONS_KEY,
		views: [...views, BELL],
	});
}
