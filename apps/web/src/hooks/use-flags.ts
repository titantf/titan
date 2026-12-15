"use client";

import { isMinor } from "@hype/contracts/age";
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import {
	defaultFeatureFlags,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import { useFeatureSwitches } from "./use-feature-switches";
import { useMe } from "./use-me";

export const FLAGS_QUERY_KEY = ["core", "flags"] as const;

/**
 * The registry defaults overlaid with what the API answered: a flag the API
 * does not know yet (older server) keeps its default.
 */
export function withFlagDefaults(
	data: Partial<FeatureFlags> | null | undefined
): FeatureFlags {
	const flags = defaultFeatureFlags();
	for (const key of Object.keys(flags) as (keyof FeatureFlags)[]) {
		const value = data?.[key];
		if (typeof value === "boolean") {
			flags[key] = value;
		}
	}
	return flags;
}

/** What the nav decides an entry's visibility on: flags and env switches. */
export type SiteFlags = FeatureFlags & FeatureSwitches;

/**
 * Feature flags (`GET /api/core/flags`, public and cached 30 s) and the
 * API's env switches (useFeatureSwitches). Until the first answer, and when
 * it fails, every flag has its registry default and every switch is off.
 * For a player who said they are under 18, `arcade` reads off: the casino,
 * crates and arcade are hidden for them like for everyone while it is off.
 */
export function useFlags(): SiteFlags {
	const switches = useFeatureSwitches();
	const { data: me } = useMe();
	const { data } = useQuery({
		queryFn: () => api.get<Partial<FeatureFlags>>("/api/core/flags"),
		queryKey: FLAGS_QUERY_KEY,
		staleTime: 30_000,
	});
	const flags = withFlagDefaults(data);
	if (isMinor(me?.age?.bracket)) {
		flags.arcade = false;
	}
	return { ...flags, ...switches };
}
