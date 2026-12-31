// The numbers of the Petdex (#3608): how many pets of a species there are, who
// had the first one, what is for sale and the viewer's own. The counts read
// every pet and the history of every pet item, so the `pets-board` job
// (jobs/pkg-stats.ts) works them out at most once an hour, as the pet boards.
//
// Only counts are stored, and the id of who came first: their name is read
// when the page asks, so a player who hides is gone within minutes (the caches
// of routes/pets-dex.ts), not after the next count.
import {
	PET_DEX_MINE_MAX,
	PET_DEX_SEEN_MAX,
	type PetDexMineResponse,
	type PetDexNumbers,
	type PetDexResponse,
	type PetDexSale,
	type PetDexSpeciesResponse,
	type PetRarityCount,
} from "@hype/contracts/pets/dex";
import { PET_RARITIES } from "@hype/contracts/pets/genes";
import type { PetSpecies } from "@hype/contracts/pets/species";
import type { PlayerRef } from "@hype/contracts/stats";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	PetStrayModel,
	ProfileModel,
	StatisticsSnapshotModel,
} from "@hype/db";

import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "../../stats/player-ref";
import { PUBLIC_WEALTH } from "../../stats/richest-leaderboard";
import type { Id } from "../items";
import { listedByItem } from "../staff-items/facts";
import { copies } from "../staff-items/owned-counts";
import { AWAY_REFS } from "./away";
import { findsBySpecies } from "./finds";
import { PETS_BOARD_REFRESH_MS } from "./leaderboard";
import { ownViews } from "./list";
import { type PetKind, petKinds } from "./pet-def";
import { PET_ROW_FIELDS, type PetRow } from "./views";
import { activePet, livePets } from "./worn";

/** Key of the stored numbers in statistics_snapshots. */
export const PET_DEX_SNAPSHOT_KEY = "pet-dex";

/** One species as stored. */
interface StoredSpecies extends PetDexNumbers {
	first: { at: string; userId: string } | null;
}

/** Pets of one item that one player has. */
interface HeldRow {
	_id: { itemId: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId };
	n: number;
}

const toObjectId = (id: string) => new mongoose.Types.ObjectId(id);

/** A species nobody has had. */
const NOTHING: Omit<StoredSpecies, "id"> = {
	exist: 0,
	first: null,
	owners: 0,
	rarities: [],
};

/** Every pet there is: in the inventories, away (./away.ts) and on the Market. */
async function heldPets(itemIds: mongoose.Types.ObjectId[]) {
	const [owned, away, listed] = await Promise.all([
		// By item: the inventories have millions of rows, and few are pets.
		InventoryItemModel.aggregate<HeldRow>([
			{ $match: { itemId: { $in: itemIds } } },
			{ $group: { _id: { itemId: "$itemId", userId: "$userId" }, n: copies } },
		]),
		// On an expedition, in a stadium or in an auction; a stray is nobody's.
		BankItemModel.aggregate<HeldRow>([
			{
				$match: {
					deleted: false,
					itemId: { $in: itemIds },
					locked: true,
					"lockRef.refType": { $in: [...AWAY_REFS] },
				},
			},
			{
				$group: {
					_id: { itemId: "$itemId", userId: "$userId" },
					n: { $sum: 1 },
				},
			},
		]),
		MarketListingModel.aggregate<HeldRow>([
			{ $match: { itemId: { $in: itemIds }, status: "active" } },
			{
				$group: {
					_id: { itemId: "$itemId", userId: "$sellerId" },
					n: { $sum: 1 },
				},
			},
		]),
	]);
	return [...owned, ...away, ...listed];
}

/** The numbers of each species that has pets, by its number. */
function countSpecies(
	rows: readonly HeldRow[],
	kinds: ReadonlyMap<string, PetKind>
): Map<number, PetDexNumbers> {
	const tallies = new Map<
		number,
		{ owners: Set<string>; rarities: Map<string, number> }
	>();
	for (const { _id, n } of rows) {
		const kind = kinds.get(String(_id.itemId));
		if (!kind) {
			continue;
		}
		const tally = tallies.get(kind.species.id) ?? {
			owners: new Set<string>(),
			rarities: new Map<string, number>(),
		};
		tallies.set(kind.species.id, tally);
		tally.owners.add(String(_id.userId));
		tally.rarities.set(kind.rarity, (tally.rarities.get(kind.rarity) ?? 0) + n);
	}
	return new Map(
		[...tallies].map(([id, { owners, rarities }]) => {
			const counts: PetRarityCount[] = PET_RARITIES.flatMap((rarity) => {
				const count = rarities.get(rarity) ?? 0;
				return count > 0 ? [{ count, rarity }] : [];
			});
			return [
				id,
				{
					exist: counts.reduce((sum, { count }) => sum + count, 0),
					id,
					owners: owners.size,
					rarities: counts,
				},
			];
		})
	);
}

