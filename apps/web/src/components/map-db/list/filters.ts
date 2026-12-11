import type { MapMode, MapModeCount } from "@hype/contracts/maps";

import { countLabel, formatNumber } from "@/lib/format";

import { MODE_LABEL } from "../mode-meta";

/**
 * The line above the wall: "214 maps", "30 King of the Hill maps",
 * "3 maps match “bad”", "1 Payload map matches “up”".
 */
export function resultsLabel(
	total: number,
	{ mode, q }: { mode: MapMode | null; q: string }
): string {
	const noun = total === 1 ? "map" : "maps";
	const subject = mode
		? `${formatNumber(total)} ${MODE_LABEL[mode]} ${noun}`
		: countLabel(total, "map");
	if (!q) {
		return subject;
	}
	return `${subject} ${total === 1 ? "matches" : "match"} “${q}”`;
}

/**
 * The chips to show: modes with maps, most maps first (then by name), and
 * the picked mode even when the search left it empty, so it can be cleared.
 * `other` always goes last.
 */
export function chipModes(
	counts: readonly MapModeCount[],
	active: MapMode | null
): MapModeCount[] {
	const list = counts.filter((c) => c.count > 0);
	if (active && !list.some((c) => c.mode === active)) {
		list.push({ count: 0, mode: active });
	}
	return list.sort(
		(a, b) =>
			Number(a.mode === "other") - Number(b.mode === "other") ||
			b.count - a.count ||
			MODE_LABEL[a.mode].localeCompare(MODE_LABEL[b.mode], "en")
	);
}

/** All maps matching `q`, whatever their mode: the "All" chip's count. */
export function countAll(counts: readonly MapModeCount[]): number {
	return counts.reduce((sum, c) => sum + c.count, 0);
}
