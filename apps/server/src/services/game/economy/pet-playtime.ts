// Time played with a pet (#1608). Every playtime report of the game comes here,
// inside its own transaction: a minute on a team with a worn pet is one XP for
// the pet and makes it a little hungrier. AFK and spectator seconds count for
// nothing, and seconds that do not fill a minute wait for the next report.
//
// Never twice for the same minute: ./play-clock.ts, kept in `accrual.petSec`
// and `accrual.petUntil`.
//
// `accrual.petActiveAt` is the note ./pet-perks.ts reads: last seen playing
// with a pet, and `accrual.petActiveId` which one. One AFK second in a report
// takes both away.
//
// The same minutes count for contracts that ask for play with a pet (#2592).
import { petFoodAfter, petHunger } from "@hype/contracts/pets/care";
import { petLevel } from "@hype/contracts/pets/perks";
import { GamePlayerStateModel, type mongoose } from "@hype/db";

import { countPetTask } from "../../challenges/pet-tasks";
import { changePet } from "../../inventory/item-gateway-pet";
import type { PetRow } from "../../inventory/pets/views";
import { activeSecondsOf } from "../../welcome-boost/start";
import type { EventCtx } from "../core/registry";
import type { PlaytimeSeconds } from "../players-chat/playtime";
import { perkOf, wornPet } from "./pet-perks";
import { petPresent } from "./pet-present";
import { countPlay } from "./play-clock";

const MINUTE = 60;

interface PetAccrual {
	/** When they last played with a pet, not AFK (ms). */
	petActiveAt?: number;
	/** The pet they played with then. */
	petActiveId?: string;
	/** Seconds that did not fill a minute yet. */
	petSec?: number;
	/** Play time is counted up to here (ms). */
	petUntil?: number;
}

const NO_NOTE = { "accrual.petActiveAt": "", "accrual.petActiveId": "" };

/** No pet, no play or AFK: the perks stop now. */
async function stopPerks(ctx: EventCtx, steamId: string): Promise<void> {
	await GamePlayerStateModel.updateOne(
		{ "accrual.petActiveAt": { $exists: true }, steamId },
		{ $unset: NO_NOTE },
		{ session: ctx.session }
	);
}

/** The whole minutes a report filled, and when the last of them was full. */
interface TakenMinutes {
	filledAt: Date;
	minutes: number;
}

/** Count the seconds of one report. */
async function takeMinutes(
	ctx: EventCtx,
	{ petId, steamId }: { petId: mongoose.Types.ObjectId; steamId: string },
	seconds: { active: number; afk: number },
	window: { from: Date; to: Date }
): Promise<TakenMinutes> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 },
		{ session: ctx.session }
	).lean<{ accrual?: PetAccrual }>();
	const { petActiveAt = 0, petSec = 0, petUntil = 0 } = state?.accrual ?? {};
	const now = ctx.occurredAt.getTime();
	const { seconds: total, until } = countPlay(
		{ seconds: petSec, until: petUntil },
		{ active: seconds.active, now: ctx.occurredAt, window }
	);
	const playing = seconds.afk === 0;
	await GamePlayerStateModel.updateOne(
		{ steamId },
		{
			$set: {
				"accrual.petSec": total % MINUTE,
				"accrual.petUntil": until,
				...(playing
					? {
							"accrual.petActiveAt": Math.max(petActiveAt, now),
							"accrual.petActiveId": String(petId),
						}
					: {}),
				userId: ctx.userId,
			},
			$setOnInsert: { steamId },
			...(playing ? {} : { $unset: NO_NOTE }),
		},
		{ session: ctx.session, upsert: true }
	);
	// The seconds left over were played after the last full minute.
	const end = Math.min(window.to.getTime(), now);
	const start = Math.min(window.from.getTime(), end);
	return {
		filledAt: new Date(Math.max(start, end - (total % MINUTE) * 1000)),
		minutes: Math.floor(total / MINUTE),
	};
}

/** The pet after `minutes` of play; the game hears of it when it matters. */
async function growPet(
	ctx: EventCtx,
	{ steamId, userId }: { steamId: string; userId: mongoose.Types.ObjectId },
	row: PetRow,
	minutes: number
): Promise<PetRow["pet"]> {
	const { pet } = row;
	const grown = {
		...pet,
		food: petFoodAfter(pet.food, minutes),
		xp: pet.xp + minutes,
	};
	await changePet(
		row._id,
		userId,
		{ food: grown.food, xp: minutes },
		ctx.session
	);
	if (
		petLevel(grown.xp) !== petLevel(pet.xp) ||
		petHunger(grown.food) !== petHunger(pet.food)
	) {
		ctx.touch(steamId, "loadout");
	}
	return grown;
}

/** Playtime listener: XP, hunger and presents of the worn pet. */
export async function countPetPlay(
	ctx: EventCtx,
	{ afk, team, window }: PlaytimeSeconds & { window: { from: Date; to: Date } }
): Promise<void> {
	const { steamId, userId } = ctx;
	// As for the player's own XP: nothing on a developer's test server.
	if (!(steamId && userId) || ctx.server.trust === "dev") {
		return;
	}
	const active = activeSecondsOf({ ...team, afk });
	const row = active > 0 ? await wornPet(ctx, userId) : null;
	if (!row) {
		await stopPerks(ctx, steamId);
		return;
	}
	const { filledAt, minutes } = await takeMinutes(
		ctx,
		{ petId: row._id, steamId },
		{ active, afk },
		window
	);
	if (minutes === 0) {
		return;
	}
	const pet = await growPet(ctx, { steamId, userId }, row, minutes);
	// The report comes up to 15 seconds after the minute: one played before a
	// Campaign ended still counts there, one played before it opened does not.
	await countPetTask(ctx, "pet_play", { amount: minutes, countsAt: filledAt });
	if (afk === 0) {
		await petPresent(
			ctx,
			{ petId: row._id, steamId, userId },
			{ minutes, tenths: perkOf(pet, "present") }
		);
	}
}
