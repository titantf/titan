// Louder sounds (#2811): eleven Battle Cries and a Medic Call whose file is far
// quieter than the others, so nobody heard them in a fight. FastDL never
// replaces a file, so each has a louder copy under a new name (release
// content-20261227-louder-sounds, game/custom/louder-sounds/CREDITS.md), and
// its items move over once the copy answers on FastDL.
//
// The same way for three sounds that players had as a 48 kHz file, which the
// game does not play right (#5037): their 44.1 kHz copy has a new name
// (release content-20261229-sounds-44k, game/custom/sounds-44k/CREDITS.md).
import { StoreItemModel } from "@hype/db";

import { type Fetcher, onFastDl, type SoundFile } from "./meme-sounds";
import { invalidateItemCaches } from "./staff-items/audit";

/** A louder copy has the name of the quiet file with this behind it. */
const LOUDER_SUFFIX = "_loud";

const louder = (type: SoundFile["type"], from: string) => ({
	from,
	function: `${from}${LOUDER_SUFFIX}`,
	type,
});

/** The quiet file (`from`) and its louder copy (`function`). */
export const LOUDER_SOUNDS = [
	...[
		"83",
		"744",
		"745",
		"747",
		"821",
		"822",
		"1795",
		"1894",
		"1906",
		"1907",
		"2084",
	].map((from) => louder("Battle Call", from)),
	louder("Medic Cry", "1406"),
];

const at44k = (type: SoundFile["type"], from: string) => ({
	from,
	function: `${from}_44k`,
	type,
});

/** The 48 kHz file (`from`) and its 44.1 kHz copy (`function`). */
export const SOUNDS_44K = [
	at44k("Battle Call", "2741"),
	at44k("Ubercharge Reaction", "1418"),
	at44k("Ubercharge Reaction", "1887"),
];

const BETTER_SOUNDS = [...LOUDER_SOUNDS, ...SOUNDS_44K];

/**
 * Points the items on an old file at its better copy, once FastDL has that.
 * Only an item still on the old file changes, so a staff edit stays; to go
 * back, take the suffix off again. The write moves updatedAt (the shop
 * catalog revision), so the game servers fetch the new name. Once all are
 * done, a run is a single read. Returns how many items changed.
 */
export async function moveToLouderSounds(
	fetcher: Fetcher = fetch
): Promise<number> {
	const rows = await StoreItemModel.find(
		{ function: { $in: BETTER_SOUNDS.map((s) => s.from) } },
		{ function: 1, type: 1 }
	).lean();
	const waiting = BETTER_SOUNDS.filter((s) =>
		rows.some((r) => r.function === s.from && r.type === s.type)
	);
	let changed = 0;
	for (const sound of await onFastDl(waiting, fetcher)) {
		// biome-ignore lint/performance/noAwaitInLoops: fifteen rows, once
		const { modifiedCount } = await StoreItemModel.updateMany(
			{ function: sound.from, type: sound.type },
			{ $set: { function: sound.function } }
		);
		changed += modifiedCount;
	}
	if (changed > 0) {
		invalidateItemCaches();
	}
	return changed;
}
