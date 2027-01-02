// What the site shows of a player's pet expeditions (#3612). What a trip gives
// is in the database from the start and stays out of the answer until the pets
// are back.
import { PET_FOOD_KEYS } from "@hype/contracts/pets/care";
import { PET_EGG_KEYS, petEggFunction } from "@hype/contracts/pets/eggs";
import { eventsSoFar } from "@hype/contracts/pets/expedition-log";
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
	/** When they would be back without play; older trips have none. */
	dueAt?: Date;
	hours: number;
	leftAt: Date;
	log: string[];
	pets: (BredPetRow & { name: string })[];
	place: string;
	playedMinutes?: number;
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
	const isBack = trip.returnsAt <= now;
	return {
		chancePct: trip.chancePct,
		events: isBack ? [] : eventsSoFar(trip.log, trip, now),
		hours: trip.hours,
		id: String(trip._id),
		leftAt: trip.leftAt.toISOString(),
		pets: trip.pets.flatMap((pet) =>
			familyPet(pet, new Map([[pet.serial, pet.name]]))
		),
		place: expeditionPlace(trip.place).key,
		playedMinutes: trip.playedMinutes ?? 0,
		result: isBack ? await resultOf(trip, session) : null,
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
			{ dueAt: 1, returnsAt: 1 }
		)
			.sort({ dueAt: -1, returnsAt: -1 })
			.lean<Pick<TripRow, "dueAt" | "returnsAt">>(),
	]);
	const [trips, recent] = await Promise.all(
		[away, back].map((rows) =>
			Promise.all(rows.map((row) => tripView(row, now)))
		)
	);
	return {
		eggFoundAt: (withEgg?.dueAt ?? withEgg?.returnsAt)?.toISOString() ?? null,
		now: now.toISOString(),
		recent: recent ?? [],
		trips: trips ?? [],
	};
}
