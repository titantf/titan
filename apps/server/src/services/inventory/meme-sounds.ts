// Meme sounds (#1267, #1341): Medic Calls and Battle Cries made from the
// well-known viral meme clips, sources in game/custom/meme-sounds/CREDITS.md.
// The files live on FastDL (release content-20261222-meme-sounds-v2), never in
// git; the game adds them to the downloads table (titan-effects voice.sp) and
// the site plays them through /item-sounds like every other sound item. The
// ensure job adds an item to the catalog only once its file answers on FastDL,
// so nothing goes on sale that cannot be heard. The music items of
// music-items.ts (#305) use the same check.
import { itemSearchName, mongoose, StoreItemModel } from "@hype/db";

import { ensureReleasedItems, type ReleasedItemDef } from "./released-items";
import { invalidateItemCaches } from "./staff-items/audit";

/** A released sound item: the stored type keeps the legacy name (#846). */
export interface SoundItemDef extends Omit<ReleasedItemDef, "type"> {
	type:
		| "Battle Call"
		| "Dispenser Theme"
		| "Medic Cry"
		| "Spawn Music"
		| "Ubercharge Reaction"
		| "Upgrade Station Music";
}

/**
 * Legacy ids 4040-4049 and 4056-4059, clear of the cards, the consumables and
 * the music items (4050 on).
 */
export const MEME_SOUND_FIRST_ID = 4040;

const MEDIC_DESCRIPTION = "Replaces your MEDIC! voice line with";
const BATTLE_DESCRIPTION = "Replaces your Battle Cry voice lines with";

const medicCall = (
	offset: number,
	name: string,
	fn: string,
	what: string
): SoundItemDef => ({
	description: `${MEDIC_DESCRIPTION} ${what}`,
	function: fn,
	image: "images/items/medic_call.png",
	legacyId: MEME_SOUND_FIRST_ID + offset,
	name: `Medic Call: ${name}`,
	price: 2999,
	quality: "Uncommon",
	type: "Medic Cry",
});

const battleCry = (
	offset: number,
	name: string,
	fn: string,
	what: string
): SoundItemDef => ({
	description: `${BATTLE_DESCRIPTION} ${what}`,
	function: fn,
	image: "images/items/battle_cry.png",
	legacyId: MEME_SOUND_FIRST_ID + offset,
	name: `Battle Cry: ${name}`,
	price: 2499,
	quality: "Uncommon",
	type: "Battle Call",
});

export const MEME_SOUND_ITEMS: SoundItemDef[] = [
	medicCall(0, "Huh Cat", "meme_huh_cat", 'the viral "Huh?" cat.'),
	medicCall(1, "Roblox Oof", "meme_roblox_oof", "the old Roblox death sound."),
	medicCall(2, "Bruh", "meme_bruh_classic", 'the "Bruh" meme sound.'),
	battleCry(3, "MLG Air Horn", "meme_mlg_airhorn", "the MLG air horn."),
	battleCry(4, "Yeet", "meme_yeet_vine", 'the "Yeet!" Vine.'),
	battleCry(5, "Bonk", "meme_cheems_bonk", 'the Cheems "bonk".'),
	medicCall(6, "Vine Boom", "meme_vine_boom", "the Vine boom."),
	medicCall(
		7,
		"Emotional Damage",
		"meme_emotional_damage",
		'Steven He\'s "Emotional damage!".'
	),
	medicCall(
		8,
		"Emergency Meeting",
		"meme_emergency_meeting",
		"the Among Us emergency meeting alarm."
	),
	battleCry(9, "Metal Pipe", "meme_metal_pipe", "the falling metal pipe."),
	battleCry(16, "FBI Open Up", "meme_fbi_open_up", '"FBI, open up!".'),
	battleCry(17, "Taco Bell Bong", "meme_taco_bell", "the Taco Bell bong."),
	battleCry(
		18,
		"Fart with Reverb",
		"meme_fart_reverb",
		"the fart with reverb."
	),
	battleCry(19, "Anime Wow", "meme_anime_wow", 'the anime "Wow".'),
];

/**
 * The generic clips the first six items played (#1267), replaced by the real
 * memes in #1341. Only items still on one of these are rewritten, so a staff
 * edit is never undone.
 */
export const REPLACED_MEME_FUNCTIONS: readonly string[] = [
	"meme_huh",
	"meme_oof",
	"meme_bruh",
	"meme_airhorn",
	"meme_yeet",
	"meme_bonk",
];

export const MEME_SOUND_MIGRATION = "meme-sounds-1341";

const FASTDL_BASE = "https://zeus.titan.tf/tf";
/** FastDL lets through requests from the site's pages (app/item-sounds/serve.ts). */
const SITE_REFERER = "https://titan.tf/";
const CHECK_TIMEOUT_MS = 10_000;

