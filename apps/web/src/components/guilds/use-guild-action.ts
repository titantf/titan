"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId } from "react";

import { errorMessage } from "@/lib/api-client";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

/**
 * One guild mutation: run `fn`, toast `success`, refresh the server page
 * (the guild page and the list are server-rendered) and the cached
 * `/api/guilds/me` and marks (an answered invite waits no more). Errors show the API's own message (it says why: rank,
 * cap, already in a guild).
 */
export function useGuildAction<V = void>(
	fn: (vars: V) => Promise<unknown>,
	{
		onDone,
		running,
		success,
	}: {
		onDone?: (vars: V) => void;
		/** Said while it runs, when what was pressed is gone by then (#1533). */
		running?: string;
		success?: string | ((vars: V) => string);
	} = {}
) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const id = useId();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: fn,
		onError: (error) => {
			toast.error(errorMessage(error, "Something went wrong. Try again."));
			// Refused because of a change the page has not seen yet.
			queryClient.invalidateQueries({ queryKey: ["guilds"] });
			router.refresh();
		},
		onMutate: () => {
			if (running) {
				toast.loading(running, { id });
			}
		},
		onSettled: () => {
			if (running) {
				toast.dismiss(id);
			}
		},
		onSuccess: (_data, vars) => {
			const text = typeof success === "function" ? success(vars) : success;
			if (text) {
				toast.success(text);
			}
			queryClient.invalidateQueries({ queryKey: ["guilds"] });
			queryClient.invalidateQueries({ queryKey: NEWS_KEY });
			onDone?.(vars);
			router.refresh();
		},
	});
}
