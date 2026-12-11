"use client";

import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import type { FeatureFlags } from "@hype/contracts/flag-registry";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import { useFeatureSwitches } from "./use-feature-switches";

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
 */
export function useFlags(): SiteFlags {
	const switches = useFeatureSwitches();
	const { data } = useQuery({
		queryFn: () => api.get<Partial<FeatureFlags>>("/api/core/flags"),
		queryKey: FLAGS_QUERY_KEY,
		staleTime: 30_000,
	});
	return { ...withFlagDefaults(data), ...switches };
}
