// The move of the adopted pets (#2012). Pets are items now, so everyone who had
// picked one with !pets gets that species once as an item: Common, without
// perks, and it stays with its owner. Titan+ is not asked: a saved Titan+ pet
// counts, also when Titan+ ended.
//
// Where the choice is: `gameSettings.petType` of the profile. Each game server
// also has it in a cookie, and titan-cosmetics writes an older cookie to the
// profile when the player joins that server. So the script (scripts/
// move-adopted-pets.ts) moves everyone in the database, and the job
// `adopted-pets` moves the ones whose choice arrives later.
//
// Never two: the row of a player has their user id as `_id`, and it goes from
// "saved" to "given" in the transaction that makes the item.
//
// Who has the item loses the old choice (`clearMovedChoices`): the row keeps it.
import type { PetCopy } from "@hype/contracts/pets";
import { PET_FOOD_MAX } from "@hype/contracts/pets/care";
import type { PetGenes } from "@hype/contracts/pets/genes";
import { checkPetName } from "@hype/contracts/pets/names";
import {
	type PetSpecies,
	petBreeds,
	petSpecies,
} from "@hype/contracts/pets/species";
import { isStaffPet, STAFF_PET_SPECIES } from "@hype/contracts/pets/staff";
import { findBlockedWord } from "@hype/contracts/text-blocklist";
import {
	type AdoptedPetMove,
	AdoptedPetMoveModel,
	type AdoptedPetState,
	BankItemModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { itemRefs, recordFound } from "../found";
import { grantItems } from "../items";
import { ADOPTED_PET_KEY, ensureAdoptedPetDef } from "./pet-def";
import { wearWhereEmpty } from "./pet-slot";

/** `data_migrations` marker: the script has moved everyone once. */
export const ADOPTED_PETS_ID = "adopted-pets-2012";
/** What the plugin calls a pet nobody named. */
const UNNAMED = "Unnamed Fella";
const SAVED_PET = { "gameSettings.petType": { $gt: 0 } };
const BATCH = 500;

type ObjectId = mongoose.Types.ObjectId;

/** A profile with a saved pet, as it is read here. */
interface Chooser {
	gameSettings: {
		petDye?: number | null;
		petName?: string | null;
		petSkin?: number | null;
		petType: number;
	};
	gameSettingsUpdatedAt?: Record<string, Date> | null;
	steamId: string;
	userId: ObjectId;
}

const CHOOSER_FIELDS = {
	"gameSettings.petDye": 1,
	"gameSettings.petName": 1,
	"gameSettings.petSkin": 1,
	"gameSettings.petType": 1,
	"gameSettingsUpdatedAt.petType": 1,
	steamId: 1,
	userId: 1,
};

const markers = () =>
	mongoose.connection.collection<{ _id: string; at: Date }>("data_migrations");

/** What happens with a saved number. */
export function adoptedState(species: number): AdoptedPetState {
	if (isStaffPet(species)) {
		return "staff";
	}
	return petSpecies(species) ? "saved" : "unknown";
}

const choosers = (playedSince?: Date) =>
	ProfileModel.find(
		playedSince
			? { ...SAVED_PET, lastPlayedAt: { $gte: playedSince } }
			: SAVED_PET,
		CHOOSER_FIELDS
	)
		.lean<Chooser>()
		.cursor({ batchSize: BATCH });

/** The writes that keep one choice: a new row, or a row that was not moved and now can be. */
function backupOps(player: Chooser) {
	const { gameSettings, steamId, userId } = player;
	const state = adoptedState(gameSettings.petType);
	const chosenAt = player.gameSettingsUpdatedAt?.petType;
	const choice = {
		...(chosenAt ? { chosenAt } : {}),
		dye: gameSettings.petDye ?? 0,
		name: gameSettings.petName ?? "",
		savedAt: new Date(),
		skin: gameSettings.petSkin ?? 0,
		species: gameSettings.petType,
		state,
		steamId,
	};
	const add = {
		updateOne: {
			filter: { _id: userId },
			update: { $setOnInsert: { ...choice, userId } },
			upsert: true,
		},
	};
	if (state !== "saved") {
		return [add];
	}
	const notMoved: AdoptedPetState[] = ["staff", "unknown"];
	const swap = {
		updateOne: {
			filter: { _id: userId, state: { $in: notMoved } },
			update: { $set: choice },
		},
	};
	return [add, swap];
}

/** Write the rows of these players. A second run at the same time is no error. */
async function writeBackup(players: readonly Chooser[]): Promise<number> {
	if (players.length === 0) {
		return 0;
	}
	try {
		const { upsertedCount } = await AdoptedPetMoveModel.bulkWrite(
			players.flatMap(backupOps),
			{ ordered: false }
		);
		return upsertedCount;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return 0; // the other run wrote the row; the rest of the batch is written
		}
		throw error;
	}
}

