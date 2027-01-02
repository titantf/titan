// Pet expeditions (#3612): pets leave for a map and are back some hours later.
// The trip is worked out when they leave and kept in the database, so a restart
// changes nothing, and the change of its state pays it once. The rules are in
// @hype/contracts/pets/expeditions; what the site shows is in ./expedition-views.
import type { FoundSurface } from "@hype/contracts/found";
import { petPower } from "@hype/contracts/pets/battle";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import {
	EXPEDITION_BACK_NOTICE,
	EXPEDITION_EGGS_PER_DAY,
	EXPEDITION_MAX_TRIPS,
	expeditionBackHref,
	expeditionChance,
	expeditionFood,
	expeditionPlace,
	openPlaces,
} from "@hype/contracts/pets/expeditions";
import type {
	CallBackExpeditionResponse,
	CollectExpeditionResponse,
	SendPetsRequest,
	SendPetsResponse,
} from "@hype/contracts/pets/expeditions-api";
import { petMood } from "@hype/contracts/pets/genes";
import { mongoose, PetExpeditionModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomFloat } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import { ITEMS_TRIP_BACK_NOTICE } from "@hype/game-contract";

import { notify } from "../../core/notifications";
import { queuePlayerPush } from "../../game/core/player-push";
import { InventoryError, itemNotFound } from "../errors";
import { itemRefs, recordUnboxed } from "../found";
import { changePet } from "../item-gateway-pet";
import { holdPet, returnHome, TRIP_REF } from "../item-gateway-trip";
import { type ClientSession, grantItems, type Id, type Owner } from "../items";
import { pruneLoadout } from "../loadout";
import { bredPetOf } from "./bred-pets";
import { rollTrip } from "./expedition-rolls";
import { type TripRow, tripItems, tripView } from "./expedition-views";
import { readyPets } from "./ready-pets";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const busy = () =>
	new InventoryError(
		409,
		"EXPEDITION_BUSY",
		`You have ${EXPEDITION_MAX_TRIPS} expeditions already. Collect one first.`
	);

/** The first of the player's places for a trip that is free. */
async function freeSlot(userId: Id, session: ClientSession): Promise<number> {
	const trips = await PetExpeditionModel.find(
		{ state: "away", userId },
		{ slot: 1 },
		{ session }
	).lean<{ slot: number }[]>();
	const taken = new Set(trips.map(({ slot }) => slot));
	for (let slot = 0; slot < EXPEDITION_MAX_TRIPS; slot += 1) {
		if (!taken.has(slot)) {
			return slot;
		}
	}
	throw busy();
}

/**
 * Whether the UTC day the trip is planned to end on still has room for an egg.
 * Play brings pets home sooner (#6995), and that changes nothing here.
 */
async function dayHasRoom(
	userId: Id,
	dueAt: Date,
	session: ClientSession
): Promise<boolean> {
	const day = Math.floor(dueAt.getTime() / DAY_MS) * DAY_MS;
	const thatDay = { $gte: new Date(day), $lt: new Date(day + DAY_MS) };
	const eggs = await PetExpeditionModel.countDocuments(
		{
			$or: [{ dueAt: thatDay }, { dueAt: null, returnsAt: thatDay }],
			"rewards.egg": { $ne: null },
			state: { $ne: "called" },
			userId,
		},
		{ session }
	);
	return eggs < EXPEDITION_EGGS_PER_DAY;
}

/** Send pets out. All of it happens or nothing does. */
export async function sendPets(
	owner: Owner,
	{ hours, petIds, place: key }: SendPetsRequest,
	now = new Date()
): Promise<SendPetsResponse> {
	const leave = async (session: ClientSession): Promise<SendPetsResponse> => {
		const { steamId } = owner;
		const userId = new mongoose.Types.ObjectId(String(owner.userId));
		const place = expeditionPlace(key);
		if (!openPlaces(now).includes(place)) {
			throw new InventoryError(
				409,
				"EXPEDITION_CLOSED",
				`${place.name} is not open today. Pick another map.`
			);
		}
		const slot = await freeSlot(userId, session);
		const pets = await readyPets(
			userId,
			petIds,
			expeditionFood(hours),
			now,
			session
		);
		const dueAt = new Date(now.getTime() + hours * HOUR_MS);
		const chancePct = expeditionChance(
			place,
			pets.map(({ pet }) => ({
				mood: petMood(pet.genes),
				power: petPower(petBattleStats(pet)),
			}))
		);
		const trip: TripRow = {
			_id: new mongoose.Types.ObjectId(),
			chancePct,
			dueAt,
			hours,
			leftAt: now,
			pets: pets.map((row) => ({
				...bredPetOf(row),
				name: row.pet.name ?? "",
			})),
			place: place.key,
			returnsAt: dueAt,
			...rollTrip(randomFloat, {
				canFindEgg: await dayHasRoom(userId, dueAt, session),
				chancePct,
				hours,
				now,
				pets,
				place,
			}),
		};
		await PetExpeditionModel.create(
			[{ ...trip, slot, state: "away", steamId, userId }],
			{ session }
		);
		const eaten = expeditionFood(hours);
		for (const { _id, pet } of pets) {
			// The stored food can be a part of 1 less than what is shown and asked for.
			const food = Math.max(0, pet.food - eaten);
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await changePet(_id, userId, { food }, session);
			if (!(await holdPet("expedition", userId, _id, trip._id, session))) {
				throw itemNotFound();
			}
		}
		await pruneLoadout(userId, {
			itemIds: pets.map(({ itemId }) => itemId),
			session,
		});
		return { now: now.toISOString(), trip: await tripView(trip, now, session) };
	};
	try {
		return await withTransaction(leave);
	} catch (error) {
		// Two trips took the same place at the same moment: the index keeps one.
		throw isDuplicateKeyError(error) ? busy() : error;
	}
}

