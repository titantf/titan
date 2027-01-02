// The state of one pet stadium (#3613). Everything that changes one takes it
// first (`takeStadium`, whose write makes two changes at once go one after the
// other), then brings it up to date (`settleStadium`), and writes it at the end
// (`saveStadium`), all in one transaction.
import {
	STADIUM,
	STADIUM_HOUR_MS,
	type StadiumHolderKind,
	stadiumFood,
	stadiumLimits,
	stadiumPay,
} from "@hype/contracts/pets/stadiums";
import {
	type mongoose,
	PetStadiumDayModel,
	PetStadiumModel,
	PetStadiumPickModel,
	PetStadiumReignModel,
} from "@hype/db";

import { InventoryError } from "../errors";
import { changePet } from "../item-gateway-pet";
import { returnHome } from "../item-gateway-trip";
import type { ClientSession, Id } from "../items";
import type { BredPetRow } from "./bred-pets";
import { tellHome } from "./stadium-notices";

type ObjectId = mongoose.Types.ObjectId;

/** A pet in a stadium. */
export interface StadiumPetRow extends BredPetRow {
	food: number;
	foodAt: Date;
	homeAt: Date;
	name: string;
	paidHours: number;
	placedAt: Date;
	stats: { attack: number; defence: number; health: number };
	userId: ObjectId;
}

export interface StadiumDoc {
	_id: ObjectId;
	heldSince: Date | null;
	holder: string | null;
	/** Missing in a stadium that nobody lost yet. */
	losers?: { holder: string; until: Date }[];
	map: string;
	pets: StadiumPetRow[];
	protectedUntil: Date | null;
	slot: number | null;
}

/** Who can hold a stadium: a guild, or a player on their own. */
export interface StadiumClaimant {
	guild: { _id: ObjectId; name: string } | null;
	key: string;
	kind: StadiumHolderKind;
	userId: ObjectId;
}

export const guildKey = (guildId: Id): string => `guild:${guildId}`;
export const playerKey = (userId: Id): string => `user:${userId}`;

/** The UTC day of a date, as the pay rows name it. */
export const payDay = (at: Date): string => at.toISOString().slice(0, 10);

export const foodOf = ({ food, foodAt }: StadiumPetRow, now: Date): number =>
	stadiumFood(food, foodAt, now);

/** Until when a holder with one of these keys cannot come back, or null. */
export const barredUntil = (
	{ losers = [] }: Pick<StadiumDoc, "losers">,
	keys: readonly string[],
	now: Date
): Date | null =>
	losers.findLast(({ holder, until }) => until > now && keys.includes(holder))
		?.until ?? null;

/** Take the stadium of `map` for this transaction; null when it has none yet. */
export const takeStadium = (
	map: string,
	session: ClientSession
): Promise<StadiumDoc | null> =>
	PetStadiumModel.findOneAndUpdate(
		{ map },
		{ $inc: { rev: 1 } },
		{ returnDocument: "after", session }
	).lean<StadiumDoc>();

/**
 * Add what a pet earned to its owner's day, up to what a day can bring. What
 * comes after that day is paid goes to `today`.
 */
async function earn(
	userId: ObjectId,
	{ cents, day }: { cents: number; day: string },
	today: string,
	session: ClientSession
): Promise<void> {
	const row = await PetStadiumDayModel.findOne(
		{ day, userId },
		{ cents: 1, open: 1 },
		{ session }
	).lean<{ cents: number; open: boolean }>();
	const more = Math.min(cents, STADIUM.dayCents - (row?.cents ?? 0));
	if (more <= 0) {
		return;
	}
	if (row?.open === false && day !== today) {
		await earn(userId, { cents: more, day: today }, today, session);
		return;
	}
	await PetStadiumDayModel.updateOne(
		{ day, userId },
		{ $inc: { cents: more }, $setOnInsert: { open: true } },
		{ session, upsert: true }
	);
}

/** What the hours `from` up to `to` of a pet bring, by the UTC day each ends in. */
function centsByDay(
	placedAt: Date,
	from: number,
	to: number
): Map<string, number> {
	const days = new Map<string, number>();
	for (let hour = from; hour < to; hour += 1) {
		const end = placedAt.getTime() + (hour + 1) * STADIUM_HOUR_MS;
		// An hour that ends at 00:00 is the last one of the day before.
		const day = payDay(new Date(end - 1));
		days.set(day, (days.get(day) ?? 0) + stadiumPay(hour, hour + 1));
	}
	return days;
}

/** The days of these on which `map` was a stadium of the day. */
async function doubleDays(
	map: string,
	days: readonly string[],
	session: ClientSession
): Promise<Set<string>> {
	const picks = await PetStadiumPickModel.find(
		{ day: { $in: days }, map },
		{ day: 1 },
		{ session }
	).lean<{ day: string }[]>();
	return new Set(picks.map(({ day }) => day));
}

