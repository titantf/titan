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
import type { mongoose } from "@hype/db";

import { countPetTask } from "../../challenges/pet-tasks";
import { changePet } from "../../inventory/item-gateway-pet";
import type { PetRow } from "../../inventory/pets/views";
import { activeSecondsOf } from "../../welcome-boost/start";
import type { PlayerState } from "../core/player-state";
import type { EventCtx } from "../core/registry";
import type { PlaytimeCount, PlaytimePay } from "../players-chat/playtime";
import { classTypeOf } from "./item-play";
import { perkOf, wornPet } from "./pet-perks";
import { petPresent } from "./pet-present";
import { countPlay } from "./play-clock";

const MINUTE = 60;

/** No pet, no play or AFK: the perks stop now. */
async function stopPerks(state: PlayerState): Promise<void> {
	const { accrual } = await state.load();
	if (accrual.petActiveAt !== undefined) {
		state.unsetAccrual("petActiveAt", "petActiveId");
	}
}

/** The whole minutes a report filled, and when the last of them was full. */
interface TakenMinutes {
	filledAt: Date;
	minutes: number;
}

/** Count the seconds of one report. */
async function takeMinutes(
	ctx: EventCtx,
	petId: mongoose.Types.ObjectId,
	active: number,
	{ afk, state, window }: PlaytimeCount
): Promise<TakenMinutes> {
	const { accrual } = await state.load();
	const { petActiveAt = 0, petSec = 0, petUntil = 0 } = accrual;
	const now = ctx.occurredAt.getTime();
	const { seconds: total, until } = countPlay(
		{ seconds: petSec, until: petUntil },
		{ active, now: ctx.occurredAt, window }
	);
	state.setAccrual({ petSec: total % MINUTE, petUntil: until });
	if (afk === 0) {
		state.setAccrual({
			petActiveAt: Math.max(petActiveAt, now),
			petActiveId: String(petId),
		});
	} else {
		state.unsetAccrual("petActiveAt", "petActiveId");
	}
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

/**
 * Playtime listener: XP, hunger and presents of the worn pet. It counts the
 * seconds, and returns what the full minutes give.
 */
export async function countPetPlay(
	ctx: EventCtx,
	played: PlaytimeCount
): Promise<PlaytimePay | undefined> {
	const { afk, className, state, team } = played;
	const { steamId, userId } = ctx;
	// As for the player's own XP: nothing on a developer's test server.
	if (!(steamId && userId) || ctx.server.trust === "dev") {
		return;
	}
	const active = activeSecondsOf({ ...team, afk });
	const row =
		active > 0 ? await wornPet(ctx, userId, classTypeOf(className)) : null;
	if (!row) {
		await stopPerks(state);
		return;
	}
	const { filledAt, minutes } = await takeMinutes(ctx, row._id, active, played);
	if (minutes === 0) {
		return;
	}
	return async () => {
		const pet = await growPet(ctx, { steamId, userId }, row, minutes);
		// The report comes up to 15 seconds after the minute: one played before a
		// Campaign ended still counts there, one played before it opened does not.
		await countPetTask(ctx, "pet_play", {
			amount: minutes,
			countsAt: filledAt,
		});
		if (afk === 0) {
			await petPresent(
				ctx,
				{ petId: row._id, steamId, userId },
				{ minutes, tenths: perkOf(pet, "present") }
			);
		}
	};
}