/** Works the numbers out (uncached; the `pets-board` job runs it). */
export async function computePetDex(
	signal?: AbortSignal
): Promise<StoredSpecies[]> {
	const kinds = await petKinds();
	const counts = countSpecies(
		await heldPets([...kinds.keys()].map(toObjectId)),
		kinds
	);
	const species: StoredSpecies[] = [];
	for await (const { finds, species: id } of findsBySpecies(kinds, signal)) {
		const [first] = [...finds].sort((a, b) => a.at.getTime() - b.at.getTime());
		const numbers = counts.get(id);
		if (numbers || first) {
			species.push({
				...NOTHING,
				...numbers,
				first: first
					? { at: first.at.toISOString(), userId: first.userId }
					: null,
				id,
			});
		}
	}
	return species.sort((a, b) => a.id - b.id);
}

/**
 * Part of the `pets-board` job: works the numbers out and stores them, unless
 * the stored ones are younger than PETS_BOARD_REFRESH_MS. Re-runs are harmless.
 */
export async function refreshPetDex(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ durationMs: number; refreshed: boolean; rows: number }> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: PET_DEX_SNAPSHOT_KEY },
		{ generatedAt: 1 }
	).lean();
	if (
		held &&
		now.getTime() - held.generatedAt.getTime() < PETS_BOARD_REFRESH_MS
	) {
		return { durationMs: 0, refreshed: false, rows: 0 };
	}
	const started = Date.now();
	const species = await computePetDex(signal);
	const durationMs = Date.now() - started;
	await StatisticsSnapshotModel.updateOne(
		{ key: PET_DEX_SNAPSHOT_KEY },
		{ $set: { data: { species }, durationMs, generatedAt: now } },
		{ upsert: true }
	);
	return { durationMs, refreshed: true, rows: species.length };
}

async function storedDex(): Promise<{
	computedAt: string | null;
	species: StoredSpecies[];
}> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: PET_DEX_SNAPSHOT_KEY },
		{ data: 1, generatedAt: 1 }
	).lean();
	return held
		? {
				computedAt: held.generatedAt.toISOString(),
				species: (held.data as { species: StoredSpecies[] }).species,
			}
		: { computedAt: null, species: [] };
}

/** The numbers of every species there is a pet of. */
export async function readPetDex(): Promise<PetDexResponse> {
	const { computedAt, species } = await storedDex();
	return {
		computedAt,
		species: species
			.filter(({ exist }) => exist > 0)
			.map(({ exist, id, owners, rarities }) => ({
				exist,
				id,
				owners,
				rarities,
			})),
	};
}

/** The card of a player, or null when they hide their profile or inventory. */
async function publicPlayer(userId: string): Promise<PlayerRef | null> {
	const profile = await ProfileModel.findOne({
		...PUBLIC_WEALTH,
		userId: toObjectId(userId),
	})
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean>();
	if (!profile) {
		return null;
	}
	const player = playerRef(profile);
	await addNameTags([{ player, profile }]);
	return player;
}

/** What the Market has of a species, one row a rarity. */
async function salesOf(species: PetSpecies): Promise<PetDexSale[]> {
	const kinds = [...(await petKinds(species))];
	const listed = await listedByItem(kinds.map(([id]) => toObjectId(id)));
	return kinds
		.flatMap(([itemId, { rarity }]) => {
			const sale = listed.get(itemId);
			return sale
				? [{ itemId, listed: sale.n, lowest: sale.lowest, rarity }]
				: [];
		})
		.sort(
			(a, b) => PET_RARITIES.indexOf(a.rarity) - PET_RARITIES.indexOf(b.rarity)
		);
}

/** Where a species was last out without an owner (#3610). */
async function seenAt({
	id,
}: PetSpecies): Promise<PetDexSpeciesResponse["seen"]> {
	const rows = await PetStrayModel.find(
		{ outAt: { $exists: true }, "pet.species": id },
		{ map: 1, outAt: 1 }
	)
		.sort({ outAt: -1 })
		.limit(PET_DEX_SEEN_MAX)
		.lean();
	return rows.flatMap(({ map, outAt }) =>
		map && outAt ? [{ at: outAt.toISOString(), map }] : []
	);
}

/** The page of one species. */
export async function readPetDexSpecies(
	species: PetSpecies
): Promise<PetDexSpeciesResponse> {
	const [{ computedAt, species: all }, forSale, seen] = await Promise.all([
		storedDex(),
		salesOf(species),
		seenAt(species),
	]);
	const { exist, first, owners, rarities } =
		all.find(({ id }) => id === species.id) ?? NOTHING;
	return {
		computedAt,
		exist,
		first: first && {
			at: first.at,
			player: await publicPlayer(first.userId),
		},
		forSale,
		id: species.id,
		owners,
		rarities,
		seen,
	};
}

/** The pets of a species a player has, the highest level first. */
export async function myPetsOf(
	userId: Id,
	species: PetSpecies
): Promise<PetDexMineResponse> {
	const filter = livePets({ "pet.species": species.id, userId });
	const [rows, total, worn] = await Promise.all([
		InventoryItemModel.find(filter, PET_ROW_FIELDS)
			.sort({ "pet.xp": -1, _id: 1 })
			.limit(PET_DEX_MINE_MAX)
			.lean<PetRow[]>(),
		InventoryItemModel.countDocuments(filter),
		activePet(userId),
	]);
	return { pets: await ownViews(userId, rows, String(worn ?? "")), total };
}
