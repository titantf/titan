// Sound items the game plays from TF2's own files. Valve's files are not on
// FastDL, so the site has nothing to play for them (#639, #1448).
import { ITEM_KINDS } from "./staff-item-kinds";

/**
 * "<sound folder>/<item function>" of each. Bonus Ducks plays Merasmus's duck
 * hunt lines, and the first Upgrade Station Music plays TF2's own unused track.
 */
const STOCK_SOUNDS: ReadonlySet<string> = new Set([
	"6/82",
	"81/tf_music_upgrade_machine",
]);

/** Whether the item's sound is a stock TF2 sound the site cannot play. */
export const isStockSound = (folder: number, fn: string): boolean =>
	STOCK_SOUNDS.has(`${folder}/${fn}`);

/** The function of an item that plays a stock TF2 sound, else null. */
export function stockSoundFunction(item: {
	function?: string | null;
	type?: string | null;
}): string | null {
	const type = item.type?.trim();
	const fn = item.function?.trim();
	if (!(type && fn)) {
		return null;
	}
	const folder = ITEM_KINDS.find((kind) => kind.types.includes(type))?.soundDir;
	// A looping track is "<sound>,<seconds>".
	const name = fn.split(",")[0] ?? "";
	return folder !== undefined && isStockSound(folder, name) ? fn : null;
}
