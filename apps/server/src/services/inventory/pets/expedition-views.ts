// What the site shows of a player's pet expeditions (#3612). What a trip gives
// is in the database from the start and stays out of the answer until the pets
// are back.
import { PET_FOOD_KEYS } from "@hype/contracts/pets/care";
import { PET_EGG_KEYS, petEggFunction } from "@hype/contracts/pets/eggs";
import { expeditionPlace } from "@hype/contracts/pets/expeditions";
import type {
	Expedition,
	ExpeditionResult,
	ExpeditionsResponse,
} from "@hype/contracts/pets/expeditions-api";
import { type mongoose, PetExpeditionModel, StoreItemModel } from "@hype/db";

import { toItemDefView } from "../catalog";
import type { ClientSession, Id, StoreItemDoc } from "../items";
import { type BredPetRow, familyPet } from "./bred-pets";
import type { TripRewards } from "./expedition-rolls";
import { foodItems } from "./stock";

/** Collected trips the page lists under the ones that are out. */
const RECENT_TRIPS = 5;

export interface TripRow {
	_id: mongoose.Types.ObjectId;
	chancePct: number;
	hours: number;
	leftAt: Date;
	log: string[];
	pets: (BredPetRow & { name: string })[];
	place: string;
	returnsAt: Date;
	rewards: TripRewards;
	success: boolean;
}

/** The items of a trip with how many; one the shop has no more is left out. */
export async function tripItems(
	{ egg, foods }: TripRewards,
	session?: ClientSession
): Promise<{ count: number; item: StoreItemDoc }[]> {
	const found: { count: number; item: StoreItemDoc }[] = [];
	for (const key of PET_FOOD_KEYS) {
		const count = foods.filter((food) => food === key).length;
		// biome-ignore lint/performance/noAwaitInLoops: a trip brings back one kind of food
		const [item] = count > 0 ? await foodItems(key, session) : [];
		if (item) {
			found.push({ count, item });
		}
	}
	const eggKey = PET_EGG_KEYS.find((key) => key === egg);
	const eggItem = eggKey
		? await StoreItemModel.findOne(
				{ function: petEggFunction(eggKey), retiredAt: null },
				null,
				{ session }
			).lean<StoreItemDoc>()
		: null;
	return eggItem ? [...found, { count: 1, item: eggItem }] : found;
}

async function resultOf(
	{ log, rewards, success }: TripRow,
	session?: ClientSession
): Promise<ExpeditionResult> {
	const items = await tripItems(rewards, session);
	return {
		credits: rewards.credits,
		items: items.map(({ count, item }) => ({
			count,
			item: toItemDefView(item),
		})),
		log,
		success,
		xp: rewards.xp,
	};
}

export async function tripView(
	trip: TripRow,
	now: Date,
	session?: ClientSession
): Promise<Expedition> {
	return {
		chancePct: trip.chancePct,
		hours: trip.hours,
		id: String(trip._id),
		leftAt: trip.leftAt.toISOString(),
		pets: trip.pets.flatMap((pet) =>
			familyPet(pet, new Map([[pet.serial, pet.name]]))
		),
		place: expeditionPlace(trip.place).key,
		result: trip.returnsAt > now ? null : await resultOf(trip, session),
		returnsAt: trip.returnsAt.toISOString(),
	};
}

/** The trips of `userId` that are out or wait for them, and the last ones. */
export async function myExpeditions(
	userId: Id,
	now = new Date()
): Promise<ExpeditionsResponse> {
	const [away, back, withEgg] = await Promise.all([
		PetExpeditionModel.find({ state: "away", userId })
			.sort({ slot: 1 })
			.lean<TripRow[]>(),
		PetExpeditionModel.find({ state: "back", userId })
			.sort({ leftAt: -1 })
			.limit(RECENT_TRIPS)
			.lean<TripRow[]>(),
		PetExpeditionModel.findOne(
			{
				returnsAt: { $lte: now },
				"rewards.egg": { $ne: null },
				state: { $ne: "called" },
				userId,
			},
			{ returnsAt: 1 }
		)
			.sort({ returnsAt: -1 })
			.lean<Pick<TripRow, "returnsAt">>(),
	]);
	const [trips, recent] = await Promise.all(
		[away, back].map((rows) =>
			Promise.all(rows.map((row) => tripView(row, now)))
		)
	);
	return {
		eggFoundAt: withEgg?.returnsAt.toISOString() ?? null,
		now: now.toISOString(),
		recent: recent ?? [],
		trips: trips ?? [],
	};
}
