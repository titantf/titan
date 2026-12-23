// Map stills (titantf/titan#969): every map the backfill covers. The map
// library (new_maps) and map records (maps), the staff map pools, the server
// rotation files (game/server/rotations, MvM missions included) and the
// Hub's UMC map cycle. Workshop ids come from the records, `workshop/<map>.ugc<id>`
// names, `workshop_<id>` names and the cycle's `workshop_<id>` entries.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { MapEntryModel, MapPoolModel, NewMapModel } from "@hype/db";

import { type MapRef, mapRef, rotationMaps, umcMaps } from "./rules";

const ROTATIONS_DIR = "game/server/rotations";
const UMC_CYCLE = "game/custom/hub/umc_mapcycle.txt";

const readText = (path: string) =>
	existsSync(path) ? readFileSync(path, "utf8") : "";

/** The maps of the repo's own lists (rotation files and the UMC cycle). */
export function repoMaps(root: string): {
	refs: MapRef[];
	workshop: Map<string, string>;
} {
	const dir = join(root, ROTATIONS_DIR);
	const rotations = existsSync(dir)
		? readdirSync(dir)
				.filter((file) => file.endsWith(".txt"))
				.flatMap((file) => rotationMaps(readText(join(dir, file))))
		: [];
	const umc = umcMaps(readText(join(root, UMC_CYCLE)));
	return { refs: [...rotations, ...umc.live], workshop: umc.workshop };
}

/** Every map, once, sorted by name, with the Workshop id any list knows. */
export async function loadTargets(root: string): Promise<MapRef[]> {
	const [library, entries, pools] = await Promise.all([
		NewMapModel.distinct("map"),
		MapEntryModel.find({}, { name: 1, workshopId: 1 }).lean<
			{ name: string; workshopId?: string | null }[]
		>(),
		MapPoolModel.distinct("maps.map"),
	]);
	const repo = repoMaps(root);
	const byName = new Map<string, string | null>();
	const add = (ref: MapRef | null) => {
		if (ref) {
			byName.set(ref.name, ref.workshopId ?? byName.get(ref.name) ?? null);
		}
	};
	for (const name of [...library, ...pools]) {
		add(typeof name === "string" ? mapRef(name) : null);
	}
	for (const entry of entries) {
		const ref = mapRef(entry.name);
		add(
			ref && {
				...ref,
				workshopId: entry.workshopId?.trim() || ref.workshopId,
			}
		);
	}
	for (const ref of repo.refs) {
		add(ref);
	}
	return [...byName.entries()]
		.map(([name, workshopId]) => ({
			name,
			workshopId: workshopId ?? repo.workshop.get(name) ?? null,
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}
