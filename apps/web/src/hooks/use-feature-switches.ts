"use client";

import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import {
	isHeldOffHref,
	SWITCHES_OFF,
	switchesFrom,
} from "@hype/contracts/feature-switches";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

export const FEATURE_SWITCHES_QUERY_KEY = [
	"core",
	"flags",
	"switches",
] as const;

/**
 * The API's switches (`GET /api/core/flags/switches`, public and cached
 * 30 s) for client components; server components use getFeatureSwitches
 * (lib/feature-switches.ts). The root layout seeds the first answer
 * (components/providers.tsx), so the server render already has it. Without
 * an answer, and when it fails, every switch is off: nothing links to a
 * feature that may 404.
 */
export function useFeatureSwitches(): FeatureSwitches {
	const { data } = useQuery({
		queryFn: () => switchesFrom((path) => api.get<unknown>(path)),
		queryKey: FEATURE_SWITCHES_QUERY_KEY,
		staleTime: 30_000,
	});
	return data ?? SWITCHES_OFF;
}

/**
 * Whether a link to `href` leads to an open page: false under a section a
 * switch holds off (for example /servers while no game server is registered).
 */
export function useSectionOpen(href: string): boolean {
	return !isHeldOffHref(href, useFeatureSwitches());
}
