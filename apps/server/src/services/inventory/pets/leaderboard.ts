// The pet boards (#2592): the highest pet, the most species found and the
// rarest pet of each player. They read every pet and the history of every pet
// item, so the `pets-board` job (jobs/pkg-stats.ts) works them out at most once
// an hour and the route only reads what is stored, like the Richest board.
//
// Players with a private profile or inventory are left out, as on that board.
// A pet that is still wrapped is on no board: its picture would tell.
import type { PetBoardPet, PetsLeaderboard } from "@hype/contracts/pets/boards";
import { petOneIn } from "@hype/contracts/pets/boards";
import { petLevel } from "@hype/contracts/pets/perks";
import { EGG_SPECIES } from "@hype/contracts/pets/species";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import {
	BankItemModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StatisticsSnapshotModel,
} from "@hype/db";

import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "../../stats/player-ref";
import {
	PUBLIC_WEALTH,
	publicNow,
	shownRows,
} from "../../stats/richest-leaderboard";
import { STADIUM_REF, TRIP_REF } from "../item-gateway-trip";
import { findsBySpecies } from "./finds";
import { type PetKind, petKinds } from "./pet-def";
import { livePets } from "./worn";

/** The route serves the stored boards from memory for this long. */
export const PETS_BOARD_CACHE_MS = 60_000;
/** The stored boards are worked out again once they are this old. */
export const PETS_BOARD_REFRESH_MS = 60 * 60_000;
/** Key of the stored boards in statistics_snapshots. */
export const PETS_BOARD_SNAPSHOT_KEY = "leaderboard-pets";
/** Rows on each board. */
const ROWS = 25;
/** Rows stored of each: the spare ones move up when a player hides (#4345). */
const STORED_ROWS = ROWS * 2;
/** The best players read for each board: the private ones drop out after. */
const CANDIDATES = 500;

const toObjectId = (id: string) => new mongoose.Types.ObjectId(id);

/** One pet, with what the boards compare. */
interface BoardPet {
	oneIn: number;
	serial: number;
	shown: PetBoardPet;
	xp: number;
}

interface PetRow {
	itemId: mongoose.Types.ObjectId;
	pet: { name?: string; xp: number };
	serial?: number | null;
	unusual?: number | null;
	userId: mongoose.Types.ObjectId;
}

/** More XP first, then the older pet. */
const byLevel = (a: BoardPet, b: BoardPet): number =>
	b.xp - a.xp || a.serial - b.serial;

/** The longer odds first, then as on the level board. */
const byOdds = (a: BoardPet, b: BoardPet): number =>
	b.oneIn - a.oneIn || byLevel(a, b);

/** Keeps the better of the pet a player has on a board and `pet`. */
function keepBest(
	board: Map<string, BoardPet>,
	userId: string,
	pet: BoardPet,
	order: typeof byLevel
): void {
	const held = board.get(userId);
	if (!held || order(pet, held) < 0) {
		board.set(userId, pet);
	}
}

const BOARD_FIELDS = {
	itemId: 1,
	"pet.name": 1,
	"pet.xp": 1,
	serial: 1,
	unusual: 1,
	userId: 1,
};

/** The pets of all players: in their bags, on expeditions and in stadiums. */
async function* boardRows(
	itemIds: mongoose.Types.ObjectId[]
): AsyncGenerator<PetRow> {
	// By item: the inventories have millions of rows, and few are pets.
	const filter = livePets({ itemId: { $in: itemIds } });
	yield* InventoryItemModel.find(filter, BOARD_FIELDS)
		.lean<PetRow[]>()
		.cursor({ batchSize: 1000 }) as AsyncIterable<PetRow>;
	// The bank holds a pet that is out, and it is still its owner's.
	yield* BankItemModel.find(
		{
			...filter,
			deleted: false,
			locked: true,
			"lockRef.refType": { $in: [STADIUM_REF, TRIP_REF] },
		},
		BOARD_FIELDS
	)
		.lean<PetRow[]>()
		.cursor({ batchSize: 1000 }) as AsyncIterable<PetRow>;
}

/** The highest and the rarest pet of every player. */
async function bestPets(kinds: Map<string, PetKind>, signal?: AbortSignal) {
	const highest = new Map<string, BoardPet>();
	const rarest = new Map<string, BoardPet>();
	for await (const row of boardRows([...kinds.keys()].map(toObjectId))) {
		signal?.throwIfAborted();
		const kind = kinds.get(String(row.itemId));
		if (!kind) {
			continue;
		}
		const unusual = unusualView(row.unusual);
		const pet: BoardPet = {
			oneIn: petOneIn(kind.rarity, unusual !== null),
			serial: row.serial ?? Number.MAX_SAFE_INTEGER,
			shown: {
				name: row.pet.name ?? "",
				rarity: kind.rarity,
				speciesName: kind.species.name,
				unusual,
			},
			xp: row.pet.xp,
		};
		const userId = String(row.userId);
		keepBest(highest, userId, pet, byLevel);
		// An adopted pet came without an egg, so no odds are behind it.
		if (!kind.adopted) {
			keepBest(rarest, userId, pet, byOdds);
		}
	}
	return { highest, rarest };
}

