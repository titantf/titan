"use client";

import { useNow } from "@/hooks/use-now";

/**
 * Whole seconds since a server answer arrived, ticking every second. Server
 * countdowns subtract it for display only; the server decides on refetch.
 */
export function useSecondsSince(since: number): number {
	return Math.max(0, Math.floor((useNow() - since) / 1000));
}

/** A server countdown minus the seconds since it arrived (null stays null). */
export const countdown = (seconds: number | null, elapsed: number) =>
	seconds === null ? null : Math.max(0, seconds - elapsed);
