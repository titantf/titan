// The pets a player has (#1608), for the website and for the !pet menu in
// game, and one pet for everyone. Wrapped presents and species that are no
// more are left out everywhere.
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { isBabyPet, petAgeText } from "@hype/contracts/pets/age";
import {
	type OwnPet,
	PETS_PER_PAGE,
	type PetsResponse,
	type PetView,
} from "@hype/contracts/pets/api";
import { petHunger } from "@hype/contracts/pets/care";
import {
	earnedPetTitles,
	PET_EARNED_TITLES,
	wornEarnedTitle,
} from "@hype/contracts/pets/earned-titles";
import { petGender } from "@hype/contracts/pets/gender";
import { petRarity } from "@hype/contracts/pets/genes";
import { petLevel } from "@hype/contracts/pets/perks";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { InventoryItemModel, LoadoutSlotModel, StoreItemModel } from "@hype/db";
import {
	PET_TITLES_MAX,
	PETS_LIST_MAX,
	type PlayerPets,
} from "@hype/game-contract";

import type { ClientSession, Id, StoreItemDoc } from "../items";
import { growingEgg } from "./bred-pets";
import { type PlusUntil, wornPetLook } from "./look";
import { petStock } from "./stock";
import { petTitleStock, wornPetTitles } from "./title-views";
import { ownPetView, PET_ROW_FIELDS, type PetRow, petView } from "./views";
import { activePet, livePets, shownPets } from "./worn";

/** The worn pet, when its copy is still there and theirs. */
const wornRow = async (
	userId: Id,
	wornId: Id | null
): Promise<PetRow | null> =>
	wornId
		? await InventoryItemModel.findOne(
				livePets({ _id: wornId, userId }),
				PET_ROW_FIELDS
			).lean<PetRow>()
		: null;

const itemsOf = async (rows: readonly PetRow[]) =>
	new Map(
		(
			await StoreItemModel.find({
				_id: { $in: rows.map((row) => row.itemId) },
			}).lean<StoreItemDoc[]>()
		).map((item) => [String(item._id), item])
	);

/** The pets among `rows` that any loadout of `userId` wears. */
async function inLoadouts(
	userId: Id,
	rows: readonly PetRow[],
	session: ClientSession | null = null
): Promise<Set<string>> {
	const slots = await LoadoutSlotModel.find(
		{
			inventoryId: { $in: rows.map((row) => row._id) },
			slot: PET_SLOT_ID,
			userId,
		},
		{ inventoryId: 1 },
		{ session }
	).lean<{ inventoryId: Id }[]>();
	return new Set(slots.map((slot) => String(slot.inventoryId)));
}

/** Rows of `userId` with their catalogue items, as their owner sees them. */
export async function ownViews(
	userId: Id,
	rows: readonly PetRow[],
	worn: string
): Promise<OwnPet[]> {
	const [items, titles, loadouts] = await Promise.all([
		itemsOf(rows),
		wornPetTitles(userId, rows),
		inLoadouts(userId, rows),
	]);
	return rows.flatMap((row) => {
		const id = String(row._id);
		const item = items.get(String(row.itemId));
		return (
			(item &&
				ownPetView(row, item, titles.get(id) ?? null, {
					equipped: id === worn,
					inLoadout: loadouts.has(id),
				})) ||
			[]
		);
	});
}

/** One page of a player's own pets, the worn one, and what they can feed, hatch and put on. */
export async function myPets(
	userId: Id,
	page: number,
	plusUntil?: PlusUntil
): Promise<PetsResponse> {
	const filter = livePets({ userId });
	const [rows, wornId, total, stock, titles] = await Promise.all([
		InventoryItemModel.find(filter, PET_ROW_FIELDS)
			.sort({ "pet.xp": -1, _id: 1 })
			.skip((page - 1) * PETS_PER_PAGE)
			.limit(PETS_PER_PAGE)
			.lean<PetRow[]>(),
		activePet(userId),
		InventoryItemModel.countDocuments(filter),
		petStock(userId),
		petTitleStock(userId),
	]);
	const worn = String(wornId ?? "");
	// The worn pet is mostly on the page already; only another one is read
	// for itself (#1459).
	const onPage = rows.some((row) => String(row._id) === worn);
	const wornOne = onPage ? null : await wornRow(userId, wornId);
	const views = await ownViews(
		userId,
		wornOne ? [...rows, wornOne] : rows,
		worn
	);
	const wornPet = views.find((pet) => pet.id === worn);
	const pets = wornOne ? views.filter((pet) => pet.id !== worn) : views;
	return {
		...stock,
		look: await wornPetLook(userId, plusUntil, wornPet),
		page,
		pages: Math.max(1, Math.ceil(total / PETS_PER_PAGE)),
		pets,
		titles,
		total,
		worn: wornPet ?? null,
	};
}

