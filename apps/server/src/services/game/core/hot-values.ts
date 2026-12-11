// Hot values (ARCHITECTURE.md §7.2, §12): small changed values a handler
// reports by dot path, delivered flat (strings) in the batch response, and
// the sections a commit changed only through them.
import type { SectionName } from "@hype/game-contract";
import { matchesPathPattern, SNAPSHOT_SECTIONS } from "@hype/game-contract";

import type { HotValue } from "./types";

/** A hot or snapshot value as the plugin reads it (booleans as "1" / "0"). */
export const flatValue = (v: HotValue): string => {
	if (typeof v === "boolean") {
		return v ? "1" : "0";
	}
	return String(v);
};

const ALL_HOT_PATHS: readonly string[] = Object.values(
	SNAPSHOT_SECTIONS
).flatMap((s) => s.hotPaths as readonly string[]);

/** Whether `path` matches a hot path some snapshot section registered. */
export const isHotPath = (path: string): boolean =>
	matchesPathPattern(path, ALL_HOT_PATHS);

/**
 * Sections a commit changed only through hot values (§7.2): the hot path's
 * first segment names its section; touched sections are announced by rev.
 */
export function hotOnlySections(state: {
	hot: ReadonlyMap<string, Record<string, string>>;
	touched: ReadonlyMap<string, ReadonlySet<SectionName>>;
}): { sections: string[]; steamId: string }[] {
	const out: { sections: string[]; steamId: string }[] = [];
	for (const [steamId, values] of state.hot) {
		const touched = state.touched.get(steamId);
		const sections = new Set<string>();
		for (const path of Object.keys(values)) {
			const section = path.split(".")[0] ?? "";
			if (section && !touched?.has(section as SectionName)) {
				sections.add(section);
			}
		}
		if (sections.size > 0) {
			out.push({ sections: [...sections].sort(), steamId });
		}
	}
	return out;
}
