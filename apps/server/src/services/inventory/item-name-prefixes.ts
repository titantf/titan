// Item names that still start with an old type name (#846). The seven item
// types got new player-facing names, but about 250 catalog items carry the
// old one in their own name ("Battle Call: Trager", "Medic Cry: Classic",
// "Dispenser Theme: ...", "Übercharge Reaction: ..."), so shop cards, the
// backpack and the in-game menus still showed it. The ensure-released-items
// job renames that leading type name to the new one; the rest of the name,
// the stored type and every other field stay. The rename sets `searchName`
// (update queries bypass the validate hook) and moves `updatedAt`, which is
// the shop catalog revision, so the game servers fetch the new names. Each
// item's name before the change goes to `data_migration_backups`. Once no
// name starts with an old type name, a run is a single read that finds
// nothing.
//
// The Titan Christmas items (#305) get their year in their name the same way,
// and the bigger MvM Cash Packs their new names (#1625). Five songs get back
// the "&" between their artists (#3334), and one the "x" of its title (#3363).
import { itemSearchName, mongoose, StoreItemModel } from "@hype/db";

import { invalidateItemCaches } from "./staff-items/audit";

export const ITEM_NAME_PREFIX_MIGRATION = "item-name-prefixes-846";

/** Old leading type name (lower case) -> the new one. */
const NEW_PREFIX: ReadonlyMap<string, string> = new Map([
	["battle call", "Battle Cry"],
	["chat dye", "Chat Paint"],
	["dispenser theme", "Dispenser Music"],
	["medic cry", "Medic Call"],
	["name dye", "Name Paint"],
	["taunt reaction", "Taunt Music"],
	["ubercharge reaction", "Ubercharge Music"],
	// The legacy shop spelt most of them with the umlaut.
	["übercharge reaction", "Ubercharge Music"],
]);

const OLD_PREFIXES = [...NEW_PREFIX.keys()].join("|");

/** An old type name, then a colon: "Battle Call: X", "battle call:X". */
const OLD_PREFIX = new RegExp(`^(${OLD_PREFIXES})(\\s*:)`, "iu");

/** The name with its leading old type name swapped for the new one. */
export function withNewTypePrefix(name: string): string {
	return name.replace(
		OLD_PREFIX,
		(_whole, old: string, colon: string) =>
			`${NEW_PREFIX.get(old.toLowerCase()) ?? old}${colon}`
	);
}

export const TITAN_CHRISTMAS_MIGRATION = "titan-christmas-2026-305";

/** The suffix without its year, as the Christmas items of 2026 were first named. */
const TITAN_CHRISTMAS = / \(Titan Christmas\)$/u;

/** "... (Titan Christmas)" -> "... (Titan Christmas 2026)"; other names stay. */
export const withChristmasYear = (name: string): string =>
	name.replace(TITAN_CHRISTMAS, " (Titan Christmas 2026)");

interface NameBackup {
	_id: string;
	at: Date;
	before: { name: string };
	coll: "store_items";
	docId: mongoose.Types.ObjectId;
	migration: string;
}

const backups = () =>
	mongoose.connection.collection<NameBackup>("data_migration_backups");

/**
 * Gives the items whose name matches `query` the name `rename` makes of it.
 * Copies in inventories show the catalog item's name, so they follow. Returns
 * how many items changed; a re-run finds nothing.
 */
async function renameItems(
	query: RegExp,
	rename: (name: string) => string,
	migration: string
): Promise<number> {
	const rows = await StoreItemModel.find(
		{ name: query },
		{ name: 1, quality: 1 }
	).lean();
	let changed = 0;
	for (const row of rows) {
		const before = row.name;
		const after = rename(before);
		if (after === before) {
			continue;
		}
		// The first name it had before the rename; a re-run keeps it.
		// biome-ignore lint/performance/noAwaitInLoops: about 250 rows, once
		await backups().updateOne(
			{ _id: `${migration}:${row._id.toString()}` },
			{
				$setOnInsert: {
					at: new Date(),
					before: { name: before },
					coll: "store_items",
					docId: row._id,
					migration,
				},
			},
			{ upsert: true }
		);
		// The name it was read with: a staff edit in between wins.
		const result = await StoreItemModel.updateOne(
			{ _id: row._id, name: before },
			{
				$set: {
					name: after,
					searchName: itemSearchName(row.quality ?? "", after),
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

/** Renames the old leading type names. Returns how many items changed. */
export const renameOldTypePrefixes = (): Promise<number> =>
	renameItems(OLD_PREFIX, withNewTypePrefix, ITEM_NAME_PREFIX_MIGRATION);

/** Adds the year to the Titan Christmas items. Returns how many changed. */
export const renameTitanChristmasItems = (): Promise<number> =>
	renameItems(TITAN_CHRISTMAS, withChristmasYear, TITAN_CHRISTMAS_MIGRATION);

export const CASH_PACK_MIGRATION = "cash-pack-names-1625";

/** The names the bigger MvM Cash Packs were first sold under -> the new ones. */
const CASH_PACK_NAMES: ReadonlyMap<string, string> = new Map([
	["Huge MvM Cash Pack", "MvM Cash Cart"],
	["Jackpot MvM Cash Pack", "MvM Cash Trolley"],
	["Large MvM Cash Pack", "MvM Cash Crate"],
]);

/** Gives the bigger MvM Cash Packs their new names (#1625). Returns how many changed. */
export const renameCashPacks = (): Promise<number> =>
	renameItems(
		new RegExp(`^(${[...CASH_PACK_NAMES.keys()].join("|")})$`, "u"),
		(name) => CASH_PACK_NAMES.get(name) ?? name,
		CASH_PACK_MIGRATION
	);

export const SONG_ARTISTS_MIGRATION = "song-artists-3334";

/** Two artists of a song that lost the "&" between them: "Reeck  Mathsen". */
const LOST_AND =
	/(3rd Prototype|Cenji|Gryffin|Razihel|Reeck) {2}(Fareoh|Juu|Lex Dave|Mathsen|ZOHARA)/u;

// As the character itself: the database does not know "\u00A0" in a pattern.
const NO_BREAK_SPACE = "\u00A0";

/** A song title with a no-break space for its "x" (#3363): "Genkai Toppa x Survivor". */
const LOST_X = new RegExp(`(Genkai Toppa) ${NO_BREAK_SPACE}(Survivor)`, "u");

/** Puts the lost "&" or "x" back in the names of six music items. Returns how many changed. */
export const renameSongArtists = (): Promise<number> =>
	renameItems(
		new RegExp(`${LOST_AND.source}|${LOST_X.source}`, "u"),
		(name) => name.replace(LOST_AND, "$1 & $2").replace(LOST_X, "$1 x $2"),
		SONG_ARTISTS_MIGRATION
	);
