// The card of the map of the week (titantf/titan#377, #3176): the picked map
// may be updated on our servers during its week.
import { type MapSummary, mapSummarySchema } from "@hype/contracts/maps";
import { splitMapVersion } from "@hype/contracts/maps-versions";

import type { MapCardGroup } from "../../maps/list";
import type { MapFamily } from "../../maps/versions";

/** A picked version that counts as it is, not as the current one. */
const keepsOwn = ({ map, state }: MapFamily[number]): boolean =>
	state === "newer" || (state === "old" && map.rotationServers > 0);

/**
 * The version that counts for a map somebody wrote down as `name`, by the rule
 * of `weekCard`. A version the site no longer knows counts as the current one;
 * null when it knows none.
 */
export function weekVersion(
	families: readonly MapFamily[],
	name: string
): string | null {
	const wanted = name.toLowerCase();
	const { base } = splitMapVersion(name);
	const family = families.find(
		([current]) => current && splitMapVersion(current.map.name).base === base
	);
	const picked = family?.find(({ map }) => map.name.toLowerCase() === wanted);
	const counts = picked && keepsOwn(picked) ? picked : family?.[0];
	return counts?.map.name ?? null;
}

/**
 * The card of the map picked as `name`: its current version, with the numbers
 * of all versions as in the list. An old version our servers still have in
 * rotation, and a newer one they do not have yet, keep their own card: that is
 * the version somebody picked.
 */
export function weekCard(
	groups: readonly Pick<MapCardGroup, "family" | "item">[],
	name: string
): MapSummary | null {
	const wanted = name.toLowerCase();
	for (const { family, item } of groups) {
		const picked = family.find(({ map }) => map.name.toLowerCase() === wanted);
		if (picked) {
			return keepsOwn(picked) ? picked.map : mapSummarySchema.parse(item);
		}
	}
	return null;
}
