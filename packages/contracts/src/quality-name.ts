// An item's rarity and its name in one line: "Rare Party Hat". Some names say
// their rarity themselves ("Divine Chemistry Set: Fire Trail"), so it is not
// put before those a second time. No zod here: client bundles import this file.
import { plainText } from "./colour-codes";

/** The rarity to put before `name`: "" when the name starts with it. */
export const qualityBefore = (
	quality: string | null | undefined,
	name: string
): string =>
	quality && !plainText(name).startsWith(`${quality} `) ? quality : "";

/** "Rare Party Hat", "Divine Chemistry Set: Fire Trail". */
export const qualityName = (
	quality: string | null | undefined,
	name: string
): string => [qualityBefore(quality, name), name].filter(Boolean).join(" ");
