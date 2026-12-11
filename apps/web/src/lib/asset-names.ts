// Every asset file the web app names in its own code (not through an index):
// the stage's class files and indexes under /assets/tf, the Climb's props and
// maps, the lobby's stock class models and the test conversion's looks under
// /assets/tf2. asset-names.test.ts holds them against the asset tool's served
// manifest (tools/tf-assets/served-manifest.json), so a renamed or missing
// file fails a test before it fails a page; scripts/check-assets.ts requests
// them, and everything the indexes name, from a live origin.
import { ZONES } from "@hype/contracts/climb-engine";
import {
	classFiles,
	DEFAULT_ASSET_BASE,
	indexFiles,
	itemModelUrl,
	TF_CLASSES,
} from "@hype/tf-stage";

import { CLIMB_MODELS } from "@/components/arcade/climb/models";
import { lobbyModels } from "@/components/servers/lobby/lobby-look";
import type { WornModels } from "@/components/worn-look/look";
import {
	SAMPLE_EFFECTS,
	sampleLook,
	samplePose,
} from "@/components/worn-look/sample-looks";

const TEAMS = ["red", "blu"] as const;

/** The model files, and the effect files, of a worn look. */
function lookFiles(look: WornModels): string[] {
	const files = [look.player, ...look.items.map((item) => item.url)];
	if (look.effect) {
		files.push(`${look.effect.base}fx/${look.effect.id}.json`);
	}
	return files;
}

export interface NamedAssets {
	/** Asset URL paths ("/assets/tf/classes/soldier.glb"). */
	files: string[];
	/** Map ids the maps index must list. */
	maps: string[];
}

export function namedAssets(): NamedAssets {
	const base = DEFAULT_ASSET_BASE;
	const looks: WornModels[] = TF_CLASSES.flatMap((tfClass) =>
		TEAMS.flatMap((team) => {
			const lobby = lobbyModels({ class: tfClass, items: [], team });
			return [
				...(lobby ? [lobby] : []),
				sampleLook(tfClass, team),
				...SAMPLE_EFFECTS.map((effect) =>
					sampleLook(tfClass, team, true, effect.id)
				),
			];
		})
	);
	looks.push(...TEAMS.map((team) => samplePose(team, "idle")));
	const files = new Set<string>([
		...TF_CLASSES.flatMap((cls) => classFiles(base, cls)),
		...indexFiles(base),
		...CLIMB_MODELS.map((model) => itemModelUrl(base, model)),
		...looks.flatMap(lookFiles),
	]);
	return {
		files: [...files].sort(),
		maps: [...new Set(ZONES.map((zone) => zone.map))].sort(),
	};
}