/** How many species every player has found, by the same rule as the pet book. */
async function speciesFound(
	kinds: Map<string, PetKind>,
	signal?: AbortSignal
): Promise<Map<string, number>> {
	const counts = new Map<string, number>();
	for await (const { finds } of findsBySpecies(kinds, signal)) {
		for (const userId of new Set(finds.map((find) => find.userId))) {
			counts.set(userId, (counts.get(userId) ?? 0) + 1);
		}
	}
	return counts;
}

/** One place on a board: whose it is and what is behind it. */
interface Place<T> {
	profile: ProfileLean;
	value: T;
}

/** The first players of a board who hide nothing; the older account wins a tie. */
async function topPublic<T>(
	board: Map<string, T>,
	order: (a: T, b: T) => number
): Promise<Place<T>[]> {
	const best = [...board]
		.sort(([a, x], [b, y]) => order(x, y) || (a < b ? -1 : 1))
		.slice(0, CANDIDATES);
	const profiles = await ProfileModel.find({
		...PUBLIC_WEALTH,
		userId: { $in: best.map(([userId]) => toObjectId(userId)) },
	})
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return best
		.flatMap(([userId, value]) => {
			const profile = byUser.get(userId);
			return profile ? [{ profile, value }] : [];
		})
		.slice(0, STORED_ROWS);
}

/**
 * Works the boards out with their spare rows (uncached; the `pets-board` job
 * runs it).
 */
export async function computePetBoards(
	now = new Date(),
	signal?: AbortSignal
): Promise<PetsLeaderboard> {
	const kinds = await petKinds();
	const { highest, rarest } = await bestPets(kinds, signal);
	const found = await speciesFound(kinds, signal);
	const [levelTop, rarestTop, speciesTop] = await Promise.all([
		topPublic(highest, byLevel),
		topPublic(rarest, byOdds),
		topPublic(found, (a, b) => b - a),
	]);
	const level = levelTop.map(({ profile, value }, i) => ({
		level: petLevel(value.xp),
		pet: value.shown,
		player: playerRef(profile),
		rank: i + 1,
		xp: value.xp,
	}));
	const rare = rarestTop.map(({ profile, value }, i) => ({
		oneIn: value.oneIn,
		pet: value.shown,
		player: playerRef(profile),
		rank: i + 1,
	}));
	const species = speciesTop.map(({ profile, value }, i) => ({
		found: value,
		player: playerRef(profile),
		rank: i + 1,
	}));
	const cards = (rows: { player: ReturnType<typeof playerRef> }[]) =>
		rows.map(({ player }) => player);
	const profiles = [...levelTop, ...rarestTop, ...speciesTop];
	await addNameTags(
		[...cards(level), ...cards(rare), ...cards(species)].map((player, i) => ({
			player,
			profile: profiles[i]?.profile,
		}))
	);
	return {
		computedAt: now.toISOString(),
		level,
		rarest: rare,
		species,
		speciesTotal: EGG_SPECIES.length,
	};
}

/**
 * The `pets-board` job: works the boards out and stores them, unless the
 * stored ones are younger than PETS_BOARD_REFRESH_MS. Re-runs are harmless.
 */
export async function refreshPetBoards(
	now = new Date(),
	signal?: AbortSignal
): Promise<{ durationMs: number; refreshed: boolean; rows: number }> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: PETS_BOARD_SNAPSHOT_KEY },
		{ generatedAt: 1 }
	).lean();
	if (
		held &&
		now.getTime() - held.generatedAt.getTime() < PETS_BOARD_REFRESH_MS
	) {
		return { durationMs: 0, refreshed: false, rows: 0 };
	}
	const started = Date.now();
	const data = await computePetBoards(now, signal);
	const durationMs = Date.now() - started;
	await StatisticsSnapshotModel.updateOne(
		{ key: PETS_BOARD_SNAPSHOT_KEY },
		{ $set: { data, durationMs, generatedAt: now } },
		{ upsert: true }
	);
	const rows = data.level.length + data.rarest.length + data.species.length;
	return { durationMs, refreshed: true, rows };
}

/**
 * The stored boards, without the players who hide their profile or inventory
 * since; empty until the job has run once.
 */
export async function readPetBoards(
	now = new Date()
): Promise<PetsLeaderboard> {
	const held = await StatisticsSnapshotModel.findOne(
		{ key: PETS_BOARD_SNAPSHOT_KEY },
		{ data: 1 }
	).lean();
	if (!held) {
		return {
			computedAt: now.toISOString(),
			level: [],
			rarest: [],
			species: [],
			speciesTotal: EGG_SPECIES.length,
		};
	}
	const { level, rarest, species, ...rest } = held.data as PetsLeaderboard;
	const shown = await publicNow([...level, ...rarest, ...species]);
	return {
		...rest,
		level: shownRows(level, shown, ROWS),
		rarest: shownRows(rarest, shown, ROWS),
		species: shownRows(species, shown, ROWS),
	};
}
