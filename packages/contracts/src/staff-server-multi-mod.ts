// Admin > Servers > Server templates: the game modes of the Multi-Mod files
// (game/custom/hub/map-cfg) and which of them staff have in the panel
// (titantf/titan#690).
import type { ConfigContent } from "./staff-server-configs";

/** One game mode of the files, as an import creates it. */
export interface MultiModMode extends ConfigContent {
	/** Lines of the files that a game mode cannot hold, each with its file. */
	leftOut: string[];
}

export interface MultiModItem {
	/** The game mode that has its name or one of its maps; null when none does. */
	existing: { key: string; name: string } | null;
	leftOut: string[];
	mapCount: number;
	matches: string[];
	name: string;
	pluginCount: number;
	settingCount: number;
}

/** GET /configs/multi-mod: what an import would create, and what is there. */
export interface MultiModList {
	items: MultiModItem[];
}

/** POST /configs/multi-mod. */
export interface MultiModImport extends MultiModList {
	/** Names of the game modes this import created. */
	created: string[];
}
