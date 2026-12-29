// Items that gain levels while they are equipped (#300): a second on a team is
// 1 XP and a player kill 30 (@hype/contracts/item-xp-rules) for every item in
// the active loadout, as the class they play. It is counted from what the game
// servers send anyway, inside the event's own transaction: the playtime reports
// and the `xp:kill` counters, whose rate the foundation has already capped.
//
// Cheap for every player: a report adds to one number (`accrual.itemXp`), and
// only every five minutes of play that number is spent on the worn copies,
// which are read then and written in one write.
//
// No XP while AFK or watching, for a kill on or by an AFK player, on idle
// servers and on servers that are not our own. Never twice for the same
// second: a report sent again is not run again, and `accrual.itemUntil` is how
// far a player's time has been counted, so two sessions share the clock.
import {
	ITEM_XP_PER_KILL,
	ITEM_XP_PER_SECOND,
} from "@hype/contracts/item-xp-rules";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-classes";
import { GamePlayerStateModel } from "@hype/db";
import { ECONOMY_XP_BASE } from "@hype/game-contract";

import { giveWornItemXp } from "../../inventory/item-xp";
import { activeSecondsOf } from "../../welcome-boost/start";
import { playPaysNothing } from "../core/idle-server";
import type { PlayerAccrual } from "../core/player-state";
import type { CounterEntryInput, EventCtx } from "../core/registry";
import { activePreset } from "../items/common";
import type { PlaytimeCount, PlaytimePay } from "../players-chat/playtime";

/** The worn items get their XP each time this much is waiting: 5 minutes. */
export const ITEM_XP_BATCH = 300;

const MILLI_XP_PER_KILL = ECONOMY_XP_BASE.kill * 1000;

/** Whether play on this server levels items at all. */
const counts = (ctx: EventCtx): boolean =>
	ctx.server.trust === "official" && !playPaysNothing(ctx.server);

/** Kills of players in one batch of `xp:*` counters, both sides not AFK. */
const killsIn = (entries: readonly CounterEntryInput[]): number =>
	Math.floor(
		entries
			.filter(({ parts }) => parts.length === 1 && parts[0] === "kill")
			.reduce((sum, { delta }) => sum + Math.max(0, delta), 0) /
			MILLI_XP_PER_KILL
	);

/** Put the item XP of these kills with what the player's play time earned. */
export async function countItemKills(
	ctx: EventCtx,
	entries: readonly CounterEntryInput[]
): Promise<void> {
	const { steamId, userId } = ctx;
	const kills = killsIn(entries);
	if (!(steamId && userId && kills > 0 && counts(ctx))) {
		return;
	}
	await GamePlayerStateModel.updateOne(
		{ steamId },
		{
			$inc: { "accrual.itemXp": kills * ITEM_XP_PER_KILL },
			$set: { userId },
			$setOnInsert: { steamId },
		},
		{ session: ctx.session, upsert: true }
	);
}

/** The item clock and the XP that waits for the items, after one report. */
function addSeconds(
	ctx: EventCtx,
	{ itemUntil = 0, itemXp = 0 }: PlayerAccrual,
	active: number,
	window: PlaytimeCount["window"]
): { until: number; waiting: number } {
	const to = Math.min(window.to.getTime(), ctx.occurredAt.getTime());
	const from = Math.max(window.from.getTime(), itemUntil);
	const uncounted = Math.round((to - from) / 1000);
	const seconds = Math.max(0, Math.min(active, uncounted));
	return {
		until: Math.max(itemUntil, to),
		waiting: itemXp + seconds * ITEM_XP_PER_SECOND,
	};
}

/** The TFClassType number of a class name, or null when it is not known. */
export const classTypeOf = (name: string | null | undefined): number | null =>
	WEAPON_CLASSES.find(({ id }) => id === name)?.classType ?? null;

/**
 * Playtime listener: the XP of the items the player wears. It counts the
 * seconds, and returns what gives the XP when enough is waiting.
 */
export async function countItemPlay(
	ctx: EventCtx,
	{ afk, className, state, team, window }: PlaytimeCount
): Promise<PlaytimePay | undefined> {
	const { steamId, userId } = ctx;
	const active = activeSecondsOf({ ...team, afk });
	if (!(steamId && userId && active > 0 && counts(ctx))) {
		return;
	}
	const { accrual } = await state.load();
	const { until, waiting } = addSeconds(ctx, accrual, active, window);
	const full = waiting >= ITEM_XP_BATCH;
	// Spent even when nothing is worn: XP is not saved up for a later item.
	state.setAccrual({ itemUntil: until, itemXp: full ? 0 : waiting });
	if (!full) {
		return;
	}
	return async () => {
		const levelUps = await giveWornItemXp(
			{
				classType: classTypeOf(className),
				// A preset tied to this server (#169) is the one they wear here.
				preset: activePreset(ctx.profile, ctx.server),
				userId,
			},
			waiting,
			ctx.session
		);
		if (levelUps.length > 0) {
			ctx.audit({ itemLevelUps: levelUps });
		}
	};
}
