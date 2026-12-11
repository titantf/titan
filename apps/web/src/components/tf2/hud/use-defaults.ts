"use client";

// TF2's default placement of every panel, read once from the server and
// kept for the visit: it only changes with a TF2 patch.

import { ApiError } from "@hype/contracts/http-client";
import { useQuery } from "@tanstack/react-query";

import { fetchDefaults, HudVersionError } from "@/lib/tf2/hud/api";

const HOUR_MS = 60 * 60 * 1000;

export function useHudDefaults() {
	return useQuery({
		gcTime: Number.POSITIVE_INFINITY,
		queryFn: ({ signal }) => fetchDefaults(signal),
		queryKey: ["tf2", "hud", "defaults"],
		// A version mismatch or a server without TF2's files does not mend itself.
		retry: (count, error) =>
			!(error instanceof HudVersionError || isOff(error)) && count < 2,
		staleTime: HOUR_MS,
	});
}

/** The server has no HUD builder (its TF2 files are missing). */
export function isOff(error: unknown): boolean {
	return (
		error instanceof ApiError && (error.status === 404 || error.status === 503)
	);
}

/** What the page says when the defaults could not be read. */
export function defaultsError(error: unknown): string {
	if (error instanceof HudVersionError) {
		return error.message;
	}
	if (isOff(error)) {
		return "This server has no copy of TF2's HUD files, so it cannot build HUDs.";
	}
	return "TF2's HUD could not be read. Check your connection and try again.";
}
