"use client";

import { serverAhead } from "@/lib/server-clock";

import { useNow } from "./use-now";

/**
 * `useNow` by titan.tf's clock, for a time that the server set: a place that is
 * kept, a wait. Right on a PC whose own clock is not.
 */
export function useServerNow(intervalMs = 1000): number {
	return useNow(intervalMs) + serverAhead();
}
