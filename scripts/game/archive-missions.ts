/**
 * The missions only the game servers have (titantf/titan#1488). Their files
 * are in tf/custom/titan-mvm-archive, not in this repo, so their names, maps
 * and wave counts are listed in game/custom/mvm/missions-archive.txt.
 * `bun run game:missions` writes the list the mission pools read from it.
 */
import type { PoolMission } from "../../packages/contracts/src/staff-map-pools";
import { byTierThenLabel, describePopfile } from "./gen-missions";

export const ARCHIVE_PATH = "game/custom/mvm/missions-archive.txt";
export const ARCHIVE_JSON_PATH =
	"apps/server/src/services/servers/mission-pools/missions-archive.json";

const NEWLINE = /\r?\n/u;
const SPACES = /\s+/u;

/**
 * Lower-case map name to its archive missions, easiest first. A mission the
 * repo has too, or a pulled one, is left out.
 */
export function buildArchive(
	text: string,
	repo: ReadonlyMap<string, readonly PoolMission[]>,
	pulled: ReadonlySet<string>
): Map<string, PoolMission[]> {
	const skip = new Set(pulled);
	for (const list of repo.values()) {
		for (const { name } of list) {
			skip.add(name.toLowerCase());
		}
	}
	const out = new Map<string, PoolMission[]>();
	for (const line of text.split(NEWLINE)) {
		if (!line.trim() || line.startsWith("//")) {
			continue;
		}
		const [name = "", map = "", waves = ""] = line.trim().split(SPACES);
		if (!name.toLowerCase().startsWith(`${map}_`)) {
			throw new Error(`${ARCHIVE_PATH}: ${name} is not a mission of ${map}`);
		}
		if (skip.has(name.toLowerCase())) {
			continue;
		}
		skip.add(name.toLowerCase());
		out.set(map, [
			...(out.get(map) ?? []),
			{ ...describePopfile(map, name), name, waves: Number(waves) },
		]);
	}
	for (const list of out.values()) {
		list.sort(byTierThenLabel);
	}
	return out;
}
