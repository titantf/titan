"use client";

import type { StaffMapWeek } from "@hype/contracts/staff-map-week";
import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";

import { ApiError, api, errorMessage } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

const MAP_WEEK_API = "/api/servers/admin/map-week";
/** The pools change on their own, some minutes after a change here. */
const POLL_MS = 60_000;

export const mapWeekQuery = queryOptions({
	queryFn: () => api.get<StaffMapWeek>(MAP_WEEK_API),
	queryKey: ["servers", "admin", "map-week"],
	refetchInterval: livePoll(POLL_MS),
});

/** A change of the page: `path` is "list", "live" or "weeks/<Monday>". */
export interface MapWeekChange {
	/** `was` is the map or the list the change started from. */
	body:
		| { live: boolean }
		| { map: string | null; was: string | null }
		| { maps: string[]; was: readonly string[] };
	/** What the toast says once it is saved. */
	done: string;
	path: string;
}

/** Somebody else saved the list after this page read it. */
export const isListChanged = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "MAP_WEEK_LIST_CHANGED";

/** The week got another map after this page read it. */
const isWeekChanged = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "MAP_WEEK_CHANGED";

/** Saves one change and shows the answer on the whole page. */
export function useMapWeekChange(onSaved?: (saved: StaffMapWeek) => void) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ body, path }: MapWeekChange) =>
			api.put<StaffMapWeek>(`${MAP_WEEK_API}/${path}`, body),
		onError: (error) => {
			if (isListChanged(error)) {
				// The panel of the list says so; Discard there loads the new one.
				queryClient.invalidateQueries({ queryKey: mapWeekQuery.queryKey });
				return;
			}
			if (isWeekChanged(error)) {
				queryClient.invalidateQueries({ queryKey: mapWeekQuery.queryKey });
			}
			toast.error(errorMessage(error, "Could not save this"));
		},
		onSuccess: (saved, { done }) => {
			queryClient.setQueryData(mapWeekQuery.queryKey, saved);
			toast.success(done);
			onSaved?.(saved);
		},
	});
}
