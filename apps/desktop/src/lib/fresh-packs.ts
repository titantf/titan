// Which packs are downloaded again from scratch once the old Titan 2 DLC is out
// of tf/custom (components/legacy-dlc.tsx). Pure, unit tested.
import { isMod } from "./mods";
import { isPicturesPack } from "./pack-target";
import type { PackView } from "./types";

/** What the old DLC had: its files and its maps are these two packs now. */
const FROM_THE_DLC: ReadonlySet<string> = new Set(["core", "maps-titan"]);

/**
 * The packs that take the old DLC's place and the Titan packs the player has.
 * All packs together are over 30 GB: the others stay the player's own choice on
 * Downloads, as do the pictures, which never go into TF2.
 */
export const freshPacks = (packs: readonly PackView[]): PackView[] =>
	packs.filter(
		(pack) =>
			pack.remote !== null &&
			pack.status !== "disabled" &&
			(pack.local !== null || FROM_THE_DLC.has(pack.key)) &&
			!isMod(pack.key) &&
			!isPicturesPack(pack)
	);
