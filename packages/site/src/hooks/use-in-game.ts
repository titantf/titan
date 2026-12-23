"use client";

import { QueryClientContext } from "@tanstack/react-query";
import { useContext } from "react";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";

/**
 * True while the player is signed in from the game (`Me.inGame`, #1561): a
 * sign-in button then reads "Continue with Steam". Reads what the root layout
 * seeded, without a request of its own, and is false outside the site's
 * providers (status pages, tests), so any sign-in button can use it.
 */
export function useInGame(): boolean {
	const queryClient = useContext(QueryClientContext);
	return queryClient?.getQueryData<Me | null>(ME_QUERY_KEY)?.inGame === true;
}
