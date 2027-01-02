// The `game_player_states` row of the player of one event (#4610): read once and
// saved once for everything in the event that counts play time, instead of once
// for each part.
//
// A save writes only the fields that were set here, never the whole `accrual`,
// so what others put in the same row in the same transaction (the parts of an
// XP point, the present of a pet) stays. Each field has one part that sets it.
// `daily` is one value that other code reads and writes too: whoever sets it
// must save before such code runs. After a save the row is read again when
// somebody asks for it.
import { GamePlayerStateModel } from "@hype/db";

import type { EventCtx } from "./registry";

/** What the parts that count play time keep in `accrual`. */
export interface PlayerAccrual {
	/** When the player last said that they see ads (ms). */
	adsSeenAt?: number;
	/** The leftover of the old AFK share (before #799). */
	afkXpSec?: number;
	/** Auto seed XP granted on `econDay` (#1691). */
	autoSeedXpToday?: number;
	econDay?: string;
	econSeconds?: number;
	gemSec?: number;
	/** The play time of items is counted up to here (ms). */
	itemUntil?: number;
	/** XP that waits for the worn items. */
	itemXp?: number;
	luckySec?: number;
	/** When they last played with a pet, not AFK (ms). */
	petActiveAt?: number;
	/** The pet they played with then. */
	petActiveId?: string;
	/** Active seconds towards the next chance of an egg. */
	petEggSec?: number;
	/** Play time for eggs is counted up to here (ms). */
	petEggUntil?: number;
	/** Seconds with a pet that did not fill a minute yet. */
	petSec?: number;
	/** Play time with a pet is counted up to here (ms). */
	petUntil?: number;
	/** Active seconds on the map of a stadium they hold, not handed on yet (#6994). */
	stadiumSec?: number;
	/** Play time for that stadium is counted up to here (ms). */
	stadiumUntil?: number;
	/** Base "Time Played" XP granted on `econDay` (#199). */
	timeXpToday?: number;
	xpSec?: number;
}

/** What the caps per day counted so far. */
export interface PlayerDay {
	day?: string;
	totals?: Record<string, number>;
}

export interface PlayerState {
	/** The row as it was found, without what was set since. Read once. */
	load: () => Promise<{ accrual: PlayerAccrual; daily: PlayerDay }>;
	/** Write what was set, in one update; nothing when nothing was. */
	save: () => Promise<void>;
	setAccrual: (fields: PlayerAccrual) => void;
	setDaily: (daily: Required<PlayerDay>) => void;
	unsetAccrual: (...fields: (keyof PlayerAccrual)[]) => void;
}

/** The row of the event's player, for this one run of its transaction. */
export function playerStateOf(ctx: EventCtx): PlayerState {
	const steamId = ctx.steamId as string;
	let found: Awaited<ReturnType<PlayerState["load"]>> | null = null;
	let set: Record<string, unknown> = {};
	let unset: Record<string, string> = {};
	return {
		load: async () => {
			if (found) {
				return found;
			}
			const row = await GamePlayerStateModel.findOne(
				{ steamId },
				{ accrual: 1, daily: 1 },
				{ session: ctx.session }
			).lean<{ accrual?: PlayerAccrual; daily?: PlayerDay }>();
			found = { accrual: row?.accrual ?? {}, daily: row?.daily ?? {} };
			return found;
		},
		save: async () => {
			const removes = Object.keys(unset).length > 0;
			if (!removes && Object.keys(set).length === 0) {
				return;
			}
			const update = {
				$set: { ...set, userId: ctx.userId },
				$setOnInsert: { steamId },
				...(removes ? { $unset: unset } : {}),
			};
			found = null;
			set = {};
			unset = {};
			await GamePlayerStateModel.updateOne({ steamId }, update, {
				session: ctx.session,
				upsert: true,
			});
		},
		setAccrual: (fields) => {
			for (const [field, value] of Object.entries(fields)) {
				set[`accrual.${field}`] = value;
			}
		},
		setDaily: (daily) => {
			set.daily = daily;
		},
		unsetAccrual: (...fields) => {
			for (const field of fields) {
				unset[`accrual.${field}`] = "";
			}
		},
	};
}
