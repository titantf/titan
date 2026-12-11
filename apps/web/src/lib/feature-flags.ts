// Feature flags for server components and the sitemap (`GET /api/core/flags`,
// public). Client components read the same endpoint through
// hooks/use-flags.ts. A failed read gives the registry defaults, so a feature
// that ships switched off (default false) stays hidden when the API is down.
import type { FeatureFlags } from "@hype/contracts/flag-registry";
import {
	defaultFeatureFlags,
	overlayFeatureFlags,
} from "@hype/contracts/flag-registry";
import { cache } from "react";

import { apiGetPublic } from "./api";

/** Seconds a flag answer is reused through Next's data cache. */
const FLAGS_REVALIDATE_S = 15;

/** The flags as the API answers them now, registry defaults on a failed read. */
export const getFeatureFlags = cache(async (): Promise<FeatureFlags> => {
	try {
		return overlayFeatureFlags(
			await apiGetPublic<unknown>(
				"/api/core/flags",
				{},
				{ revalidate: FLAGS_REVALIDATE_S }
			)
		);
	} catch {
		return defaultFeatureFlags();
	}
});
