// Pet eggs found while playing (#2001): a roll of its own on top of what
// already drops, so nothing drops less than before. How often, and which egg:
// @hype/contracts/pets/egg-drops. One daily limit covers every source, and an
// egg is only given for play that our own servers report.
//
// To count them: events with `extra.petEggs`.
import {
	EGG_DROPS,
	EGG_PLAY_MINUTES,
	type EggSource,
	PET_EGGS_PER_DAY,
} from "@hype/contracts/pets/egg-drops";
import {
	PET_EGG_KEYS,
	type PetEggKey,
	petEggFunction,
} from "@hype/contracts/pets/eggs";
import {
	GamePlayerStateModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { pickWeighted, randomInt } from "@hype/db/lib/fair";
import { ITEMS_EGG_FOUND_NOTICE } from "@hype/game-contract";

import { activeSecondsOf } from "../../welcome-boost/start";
import { playPaysNothing } from "../core/idle-server";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import type { PlaytimeCount, PlaytimePay } from "../players-chat/playtime";
import { utcDayKey } from "./clock";
import { isLucky } from "./pet-luck";
import { petTenths } from "./pet-perks";
import { countPlay } from "./play-clock";

const PLAY_SECONDS = EGG_PLAY_MINUTES * 60;

interface EggAccrual {
	/** The UTC day of `petEggs`. */
	petEggDay?: string;
	/** Eggs found on that day. */
	petEggs?: number;
}

export interface FoundEgg {
	itemId: ObjectId;
	key: PetEggKey;
	name: string;
	quality: string;
}

/** What decides a drop; tests give their own. */
export interface EggDraws {
	/** Which egg. */
	pick: (source: EggSource) => PetEggKey;
	roll: (min: number, max: number) => number;
}

const DRAWS: EggDraws = {
	pick: (source) =>
		pickWeighted(PET_EGG_KEYS, (key) => EGG_DROPS[source].weights[key]),
	roll: randomInt,
};

async function accrualOf(
	steamId: string,
	session: mongoose.ClientSession
): Promise<EggAccrual> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 },
		{ session }
	).lean<{ accrual?: EggAccrual }>();
	return state?.accrual ?? {};
}

/** Take one of today's eggs; false when the player found all of them. */
async function claimToday(
	steamId: string,
	at: Date,
	session: mongoose.ClientSession
): Promise<boolean> {
	const day = utcDayKey(at);
	const { petEggDay, petEggs = 0 } = await accrualOf(steamId, session);
	const found = petEggDay === day ? petEggs : 0;
	if (found >= PET_EGGS_PER_DAY) {
		return false;
	}
	await GamePlayerStateModel.updateOne(
		{ steamId },
		{
			$set: { "accrual.petEggDay": day, "accrual.petEggs": found + 1 },
			$setOnInsert: { steamId },
		},
		{ session, upsert: true }
	);
	return true;
}

/**
 * The egg one player finds, if any. `luck` is asked only when the first roll
 * fails. The caller gives the egg, in the same transaction. Null too while the
 * catalogue does not have the egg.
 */
export async function rollEgg(
	player: { luck?: () => Promise<number>; steamId: string },
	source: EggSource,
	{ at, session }: { at: Date; session: mongoose.ClientSession },
	draws: EggDraws = DRAWS
): Promise<FoundEgg | null> {
	const { oneIn } = EGG_DROPS[source];
	const hit = () => draws.roll(0, oneIn) === 0;
	const lucky = async () =>
		isLucky((await player.luck?.()) ?? 0, draws.roll) && hit();
	if (!(hit() || (await lucky()))) {
		return null;
	}
	const key = draws.pick(source);
	const item = await StoreItemModel.findOne(
		{ function: petEggFunction(key), retiredAt: null },
		{ name: 1, quality: 1 },
		{ session }
	).lean();
	if (!(item && (await claimToday(player.steamId, at, session)))) {
		return null;
	}
	return {
		itemId: item._id,
		key,
		name: item.name,
		quality: item.quality ?? "Common",
	};
}

/**
 * One chance of an egg for each of these players. The game tells the player,
 * and everyone on the server about the rarest ones (titan-players/eggs.sp).
 */
export async function dropEggs(
	ctx: EventCtx,
	source: EggSource,
	steamIds: Iterable<string>,
	draws: EggDraws = DRAWS
): Promise<(FoundEgg & { steamId: string })[]> {
	const drops: (FoundEgg & { steamId: string })[] = [];
	if (ctx.server.trust !== "official" || playPaysNothing(ctx.server)) {
		return drops;
	}
	const { receivedAt: at, session } = ctx;
	for (const steamId of new Set(steamIds)) {
		// biome-ignore lint/performance/noAwaitInLoops: grants are ordered inside one transaction
		const profile = await ProfileModel.findOne(
			{ steamId },
			{ userId: 1 },
			{ session }
		).lean<{ userId?: ObjectId }>();
		const userId = profile?.userId;
		const egg = userId
			? await rollEgg(
					{ luck: () => petTenths(ctx, userId, "luck"), steamId },
					source,
					{ at, session },
					draws
				)
			: null;
		if (!(userId && egg)) {
			continue;
		}
		await ctx.rewards.grant(
			userId,
			[
				{
					// The chat line is not the new items window: that still shows it.
					found: { method: "drop", untold: true },
					itemRef: String(egg.itemId),
					kind: "item",
					qty: 1,
				},
			],
			{ reason: "loot:petEgg" }
		);
		ctx.notice(steamId, ITEMS_EGG_FOUND_NOTICE, {
			name: egg.name,
			quality: egg.quality,
			source,
		});
		drops.push({ ...egg, steamId });
	}
	if (drops.length > 0) {
		ctx.audit({
			petEggs: drops.map(({ key, steamId }) => ({ key, source, steamId })),
		});
	}
	return drops;
}

/**
 * Playtime listener: one chance for every EGG_PLAY_MINUTES of active play. It
 * counts the seconds, and returns the chance when one is due.
 */
export async function countEggPlay(
	ctx: EventCtx,
	{ afk, state, team, window }: PlaytimeCount,
	draws: EggDraws = DRAWS
): Promise<PlaytimePay | undefined> {
	const { steamId, userId } = ctx;
	const active = activeSecondsOf({ ...team, afk });
	if (
		!(steamId && userId && active > 0) ||
		ctx.server.trust !== "official" ||
		playPaysNothing(ctx.server)
	) {
		return;
	}
	const { petEggSec = 0, petEggUntil = 0 } = (await state.load()).accrual;
	const clock = countPlay(
		{ seconds: petEggSec, until: petEggUntil },
		{ active, now: ctx.occurredAt, window }
	);
	// One chance per report: what is left over counts for the next one.
	const due = clock.seconds >= PLAY_SECONDS;
	state.setAccrual({
		petEggSec: due ? clock.seconds - PLAY_SECONDS : clock.seconds,
		petEggUntil: clock.until,
	});
	if (!due) {
		return;
	}
	return async () => {
		await dropEggs(ctx, "play", [steamId], draws);
	};
}