/** The sound folder of each stored type (staff-item-kinds.ts soundDir). */
const SOUND_DIR: Record<SoundItemDef["type"], number> = {
	"Battle Call": 6,
	"Dispenser Theme": 22,
	"Medic Cry": 7,
	"Spawn Music": 78,
	"Ubercharge Reaction": 9,
	"Upgrade Station Music": 81,
};

/** What names the sound file of an item. */
export type SoundFile = Pick<SoundItemDef, "function" | "type">;

/** The bzip2-packed file of a sound item on FastDL (minus ",<seconds>"). */
export const fastDlUrl = (item: SoundFile): string =>
	`${FASTDL_BASE}/sound/Titan2.1/Content/Items/${SOUND_DIR[item.type]}/${item.function.split(",")[0]}.mp3.bz2`;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** The items whose sound file is on FastDL; a failed check counts as missing. */
export async function onFastDl<T extends SoundFile>(
	items: readonly T[],
	fetcher: Fetcher = fetch
): Promise<T[]> {
	const found = await Promise.all(
		items.map(async (item) => {
			try {
				const res = await fetcher(fastDlUrl(item), {
					headers: { Referer: SITE_REFERER },
					method: "HEAD",
					signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
				});
				return res.ok;
			} catch {
				return false;
			}
		})
	);
	return items.filter((_, i) => found[i]);
}

/**
 * Adds the sound items the catalog is missing, once their files are on
 * FastDL. Reads the catalog first, so FastDL is asked only about missing
 * items (nothing at all once all are in). Returns how many were added.
 */
export async function ensureSoundItems(
	items: readonly SoundItemDef[],
	fetcher: Fetcher = fetch
): Promise<number> {
	const have = new Set(
		(
			await StoreItemModel.find(
				{ legacyId: { $in: items.map((i) => i.legacyId) } },
				{ legacyId: 1 }
			).lean()
		).map((d) => d.legacyId)
	);
	const missing = items.filter((i) => !have.has(i.legacyId));
	if (missing.length === 0) {
		return 0;
	}
	return ensureReleasedItems(await onFastDl(missing, fetcher));
}

interface SoundBackup {
	_id: string;
	at: Date;
	before: { description: string; function: string; name: string };
	coll: "store_items";
	docId: mongoose.Types.ObjectId;
	migration: string;
}

const backups = () =>
	mongoose.connection.collection<SoundBackup>("data_migration_backups");

/**
 * Points the meme items people already own at their new sound (#1341): an item
 * still on a replaced clip gets its new file, name and description once the
 * new file answers on FastDL. The id stays, so nobody loses the item. The row
 * before goes to data_migration_backups; the write moves updatedAt (the shop
 * catalog revision), so the game servers fetch the new sound. Once all are
 * done, a run is a single read that finds nothing. Returns how many changed.
 */
export async function replaceOldMemeSounds(
	items: readonly SoundItemDef[] = MEME_SOUND_ITEMS,
	fetcher: Fetcher = fetch
): Promise<number> {
	const rows = await StoreItemModel.find(
		{
			function: { $in: [...REPLACED_MEME_FUNCTIONS] },
			legacyId: { $in: items.map((i) => i.legacyId) },
		},
		{ description: 1, function: 1, legacyId: 1, name: 1, quality: 1 }
	).lean();
	if (rows.length === 0) {
		return 0;
	}
	const ready = await onFastDl(
		items.filter((i) => rows.some((r) => r.legacyId === i.legacyId)),
		fetcher
	);
	let changed = 0;
	for (const item of ready) {
		const row = rows.find((r) => r.legacyId === item.legacyId);
		if (!row) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: six rows, once
		await backups().updateOne(
			{ _id: `${MEME_SOUND_MIGRATION}:${row._id.toString()}` },
			{
				$setOnInsert: {
					at: new Date(),
					before: {
						description: row.description ?? "",
						function: row.function ?? "",
						name: row.name,
					},
					coll: "store_items",
					docId: row._id,
					migration: MEME_SOUND_MIGRATION,
				},
			},
			{ upsert: true }
		);
		// The function it was read with: a staff edit in between wins.
		const result = await StoreItemModel.updateOne(
			{ _id: row._id, function: row.function },
			{
				$set: {
					description: item.description,
					function: item.function,
					name: item.name,
					searchName: itemSearchName(row.quality ?? "", item.name),
				},
			}
		);
		changed += result.modifiedCount;
	}
	if (changed > 0) {
		invalidateItemCaches();
	}
	return changed;
}

/**
 * Adds the meme sound items whose files are on FastDL (ensureSoundItems) and
 * moves the owned ones off the replaced clips (replaceOldMemeSounds).
 */
export const ensureMemeSoundItems = async (
	items: readonly SoundItemDef[] = MEME_SOUND_ITEMS,
	fetcher: Fetcher = fetch
): Promise<number> =>
	(await ensureSoundItems(items, fetcher)) +
	(await replaceOldMemeSounds(items, fetcher));