/** Count the full hours a pet stayed in the stadium of `map` that are not paid yet. */
async function payHours(
	pet: StadiumPetRow,
	map: string,
	now: Date,
	session: ClientSession
): Promise<void> {
	const until = Math.min(now.getTime(), pet.homeAt.getTime());
	const hours = Math.floor((until - pet.placedAt.getTime()) / STADIUM_HOUR_MS);
	if (hours > pet.paidHours) {
		const days = centsByDay(pet.placedAt, pet.paidHours, hours);
		const double = await doubleDays(map, [...days.keys()], session);
		for (const [day, usual] of days) {
			const cents = double.has(day) ? usual * STADIUM.dayMapPay : usual;
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await earn(pet.userId, { cents, day }, payDay(now), session);
		}
		pet.paidHours = hours;
	}
}

/** The pets of these owners go home, with the food they have left. */
export async function sendHome(
	stadium: StadiumDoc,
	leaves: (pet: StadiumPetRow) => boolean,
	now: Date,
	session: ClientSession
): Promise<StadiumPetRow[]> {
	const gone = stadium.pets.filter(leaves);
	for (const pet of gone) {
		const at = pet.homeAt < now ? pet.homeAt : now;
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		const home = await returnHome("stadium", stadium._id, session, pet.userId);
		for (const { inventoryId } of home) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await changePet(
				inventoryId,
				pet.userId,
				{ food: foodOf(pet, at) },
				session
			);
		}
	}
	stadium.pets = stadium.pets.filter((pet) => !gone.includes(pet));
	if (stadium.holder && stadium.pets.length === 0) {
		await endReign(stadium, now, session);
	}
	return gone;
}

/** Nobody holds it any more. */
async function endReign(
	stadium: StadiumDoc,
	now: Date,
	session: ClientSession
): Promise<void> {
	await PetStadiumReignModel.updateOne(
		{ map: stadium.map, to: null },
		{ $set: { to: now } },
		{ session }
	);
	stadium.heldSince = null;
	stadium.holder = null;
	stadium.protectedUntil = null;
	stadium.slot = null;
}

/**
 * Bring a stadium up to `now`: count what its pets earned, and send those home
 * that have no food left or stayed long enough.
 */
export async function settleStadium(
	stadium: StadiumDoc,
	now: Date,
	session: ClientSession
): Promise<void> {
	for (const pet of stadium.pets) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		await payHours(pet, stadium.map, now, session);
	}
	const gone = await sendHome(
		stadium,
		(pet) => pet.homeAt <= now,
		now,
		session
	);
	await tellHome(gone, stadium.map, session);
}

const stadiumLimit = (most: number) =>
	new InventoryError(
		409,
		"STADIUM_LIMIT",
		`You hold ${most} stadiums already, and that is the most. Call your pets back from one first.`
	);

/** A free place for one more stadium of `claimant`; refused when there is none. */
export async function freeSlot(
	{ key, kind }: StadiumClaimant,
	session: ClientSession
): Promise<number> {
	const most = stadiumLimits(kind).stadiums;
	const held = await PetStadiumModel.find(
		{ holder: key },
		{ slot: 1 },
		{
			session,
		}
	).lean<{ slot: number }[]>();
	const taken = new Set(held.map((row) => row.slot));
	const slot = Array.from({ length: most }, (_, i) => i).find(
		(i) => !taken.has(i)
	);
	if (slot === undefined) {
		throw stadiumLimit(most);
	}
	return slot;
}

/** Give the empty stadium to `claimant`, who then puts a pet in. */
export async function startReign(
	stadium: StadiumDoc,
	claimant: StadiumClaimant,
	now: Date,
	session: ClientSession
): Promise<void> {
	const { guild, key, userId } = claimant;
	const slot = await freeSlot(claimant, session);
	stadium.heldSince = now;
	stadium.holder = key;
	stadium.slot = slot;
	stadium.protectedUntil = new Date(
		now.getTime() + STADIUM.protectedMinutes * 60_000
	);
	await PetStadiumReignModel.create(
		[
			{
				from: now,
				guildId: guild?._id ?? null,
				guildName: guild?.name ?? "",
				map: stadium.map,
				userId: guild ? null : userId,
			},
		],
		{ session }
	);
}

/** The next moment a pet earns something or goes home. */
const dueAtOf = (pets: readonly StadiumPetRow[]): Date | null =>
	pets.length === 0
		? null
		: new Date(
				Math.min(
					...pets.map(({ homeAt, paidHours, placedAt }) =>
						Math.min(
							homeAt.getTime(),
							placedAt.getTime() + (paidHours + 1) * STADIUM_HOUR_MS
						)
					)
				)
			);

export async function saveStadium(
	stadium: StadiumDoc,
	session: ClientSession
): Promise<void> {
	const {
		heldSince,
		holder,
		losers = [],
		pets,
		protectedUntil,
		slot,
	} = stadium;
	await PetStadiumModel.updateOne(
		{ _id: stadium._id },
		{
			$set: {
				dueAt: dueAtOf(pets),
				heldSince,
				holder,
				losers,
				pets,
				protectedUntil,
				slot,
			},
		},
		{ session }
	);
}
