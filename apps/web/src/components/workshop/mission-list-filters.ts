// The mission filters of /workshop in words (titantf/titan#1531). The values
// are those of the list query: `tiers`, `waves` and `rafmod`.
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import type {
	MissionLength,
	MissionRafmodFilter,
	WorkshopType,
} from "@hype/contracts/workshop";

export const LENGTH_OPTIONS: { label: string; value: MissionLength }[] = [
	{ label: "1 to 3 waves", value: "short" },
	{ label: "4 to 6 waves", value: "medium" },
	{ label: "7 waves or more", value: "long" },
];

export const RAFMOD_OPTIONS: { label: string; value: MissionRafmodFilter }[] = [
	{ label: "Works without rafmod", value: "no" },
	{ label: "Needs rafmod", value: "yes" },
];

const labelIn = (
	options: readonly { label: string; value: string }[],
	value: string
): string | undefined => options.find((o) => o.value === value)?.label;

const isTier = (value: string): value is MissionTier =>
	(MISSION_TIERS as readonly string[]).includes(value);

/** What the pill of a picked mission filter reads; undefined for others. */
export function missionFilterLabel(
	key: string,
	value: string
): string | undefined {
	switch (key) {
		case "missionMaps":
			return value;
		case "rafmod":
			return labelIn(RAFMOD_OPTIONS, value);
		case "tiers":
			return isTier(value) ? `${MISSION_TIER_LABELS[value]} missions` : value;
		case "waves":
			return labelIn(LENGTH_OPTIONS, value);
		default:
			return;
	}
}

/**
 * The picked values after a click on `value`. A `single` filter (rafmod) holds
 * one value: the API takes "yes" or "no", not both.
 */
export function toggled(
	current: readonly string[],
	value: string,
	single: boolean
): string[] {
	if (current.includes(value)) {
		return current.filter((v) => v !== value);
	}
	return single ? [value] : [...current, value];
}

/** A type's own filters show until only other types are picked. */
export const showsFiltersOf = (
	picked: readonly string[],
	type: WorkshopType
): boolean => picked.length === 0 || picked.includes(type);
