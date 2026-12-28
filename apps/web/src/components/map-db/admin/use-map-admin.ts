"use client";

import type {
	MapAdminDetail,
	MapAdminFilter,
	MapAdminList,
	MapAdminPatchBody,
	MapShotsPatchBody,
} from "@hype/contracts/maps-admin";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "@/lib/api-client";
import { pollInterval, retryUpTo } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { isRouteMissing, ROUTES_NOT_LIVE } from "./map-admin-logic";

const ROOT = ["admin", "map-db"] as const;
const listKey = (filter: MapAdminFilter, q: string) =>
	[...ROOT, "list", filter, q] as const;
const detailKey = (name: string) => [...ROOT, "map", name] as const;
const base = (name: string) => `/api/admin/maps/${encodeURIComponent(name)}`;

/** A route that is not there yet is not asked again. */
const retry = (count: number, error: unknown) =>
	!isRouteMissing(error) && retryUpTo(2)(count, error);

export function useMapAdminList(filter: MapAdminFilter, q: string) {
	return useQuery({
		placeholderData: (previous) => previous,
		queryFn: () =>
			api.get<MapAdminList>("/api/admin/maps", {
				filter,
				limit: 100,
				q: q.trim() || undefined,
			}),
		queryKey: listKey(filter, q.trim()),
		retry,
	});
}

export function useMapAdminDetail(name: string) {
	return useQuery({
		queryFn: () => api.get<MapAdminDetail>(base(name)),
		queryKey: detailKey(name),
		// While the rig works on this map, look again every 15 s.
		refetchInterval: (query) => {
			const status = query.state.data?.capture.status;
			const working = status === "queued" || status === "running";
			return pollInterval(working ? 15_000 : false, query.state);
		},
		retry,
	});
}

/** Toast text for a failed map database action. */
function failure(action: string) {
	return (error: unknown) =>
		toast.error(
			isRouteMissing(error)
				? ROUTES_NOT_LIVE
				: `${action}: ${errorMessage(error)}`
		);
}

/**
 * Every map database action. Each route answers with the whole map
 * (`MapAdminDetail`), which replaces the cached one; the list refreshes for
 * its counts and covers.
 */
export function useMapAdminActions(name: string) {
	const queryClient = useQueryClient();
	const done = (detail: MapAdminDetail) => {
		queryClient.setQueryData(detailKey(name), detail);
		queryClient.invalidateQueries({ queryKey: [...ROOT, "list"] });
	};
	const save = useMutation({
		mutationFn: (body: MapAdminPatchBody) =>
			api.patch<MapAdminDetail>(base(name), body),
		onError: failure("Could not save the details"),
		onSuccess: (detail) => {
			done(detail);
			toast.success("Details saved");
		},
	});
	const shots = useMutation({
		mutationFn: (body: MapShotsPatchBody) =>
			api.patch<MapAdminDetail>(`${base(name)}/shots`, body),
		onError: failure("Could not change the pictures"),
		onSuccess: done,
	});
	const cover = useMutation({
		mutationFn: (shotId: string) =>
			api.put<MapAdminDetail>(`${base(name)}/cover`, { shotId }),
		onError: failure("Could not set the cover"),
		onSuccess: (detail) => {
			done(detail);
			toast.success("Cover set");
		},
	});
	const capture = useMutation({
		mutationFn: () => api.post<MapAdminDetail>(`${base(name)}/capture`),
		onError: failure("Could not start a capture"),
		onSuccess: (detail) => {
			done(detail);
			toast.success("Capture queued. New pictures arrive in the review strip.");
		},
	});
	const resetRatings = useMutation({
		mutationFn: () => api.delete<MapAdminDetail>(`${base(name)}/ratings`),
		onError: failure("Could not reset the ratings"),
		onSuccess: (detail) => {
			done(detail);
			toast.success("Ratings reset");
		},
	});
	// Errors stay in the upload slot (the route's own message), not a toast.
	const upload = useMutation({
		mutationFn: (v: { caption: string; file: File }) => {
			const form = new FormData();
			form.set("file", v.file);
			if (v.caption.trim()) {
				form.set("caption", v.caption.trim());
			}
			return api.post<MapAdminDetail>(`${base(name)}/shots`, form);
		},
		onSuccess: (detail) => {
			done(detail);
			toast.success("Picture added");
		},
	});
	return { capture, cover, resetRatings, save, shots, upload };
}

export type MapAdminActions = ReturnType<typeof useMapAdminActions>;
