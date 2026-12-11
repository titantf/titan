"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

/**
 * A workshop vote or submission page's data: seeded from the server render,
 * keyed per signed-in user (the payload holds their own vote or rating) and
 * fetched with `view: 0`. `refresh` refetches it for every user after a change.
 */
export function useWorkshopDetail<T extends object>({
	id,
	initial,
	kind,
	path,
}: {
	id: string;
	initial: T;
	kind: "submission" | "vote";
	path: string;
}) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<T>(path, { view: 0 }),
		queryKey: ["workshop", kind, id, me?.user.id ?? null],
	});
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: ["workshop", kind, id] });
	// `initialData` keeps `data` set; for a generic T, TanStack's types cannot
	// see that, so the fallback (never taken) only narrows the type.
	return { detail: data ?? initial, refresh };
}