/** Keep every saved choice as it is now, before anything is given. */
async function backUp(playedSince?: Date): Promise<number> {
	let added = 0;
	let batch: Chooser[] = [];
	for await (const player of choosers(playedSince)) {
		batch.push(player);
		if (batch.length === BATCH) {
			added += await writeBackup(batch);
			batch = [];
		}
	}
	return added + (await writeBackup(batch));
}

/** The name they gave it, or "" when an item may not have it. */
function keptName(raw: string): string {
	const check = checkPetName(raw);
	return check.ok && check.name !== UNNAMED && !findBlockedWord(check.name)
		? check.name
		: "";
}

/** Only the breed they had: every other gene stays at "nothing", so Common and without perks. */
function keptGenes(species: PetSpecies, skin: number): PetGenes {
	const place = skin > 0 ? petBreeds(species).indexOf(skin) : 0;
	return { skin: { hidden: [0, 0], shown: Math.max(0, place) } };
}

const petOf = (species: PetSpecies, row: AdoptedPetMove): PetCopy => ({
	born: new Date(),
	food: PET_FOOD_MAX,
	generation: 1,
	genes: keptGenes(species, row.skin),
	name: keptName(row.name),
	parents: [],
	species: species.id,
	xp: 0,
});

/** The pet of one row, or null when another run gave it. */
async function giveOne(row: AdoptedPetMove): Promise<{ worn: boolean } | null> {
	const species = petSpecies(row.species);
	const profile = await ProfileModel.findOne(
		{ userId: row.userId },
		{ steamId: 1 }
	).lean<{ steamId: string }>();
	if (!(species && profile)) {
		return null;
	}
	const owner = { steamId: profile.steamId, userId: row.userId };
	return await withTransaction(async (session) => {
		// Two runs at once conflict here; the second one finds it given.
		const { modifiedCount } = await AdoptedPetMoveModel.updateOne(
			{ _id: row._id, state: "saved" },
			{ $set: { movedAt: new Date(), state: "given" } },
			{ session }
		);
		if (modifiedCount === 0) {
			return null;
		}
		const def = await ensureAdoptedPetDef(species, session);
		const [petId] = await grantItems(owner, def._id, 1, session, {
			// Thousands at once would push every real drop off the feed.
			cause: { activity: "adopted-pet", feed: false, origin: "reward" },
			pet: petOf(species, row),
		});
		if (!petId) {
			throw new Error("no pet granted");
		}
		await AdoptedPetMoveModel.updateOne(
			{ _id: row._id },
			{ $set: { petId } },
			{ session }
		);
		const worn = await wearWhereEmpty(
			owner,
			{ _id: petId, itemId: def._id },
			session
		);
		await recordFound(
			{
				earned: { kind: "adopted-pet" },
				method: "reward",
				notice: () => ({
					href: "/inventory",
					message: `Every pet is an item now. Your ${def.name} is in your inventory, and it stays yours.`,
					title: "Your pet is an item now",
					type: "items.found",
				}),
				recipients: [{ ...owner, refs: itemRefs([petId], def._id) }],
			},
			session
		);
		return { worn: worn > 0 };
	});
}

export interface AdoptedMoveReport {
	/** Choices kept by this run. */
	backedUp: number;
	/** Pets that could not be given; the next run tries them again. */
	errors: number;
	/** Pets given by this run. */
	given: number;
	/** Of those, put in an empty Pet slot. */
	worn: number;
}

/**
 * Keep every saved choice, then give the pets that are not given yet. Safe to
 * run again and to run twice at once. `playedSince` looks only at players who
 * were on a server after that moment.
 */
export async function moveAdoptedPets(
	options: { playedSince?: Date; signal?: AbortSignal } = {}
): Promise<AdoptedMoveReport> {
	const report: AdoptedMoveReport = {
		backedUp: await backUp(options.playedSince),
		errors: 0,
		given: 0,
		worn: 0,
	};
	const rows = AdoptedPetMoveModel.find({ state: "saved" })
		.lean<AdoptedPetMove>()
		.cursor({ batchSize: BATCH });
	for await (const row of rows) {
		if (options.signal?.aborted) {
			break;
		}
		try {
			const given = await giveOne(row);
			report.given += given ? 1 : 0;
			report.worn += given?.worn ? 1 : 0;
		} catch {
			report.errors += 1;
		}
	}
	return report;
}

