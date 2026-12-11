"use client";

import type {
	SantaEntryInput,
	SantaGiftInput,
	SantaState,
} from "@hype/contracts/secret-santa";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api } from "@/lib/api-client";
import { ECONOMY_QUERY_KEYS, livePoll } from "@/lib/query-policy";

export const SANTA_KEY = ["secret-santa"] as const;
export const SANTA_STATE_KEY = [...SANTA_KEY, "state"] as const;
const BASE = "/api/secret-santa";

/** The page state, refreshed every minute (stage changes arrive by themselves). */
export function useSantaState(initial: SantaState | null) {
	return useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<SantaState>(`${BASE}/state`),
		queryKey: SANTA_STATE_KEY,
		refetchInterval: livePoll(60_000),
		retry: false,
	});
}

/**
 * Every player action answers with the new page state. Actions that move
 * items also refresh the inventory and the list of giftable copies.
 */
export function useSantaActions() {
	const client = useQueryClient();
	const apply = (state: SantaState) => {
		client.setQueryData(SANTA_STATE_KEY, state);
	};
	const moved = (state: SantaState) => {
		apply(state);
		client.invalidateQueries({ queryKey: [...SANTA_KEY, "giftable"] });
		for (const queryKey of ECONOMY_QUERY_KEYS) {
			client.invalidateQueries({ queryKey });
		}
	};
	return {
		confirm: useMutation({
			mutationFn: () => api.post<SantaState>(`${BASE}/entry/confirm`),
			onSuccess: apply,
		}),
		leave: useMutation({
			mutationFn: () => api.delete<SantaState>(`${BASE}/entry`),
			onSuccess: apply,
		}),
		open: useMutation({
			mutationFn: () => api.post<SantaState>(`${BASE}/parcel/open`),
			onSuccess: moved,
		}),
		save: useMutation({
			mutationFn: (input: SantaEntryInput) =>
				api.put<SantaState>(`${BASE}/entry`, input),
			onSuccess: apply,
		}),
		unwrap: useMutation({
			mutationFn: () => api.delete<SantaState>(`${BASE}/gift`),
			onSuccess: moved,
		}),
		wrap: useMutation({
			mutationFn: (input: SantaGiftInput) =>
				api.put<SantaState>(`${BASE}/gift`, input),
			onSuccess: moved,
		}),
	};
}
export type SantaActions = ReturnType<typeof useSantaActions>;

/**
 * "Now" for countdowns: starts at the server's time (so the first render
 * matches the server's HTML and does not depend on the device clock) and
 * ticks every second.
 */
export function useServerNow(serverNowIso: string): number {
	const [now, setNow] = useState(() => Date.parse(serverNowIso));
	useEffect(() => {
		const offset = Date.parse(serverNowIso) - Date.now();
		const tick = () => setNow(Date.now() + offset);
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [serverNowIso]);
	return now;
}