/** Why this trip cannot be collected or called back, for the player. */
async function refusal(
	userId: Id,
	tripId: Id,
	session: ClientSession
): Promise<InventoryError> {
	const trip = await PetExpeditionModel.findOne(
		{ _id: tripId, userId },
		{ returnsAt: 1, state: 1 },
		{ session }
	).lean();
	if (!trip) {
		return itemNotFound();
	}
	return trip.state === "away"
		? new InventoryError(
				409,
				"EXPEDITION_NOT_BACK",
				"Your pets are not back yet."
			)
		: new InventoryError(
				409,
				"EXPEDITION_COLLECTED",
				"This expedition is over already."
			);
}

/** Take the rewards and the pets of a trip that is back, once; `surface` shows what was found. */
export async function collectTrip(
	owner: Owner,
	tripId: Id,
	now = new Date(),
	surface: FoundSurface = "web"
): Promise<CollectExpeditionResponse> {
	return await withTransaction(async (session) => {
		const { userId } = owner;
		const trip = await PetExpeditionModel.findOneAndUpdate(
			{ _id: tripId, returnsAt: { $lte: now }, state: "away", userId },
			{ $set: { collectedAt: now, state: "back" } },
			{ session }
		).lean<TripRow>();
		if (!trip) {
			throw await refusal(userId, tripId, session);
		}
		const { credits, xp } = trip.rewards;
		for (const { inventoryId } of await returnHome(
			"expedition",
			trip._id,
			session
		)) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await changePet(inventoryId, userId, { xp }, session);
		}
		for (const { count, item } of await tripItems(trip.rewards, session)) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			const ids = await grantItems(owner, item._id, count, session, {
				cause: {
					activity: "pet-expedition",
					origin: "reward",
					ref: { id: String(trip._id), type: TRIP_REF },
				},
			});
			await recordUnboxed(owner, itemRefs(ids, item._id), surface, session);
		}
		const balance = await credit(userId, "credits", credits, {
			meta: { hours: trip.hours, place: trip.place, success: trip.success },
			reason: "inventory.pet-expedition",
			ref: { id: trip._id, type: TRIP_REF },
			session,
		});
		return { balance, trip: await tripView(trip, now, session) };
	});
}

/** Bring the pets home before the trip is over: no reward, and the food is gone. */
export async function callBackTrip(
	owner: Owner,
	tripId: Id,
	now = new Date()
): Promise<CallBackExpeditionResponse> {
	return await withTransaction(async (session) => {
		const { userId } = owner;
		const trip = await PetExpeditionModel.findOneAndUpdate(
			{ _id: tripId, returnsAt: { $gt: now }, state: "away", userId },
			{ $set: { collectedAt: now, state: "called" } },
			{ session }
		).lean<TripRow>();
		if (!trip) {
			const why = await refusal(userId, tripId, session);
			throw why.code === "EXPEDITION_NOT_BACK"
				? new InventoryError(
						409,
						"EXPEDITION_BACK",
						"Your pets are back already. Collect what they found."
					)
				: why;
		}
		await returnHome("expedition", trip._id, session);
		return { id: String(trip._id) };
	});
}

/** Tell every player whose pets are back, once. Returns how many were told. */
export async function tellReturnedPets(
	signal: AbortSignal,
	now = new Date()
): Promise<number> {
	const tellOne = () =>
		withTransaction(async (session) => {
			const trip = await PetExpeditionModel.findOneAndUpdate(
				{ noticeAt: null, returnsAt: { $lte: now }, state: "away" },
				{ $set: { noticeAt: now } },
				{ session }
			).lean<TripRow & { steamId: string; userId: mongoose.Types.ObjectId }>();
			if (!trip) {
				return false;
			}
			const { name: place } = expeditionPlace(trip.place);
			await notify(
				{
					category: "items",
					href: expeditionBackHref(String(trip._id)),
					message: `Your pets are back from ${place}. Collect what they found.`,
					recipientId: trip.userId,
					title: "Your pets are back",
					type: EXPEDITION_BACK_NOTICE,
				},
				session
			);
			// A chat line too, while they play on one of our servers (#6995).
			await queuePlayerPush(
				{
					hot: [],
					notice: { data: { place }, kind: ITEMS_TRIP_BACK_NOTICE },
					steamId: trip.steamId,
				},
				session,
				now
			);
			return true;
		});
	let told = 0;
	// biome-ignore lint/performance/noAwaitInLoops: one trip and its notification at a time
	while (!signal.aborted && (await tellOne())) {
		told += 1;
	}
	return told;
}
