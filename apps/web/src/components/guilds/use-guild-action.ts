"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/**
 * One guild mutation: run `fn`, toast `success`, refresh the server page
 * (the guild page and the list are server-rendered) and the cached
 * `/api/guilds/me`. Errors show the API's own message (it says why: rank,
 * cap, already in a guild).
 */
export function useGuildAction<V = void>(
	fn: (vars: V) => Promise<unknown>,
	{
		onDone,
		success,
	}: {
		onDone?: (vars: V) => void;
		success?: string | ((vars: V) => string);
	} = {}
) {
	const router = useRouter();
	const queryClient = useQueryClient();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: fn,
		onError: (error) => {
			toast.error(errorMessage(error, "Something went wrong. Try again."));
			router.refresh();
		},
		onSuccess: (_data, vars) => {
			const text = typeof success === "function" ? success(vars) : success;
			if (text) {
				toast.success(text);
			}
			queryClient.invalidateQueries({ queryKey: ["guilds"] });
			onDone?.(vars);
			router.refresh();
		},
	});
}
