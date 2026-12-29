// Game domain: farm (Titan Farm in game, plugin titan-farm). Same rules as
// the website (services/farm), run inside the event transaction:
// - events `farm.plant`, `farm.water`, `farm.harvest` (class value): the
//   event id is the idempotency key; credits, XP and items count against the
//   server's budgets and patch the hot wallet/profile values;
// - found seeds from play time: a listener on players-chat's `onPlaytime`
//   (the clamped seconds of each counters flush, AFK included, #799), with a
//   `farm.seedFound` notice per find.
// The farm perks of the Idle server (`!farmshop`, #1754) are in ./perks.ts.
// Time is the server's (`receivedAt`), never the plugin's clock. The read
// endpoint lives in routes/game/domains/farm.ts.
import type { ArcadePlayAction } from "@hype/contracts/arcade-play";
import { farmCrop, isFarmCropId } from "@hype/contracts/farm-catalog";
import {
	FARM_SEED_FOUND_NOTICE,
	farmHarvest,
	farmPlant,
	farmWater,
} from "@hype/game-contract";

import { grantArcadePlay } from "../../arcade/play-reward";
import { plantCrop, waterCrop } from "../../farm/actions";
import type { FarmCtx } from "../../farm/context";
import { addPlaySeconds } from "../../farm/finds";
import { harvestCrop } from "../../farm/harvest";
import { FAIR_RNG } from "../../farm/rolls";
import { actor } from "../casino/common";
import { type EventCtx, registerEvent } from "../core/registry";
import type { ObjectId } from "../core/types";
import { onPlaytime } from "../players-chat";
import { registerFarmPerks } from "./perks";
import { gameFarmState } from "./state";

const WATER_AMOUNT = { all: "all", one: 1, ten: 10 } as const;

/** The farm context of a player event: the event's session and the server clock. */
export function farmCtxOf(ctx: EventCtx, steamId: string): FarmCtx {
	return {
		game: {
			budget: (field, n) => ctx.budget(field, n),
			event: ctx,
			hot: (path, value) => ctx.hot(steamId, path, value),
			touch: (section) => ctx.touch(steamId, section),
		},
		now: ctx.receivedAt,
		rng: FAIR_RNG,
		session: ctx.session,
		source: "game",
	};
}

/** The per-play arcade reward (#989), paid through the event's own kernel. */
const payPlay = (
	ctx: EventCtx,
	player: { userId: ObjectId },
	plot: { _id: ObjectId },
	action: ArcadePlayAction<"farm">
) =>
	grantArcadePlay(
		player.userId,
		{ action, game: "farm", ref: { id: plot._id, type: "FarmPlot" } },
		{ event: ctx, now: ctx.receivedAt, session: ctx.session }
	);

const stateAfter = (f: FarmCtx, plot: Parameters<typeof gameFarmState>[0]) =>
	gameFarmState(plot, f.now, f.session);

let registered = false;

/** Register the farm domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;
	registerFarmPerks();

	registerEvent(farmPlant, async (ctx, p) => {
		const player = actor(ctx);
		if (!isFarmCropId(p.cropId)) {
			return ctx.reject("UNKNOWN_CROP", `No crop ${p.cropId}`);
		}
		const f = farmCtxOf(ctx, player.steamId);
		const plot = await plantCrop(f, player.userId, p.cropId);
		await payPlay(ctx, player, plot, "plant");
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
		await payPlay(ctx, player, plot, "water");
		return { poured, state: await stateAfter(f, plot) };
	});

	registerEvent(farmHarvest, async (ctx) => {
		const player = actor(ctx);
		const f = farmCtxOf(ctx, player.steamId);
		const { harvest, itemQuality, plot } = await harvestCrop(f, player.userId);
		await payPlay(ctx, player, plot, "harvest");
		return {
			cappedCents: harvest.cappedCents,
			creditsCents: harvest.creditsCents,
			cropName: farmCrop(harvest.cropId).name,
			itemName: harvest.item?.name ?? "",
			itemQuality,
			seedBack: harvest.seedBack,
			state: await stateAfter(f, plot),
			xp: harvest.xp,
		};
	});

	onPlaytime(async (ctx, input) => {
		const active = Math.max(0, input.total);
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