const CLEARED = {
	"gameSettings.petDye": 0,
	"gameSettings.petName": "",
	"gameSettings.petSkin": 0,
	"gameSettings.petType": 0,
};

/** Take the old choice of these players off, and remember that it is done. */
async function clearBatch(ids: readonly ObjectId[]): Promise<number> {
	if (ids.length === 0) {
		return 0;
	}
	const now = new Date();
	// The new times win over the cookies of the game servers, so an old cookie
	// does not bring the choice back.
	const { modifiedCount } = await ProfileModel.updateMany(
		{
			"gameSettings.petType": { $gt: 0, $nin: [...STAFF_PET_SPECIES] },
			userId: { $in: ids },
		},
		{
			$set: {
				...CLEARED,
				"gameSettingsUpdatedAt.petDye": now,
				"gameSettingsUpdatedAt.petName": now,
				"gameSettingsUpdatedAt.petSkin": now,
				"gameSettingsUpdatedAt.petType": now,
			},
		}
	);
	await AdoptedPetMoveModel.updateMany(
		{ _id: { $in: ids } },
		{ $set: { clearedAt: now } }
	);
	return modifiedCount;
}

/**
 * Take the old choice off the account of everyone who has their item, once per
 * player. A staff pet picked since then stays. Returns how many were cleared.
 */
export async function clearMovedChoices(signal?: AbortSignal): Promise<number> {
	let cleared = 0;
	let batch: ObjectId[] = [];
	const rows = AdoptedPetMoveModel.find(
		{ clearedAt: null, state: "given" },
		{ _id: 1 }
	)
		.lean<{ _id: ObjectId }>()
		.cursor({ batchSize: BATCH });
	for await (const row of rows) {
		if (signal?.aborted) {
			break;
		}
		batch.push(row._id);
		if (batch.length === BATCH) {
			cleared += await clearBatch(batch);
			batch = [];
		}
	}
	return cleared + (await clearBatch(batch));
}

export interface AdoptedCounts {
	/** Every player with an old pet has it as an item, and no item is extra. */
	match: boolean;
	/** The items that exist, counted from the inventories, not from the rows. */
	pets: number;
	/** Players with an old pet, free or Titan+. */
	players: number;
	/** Players whose old pet is for staff only: not moved. */
	staff: number;
	/** Players with a number no pet has: not moved. */
	unknown: number;
	/** Players with an old pet who have no item yet. */
	waiting: number;
}

/** The items of adopted pets that players have now. */
async function countPets(): Promise<number> {
	const itemId = {
		$in: (await StoreItemModel.distinct("_id", {
			petKey: ADOPTED_PET_KEY,
		})) as ObjectId[],
	};
	const [own, banked] = await Promise.all([
		InventoryItemModel.countDocuments({ itemId }),
		BankItemModel.countDocuments({ deleted: false, itemId }),
	]);
	return own + banked;
}

/** The counts, before or after the move. Only reads. */
export async function countAdoptedPets(): Promise<AdoptedCounts> {
	const states = new Map<string, AdoptedPetState>();
	const rows = await AdoptedPetMoveModel.find({}, { state: 1 }).lean();
	for (const row of rows) {
		states.set(String(row._id), row.state);
	}
	for await (const { gameSettings, userId } of choosers()) {
		const state = states.get(String(userId));
		if (state !== "given" && state !== "saved") {
			states.set(String(userId), adoptedState(gameSettings.petType));
		}
	}
	const count = { given: 0, saved: 0, staff: 0, unknown: 0 };
	for (const state of states.values()) {
		count[state] += 1;
	}
	const players = count.given + count.saved;
	const pets = await countPets();
	return {
		match: pets === players,
		pets,
		players,
		staff: count.staff,
		unknown: count.unknown,
		waiting: count.saved,
	};
}

/** The script moved everyone: from now on the job takes the late ones. */
export async function markAdoptedPetsMoved(): Promise<void> {
	await markers().updateOne(
		{ _id: ADOPTED_PETS_ID },
		{ $setOnInsert: { at: new Date() } },
		{ upsert: true }
	);
}

export const adoptedPetsMoved = async (): Promise<boolean> =>
	Boolean(await markers().findOne({ _id: ADOPTED_PETS_ID }));
