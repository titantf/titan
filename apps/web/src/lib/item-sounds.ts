// Where a sound item's real file is. The game plays
// `Titan2.1/Content/Items/<folder>/<name>.mp3` (staff-item-kinds.ts, one
// folder per sound kind); FastDL keeps it bzip2-packed, and the site's
// /item-sounds route (app/item-sounds) unpacks it for the browser.
import {
	ITEM_FUNCTION_FORMATS,
	ITEM_KINDS,
} from "@hype/contracts/staff-item-kinds";

/** FastDL root of the game content (docs/ops/fastdl.md). */
export const FASTDL_BASE = "https://zeus.titan.tf/tf";

/** The sound folder of each item type that plays a sound. */
const FOLDER_BY_TYPE = new Map<string, number>(
	ITEM_KINDS.flatMap((kind) =>
		kind.soundDir === undefined
			? []
			: kind.types.map((type) => [type, kind.soundDir] as [string, number])
	)
);

/** Every sound folder an item can use (the route serves only these). */
export const ITEM_SOUND_FOLDERS: ReadonlySet<number> = new Set(
	FOLDER_BY_TYPE.values()
);

const SOUND_NAME = ITEM_FUNCTION_FORMATS.sound as RegExp;
const SOUND_WITH_LOOP = ITEM_FUNCTION_FORMATS.soundSeconds as RegExp;

export interface ItemSound {
	folder: number;
	/** How long one loop lasts (Dispenser Themes), else null. */
	loopSeconds: number | null;
	name: string;
	/** Same-origin URL of the unpacked .mp3. */
	url: string;
}

/** Whether a file name is one an item sound may have. */
export const isItemSoundName = (name: string): boolean => SOUND_NAME.test(name);

/** The sound file of an item, or null when the item plays no sound. */
export function itemSound(
	type: string | null | undefined,
	fn: string | null | undefined
): ItemSound | null {
	const folder = type ? FOLDER_BY_TYPE.get(type.trim()) : undefined;
	const value = (fn ?? "").trim();
	if (folder === undefined || !value) {
		return null;
	}
	let name = value;
	let loopSeconds: number | null = null;
	const looped = SOUND_WITH_LOOP.exec(value);
	if (looped) {
		name = looped[1] ?? "";
		loopSeconds = Number(looped[2]) || null;
	}
	if (!isItemSoundName(name)) {
		return null;
	}
	return {
		folder,
		loopSeconds,
		name,
		url: `/item-sounds/${folder}/${name}.mp3`,
	};
}

/** The packed file on FastDL. */
export const fastDlSoundUrl = (folder: number, name: string): string =>
	`${FASTDL_BASE}/sound/Titan2.1/Content/Items/${folder}/${name}.mp3.bz2`;
