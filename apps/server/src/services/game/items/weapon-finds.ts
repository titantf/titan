// `items.weapon.find` (#1838): a player finished a block of active play. The
// server rolls for a weapon with random stats; the plugin (titan-robotweapons)
// only counts active seconds, so the chance, the daily cap and the length of a
// block are the site's settings (../../inventory/random-weapons/settings.ts).
//
// - One row per player (RandomWeaponFindModel) keeps the last block and the
//   finds of the UTC day. It, the copy and the found-items entry are written in
//   the event transaction, and the event core answers a repeated event with the
//   first result, so a retry never rolls again.
// - A block that comes sooner than the site allows is `early` and uses nothing
//   up. Idle servers find nothing (#1728).
// - The weapon is rolled by the one roller (../../inventory/random-weapons) and
//   saved as a normal kept weapon, the way a robot's is (./weapons).
import { tf2Stat } from "@hype/contracts/stats/item-stats";
import { RandomWeaponFindModel } from "@hype/db";
import {
	itemsWeaponFind,
	type KeptWeapon,
	WEAPON_FIND_STATS_MAX,
	type WeaponFindOutcome,
} from "@hype/game-contract";

import { itemRefs } from "../../inventory/found";
import { createCopies } from "../../inventory/item-gateway";
import {
	ensureKeptWeaponDef,
	keptWeaponKey,
} from "../../inventory/kept-weapon-def";
import { chance, rollRandomWeapon } from "../../inventory/random-weapons/roll";
import { getRandomWeaponSettings } from "../../inventory/random-weapons/settings";
import { addGameFound, type GameFound, recordGameFound } from "../core/found";
import { playPaysNothing } from "../core/idle-server";
import { causeServer } from "../core/item-cause";
import { type EventCtx, registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { ownerOf } from "./common";

/** The plugin counts whole seconds on its own clock: this much sooner is fine. */
const EARLY_SLACK_SECONDS = 10;

/** The answer when there is no weapon. */
const without = (
	outcome: Exclude<WeaponFindOutcome, "found">,
	left: number,
	waitSeconds: number
) => ({
	classType: 0,
	inventoryId: "",
	left,
	name: "",
	outcome,
	quality: "",
	slot: 0,
	stats: [],
	tier: "base" as const,
	waitSeconds,
});

/** The rolled stats for the chat line, good ones first, in the website's words. */
export function findStats({
	attrs,
	rolls = [],
}: Pick<KeptWeapon, "attrs" | "rolls">): { good: boolean; text: string }[] {
	return rolls
		.flatMap(({ good, id }) => {
			const value = attrs.find((attr) => attr.id === id)?.value;
			const line = value === undefined ? null : tf2Stat(id, value);
			return line ? [{ good, text: line.text }] : [];
		})
		.sort((a, b) => Number(b.good) - Number(a.good))
		.slice(0, WEAPON_FIND_STATS_MAX);
}

/** Saves a rolled weapon as the player's own; its inventory id and name. */
async function giveFind(
	ctx: EventCtx,
	rolled: KeptWeapon,
	map: string,
	session: ClientSession
) {
	const owner = ownerOf(ctx);
	const server = await causeServer(ctx);
	const from = { map, serverId: server.id, serverName: server.name };
	const weapon: KeptWeapon = { ...rolled, from };
	const def = await ensureKeptWeaponDef(weapon, session);
	const [ids] = await createCopies(
		[{ itemId: def._id, owner, quantity: 1, weapon }],
		{
			activity: "kept-weapon-find",
			origin: "drop",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			server,
		},
		session
	);
	const inventoryId = ids?.[0];
	if (!inventoryId) {
		return ctx.reject("INTERNAL", "Found weapon copy was not created");
	}
	ctx.budget("itemsOut", 1);
	const found: GameFound[] = [];
	addGameFound(found, { method: "drop" }, itemRefs([inventoryId], def._id));
	await recordGameFound(ctx, owner, found);
	ctx.touch(owner.steamId, "inventory");
	return { inventoryId: String(inventoryId), quality: def.quality };
}

/** How far the player is: the finds of the day and the active time since the last roll. */
async function progressOf(
	{ occurredAt }: Pick<EventCtx, "occurredAt">,
	userId: ObjectId,
	blockSeconds: number,
	session: ClientSession
) {
	const row = await RandomWeaponFindModel.findOne({ userId }, null, {
		session,
	}).lean();
	const today = occurredAt.toISOString().slice(0, 10);
	// A late report of yesterday still counts on the newest day.
	const same = row && row.day >= today ? row : null;
	return {
		day: same?.day ?? today,
		found: same?.found ?? 0,
		since: row
			? (occurredAt.getTime() - row.blockAt.getTime()) / 1000
			: blockSeconds,
	};
}

export function registerWeaponFindEvent(): void {
	registerEvent(itemsWeaponFind, async (ctx, payload, session) => {
		const { userId } = ownerOf(ctx);
		const settings = await getRandomWeaponSettings(session);
		const { blockSeconds, chancePct, enabled, perDay, tiers } = settings.finds;
		if (!(settings.enabled && enabled) || playPaysNothing(ctx.server)) {
			return without("off", 0, blockSeconds);
		}

		const { day, found, since } = await progressOf(
			ctx,
			userId,
			blockSeconds,
			session
		);
		const left = Math.max(0, perDay - found);
		const played = Math.min(payload.seconds, since);
		if (played < blockSeconds - EARLY_SLACK_SECONDS) {
			const wait = Math.ceil(blockSeconds - Math.max(0, played));
			return without("early", left, wait);
		}

		const hit = left > 0 && chance(chancePct);
		await RandomWeaponFindModel.updateOne(
			{ userId },
			{
				$set: {
					blockAt: ctx.occurredAt,
					day,
					found: found + (hit ? 1 : 0),
				},
			},
			{ session, upsert: true }
		);
		if (!hit) {
			const outcome = left > 0 ? "nothing" : "cap";
			ctx.audit({ weaponFind: outcome });
			return without(outcome, left, blockSeconds);
		}

		const weapon = rollRandomWeapon({ settings, source: "find", tiers });
		const given = await giveFind(ctx, weapon, payload.map, session);
		ctx.audit({
			inventoryId: given.inventoryId,
			keptWeapon: keptWeaponKey(weapon),
			weaponFind: "found",
		});
		return {
			classType: weapon.classType,
			inventoryId: given.inventoryId,
			left: left - 1,
			name: weapon.title,
			outcome: "found" as const,
			quality: given.quality,
			...(weapon.robot?.name ? { robot: weapon.robot.name } : {}),
			slot: weapon.slot,
			stats: findStats(weapon),
			tier: weapon.tier ?? ("base" as const),
			waitSeconds: blockSeconds,
		};
	});
}
