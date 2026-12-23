"use client";

import type {
	StaffActionFilter,
	StaffActionPage,
	StaffProfileView,
} from "@hype/contracts/staff-profile";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { useViewerZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";

const KEY = ["staff-profile"] as const;
const path = (userId: string) => `/api/admin/staff-profile/${userId}`;

/** GET /api/admin/staff-profile/:userId: the Staff view's numbers and charts, in the viewer's days. */
export function useStaffProfile(userId: string) {
	const timezone = useViewerZone();
	return useQuery({
		queryFn: () => api.get<StaffProfileView>(path(userId), { timezone }),
		queryKey: [...KEY, userId, timezone],
	});
}

/** Their staff actions of one kind, newest first, 20 a page. */
export function useStaffActions(userId: string, type: StaffActionFilter) {
	return useInfiniteQuery({
		getNextPageParam: (page: StaffActionPage) => page.nextCursor,
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			api.get<StaffActionPage>(`${path(userId)}/actions`, {
				cursor: pageParam ?? undefined,
				type,
			}),
		queryKey: [...KEY, userId, "actions", type],
	});
}
