// Game domain: farm (Titan Farm in game, plugin titan-farm). Same rules as
// the website (services/farm), run inside the event transaction:
// - events `farm.plant`, `farm.water`, `farm.harvest` (class value): the
//   event id is the idempotency key; credits, XP and items count against the
//   server's budgets and patch the hot wallet/profile values;
// - found seeds from play time: a listener on players-chat's `onPlaytime`
//   (the clamped, non-AFK seconds of each counters flush), with a
//   `farm.seedFound` notice per find.
// Time is the server's (`receivedAt`), never the plugin's clock. The read
// endpoint lives in routes/game/domains/farm.ts.
import { farmCrop, isFarmCropId } from "@hype/contracts/farm-catalog";
import {
	FARM_SEED_FOUND_NOTICE,
	farmHarvest,
	farmPlant,
	farmWater,
} from "@hype/game-contract";

import { plantCrop, waterCrop } from "../../farm/actions";
import type { FarmCtx } from "../../farm/context";
import { addPlaySeconds } from "../../farm/finds";
import { harvestCrop } from "../../farm/harvest";
import { FAIR_RNG } from "../../farm/rolls";
import { actor } from "../casino/common";
import type { EventCtx } from "../core/registry";
import { registerEvent } from "../core/registry";
import { onPlaytime } from "../players-chat";
import { gameFarmState } from "./state";

const WATER_AMOUNT = { all: "all", one: 1, ten: 10 } as const;

/** The farm context of a player event: the event's session and the server clock. */
export function farmCtxOf(ctx: EventCtx, steamId: string): FarmCtx {
	return {
		game: {
			budget: (field, n) => ctx.budget(field, n),
			hot: (path, value) => ctx.hot(steamId, path, value),
			touch: (section) => ctx.touch(steamId, section),
		},
		now: ctx.receivedAt,
		rng: FAIR_RNG,
		session: ctx.session,
		source: "game",
	};
}

const stateAfter = (f: FarmCtx, plot: Parameters<typeof gameFarmState>[0]) =>
	gameFarmState(plot, f.now, f.session);

let registered = false;

/** Register the farm domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(farmPlant, async (ctx, p) => {
		const player = actor(ctx);
		if (!isFarmCropId(p.cropId)) {
			return ctx.reject("UNKNOWN_CROP", `No crop ${p.cropId}`);
		}
		const f = farmCtxOf(ctx, player.steamId);
		const plot = await plantCrop(f, player.userId, p.cropId);
		return { state: await stateAfter(f, plot) };
	});

	registerEvent(farmWater, async (ctx, p) => {
		const player = actor(ctx);
		const f = farmCtxOf(ctx, player.steamId);
		const { plot, poured } = await waterCrop(
			f,
			player.userId,
			WATER_AMOUNT[p.mode]
		);
		return { poured, state: await stateAfter(f, plot) };
	});

	registerEvent(farmHarvest, async (ctx) => {
		const player = actor(ctx);
		const f = farmCtxOf(ctx, player.steamId);
		const { harvest, plot } = await harvestCrop(f, player.userId);
		return {
			cappedCents: harvest.cappedCents,
			creditsCents: harvest.creditsCents,
			cropName: farmCrop(harvest.cropId).name,
			itemName: harvest.item?.name ?? "",
			seedBack: harvest.seedBack,
			state: await stateAfter(f, plot),
			xp: harvest.xp,
		};
	});

	onPlaytime(async (ctx, input) => {
		const active = Math.max(0, input.total - input.afk);
		if (!(ctx.steamId && ctx.userId) || active === 0) {
			return;
		}
		const { steamId } = ctx;
		const found = await addPlaySeconds(
			farmCtxOf(ctx, steamId),
			ctx.userId,
			active
		);
		for (const cropId of found) {
			ctx.notice(steamId, FARM_SEED_FOUND_NOTICE, {
				cropId,
				cropName: farmCrop(cropId).name,
			});
		}
	});
}
