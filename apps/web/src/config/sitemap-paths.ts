import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { isHeldOffHref } from "@hype/contracts/feature-switches";
import type { FeatureFlags } from "@hype/contracts/flag-registry";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { internalItems, navGroups } from "./nav";

/**
 * Public section pages from the nav, for the sitemap (detail pages are
 * discovered via links), less any section the API holds off.
 */
export function sitemapPaths(
	switches: FeatureSwitches,
	flags: FeatureFlags = defaultFeatureFlags()
): string[] {
	const paths = new Set<string>();
	for (const group of navGroups) {
		for (const item of internalItems(group.items)) {
			if (item.auth || item.minRole || (item.flag && !flags[item.flag])) {
				continue;
			}
			paths.add(item.href);
			for (const child of item.children ?? []) {
				if (!(child.auth || child.minRole)) {
					paths.add(child.href);
				}
			}
		}
	}
	return [...paths].filter((path) => !isHeldOffHref(path, switches));
}
