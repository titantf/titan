// Missions renamed to mvm_<map>_<difficulty>_<mission> (titantf/titan#1151).
// ./mission-renames.json (written by `bun run game:missions` from
// game/custom/mvm/mission-renames.txt) maps each old popfile name to the new
// one, so a stored old name (a switched-off mission, a stats mission) still
// means its mission. Stored data is never rewritten.
import table from "./mission-renames.json";

/** Old popfile name, lower case, to its name now. */
const NOW = new Map<string, string>();
/** Name now, lower case, to its old names. */
const BEFORE = new Map<string, string[]>();

for (const row of Object.values(table)) {
	for (const cell of row.split("; ")) {
		const [from = "", to = ""] = cell.split(">");
		NOW.set(from.toLowerCase(), to);
		BEFORE.set(to.toLowerCase(), [
			...(BEFORE.get(to.toLowerCase()) ?? []),
			from,
		]);
	}
}

/** A popfile name as it is now: renamed if it is an old name. */
export const missionNow = (name: string): string =>
	NOW.get(name.toLowerCase()) ?? name;

/** Map names, lower case: a map's own name can also be an old mission name. */
const MAPS = new Set(Object.keys(table).map((map) => map.toLowerCase()));

/**
 * A name of a law rule as it is now. The rule means a map or a mission, so the
 * name of a map stays the map.
 */
export const mapRuleNow = (name: string): string =>
	MAPS.has(name.toLowerCase()) ? name : missionNow(name);

/** The names a mission had before (none when it was never renamed). */
export const missionNamesBefore = (name: string): readonly string[] =>
	BEFORE.get(name.toLowerCase()) ?? [];

/**
 * Every popfile name the rows of a mission can be saved with: its name now, the
 * ones before, and none at all for a map's own mission.
 */
export function missionSavedAs(saved: {
	map: string;
	popfile: string;
}): string[] {
	const now = missionNow(saved.popfile || saved.map);
	const names = new Set([saved.popfile, now, ...missionNamesBefore(now)]);
	const map = saved.map.toLowerCase();
	if ([...names].some((name) => name.toLowerCase() === map)) {
		names.add("");
	}
	return [...names];
}

/** Stored popfile names as they are now, each once. */
export function missionsNow(names: readonly string[]): string[] {
	const out = new Map<string, string>();
	for (const name of names) {
		const now = missionNow(name);
		out.set(now.toLowerCase(), out.get(now.toLowerCase()) ?? now);
	}
	return [...out.values()];
}