/** Unix seconds, never before the moment itself; 0 for none. */
export const unixOf = (at: Date | null | undefined): number =>
	at ? Math.ceil(new Date(at).getTime() / 1000) : 0;

/**
 * The !pet menu: the worn pet first, then the own picks of the classes (#6069),
 * then the highest level, at most PETS_LIST_MAX.
 */
export async function gamePets(
	userId: Id,
	preset: number
): Promise<PlayerPets> {
	const [egg, shown, { foods }, titles] = await Promise.all([
		growingEgg(userId),
		shownPets(userId, preset),
		petStock(userId),
		petTitleStock(userId, PET_TITLES_MAX),
	]);
	const wornId = shown.get(0) ?? null;
	const shownIds = [...shown.values()];
	const [worn, rest] = await Promise.all([
		InventoryItemModel.find(
			livePets({ _id: { $in: shownIds }, userId }),
			PET_ROW_FIELDS
		)
			.sort({ "pet.xp": -1, _id: 1 })
			.lean<PetRow[]>(),
		InventoryItemModel.find(
			livePets({ _id: { $nin: shownIds }, userId }),
			PET_ROW_FIELDS
		)
			.sort({ "pet.xp": -1, _id: 1 })
			.limit(PETS_LIST_MAX)
			.lean<PetRow[]>(),
	]);
	const isShared = ({ _id }: PetRow) => String(_id) === String(wornId);
	const rows = [
		...worn.filter(isShared),
		...worn.filter((row) => !isShared(row)),
		...rest,
	];
	const now = new Date();
	return {
		eggReadyAt: unixOf(egg?.readyAt),
		foods: foods.map(({ count, key, name }) => ({ count, key, name })),
		pets: rows.slice(0, PETS_LIST_MAX).map(({ _id, pet, unusual }) => ({
			age: petAgeText(new Date(pet.born), now),
			baby: isBabyPet(pet.grownAt, now),
			copy: String(_id),
			earned: earnedPetTitles(pet).map((key) => ({
				key,
				text: PET_EARNED_TITLES[key].text,
			})),
			equipped: String(_id) === String(wornId),
			gender: petGender(pet),
			hunger: petHunger(pet.food),
			level: petLevel(pet.xp),
			litters: pet.litters ?? 0,
			name: pet.name,
			rarity: petRarity(pet.genes),
			restsUntil: unixOf(pet.restsUntil),
			species: pet.species,
			title: wornEarnedTitle(pet)?.key ?? "",
			unusual: unusualView(unusual) !== null,
		})),
		titles: titles.map(({ id, onPet, text }) => ({
			copy: id,
			onPet: onPet ?? "",
			text,
		})),
	};
}

/** One pet and its owner's user id, for the public page; null when there is none. */
export async function publicPet(
	id: string
): Promise<{ pet: PetView; userId: Id } | null> {
	const row = await InventoryItemModel.findOne(livePets({ _id: id }), {
		...PET_ROW_FIELDS,
		userId: 1,
	}).lean<PetRow & { userId: Id }>();
	if (!row) {
		return null;
	}
	const [items, titles] = await Promise.all([
		itemsOf([row]),
		wornPetTitles(row.userId, [row]),
	]);
	const item = items.get(String(row.itemId));
	const pet = item && petView(row, item, titles.get(String(row._id)) ?? null);
	return pet ? { pet, userId: row.userId } : null;
}

/** One pet of `userId` as they see it, read in the caller's transaction. */
export async function ownPet(
	userId: Id,
	id: Id,
	session: ClientSession
): Promise<OwnPet | null> {
	const row = await InventoryItemModel.findOne(
		livePets({ _id: id, userId }),
		PET_ROW_FIELDS,
		{ session }
	).lean<PetRow>();
	if (!row) {
		return null;
	}
	const item = await StoreItemModel.findById(row.itemId, null, {
		session,
	}).lean<StoreItemDoc>();
	const worn = await activePet(userId, session);
	const key = String(row._id);
	const title = (await wornPetTitles(userId, [row], session)).get(key) ?? null;
	const loadouts = await inLoadouts(userId, [row], session);
	return (
		item &&
		ownPetView(row, item, title, {
			equipped: String(worn) === key,
			inLoadout: loadouts.has(key),
		})
	);
}
