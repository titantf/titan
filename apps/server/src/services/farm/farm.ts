// The website's farm: each action in its own transaction (the idempotency
// layer marks its record committed inside it), answered with the new state.
import type { ArcadePlayAction } from "@hype/contracts/arcade-play";
import type {
	FarmCheckInResult,
	FarmFriendWaterResult,
	FarmHarvestResult,
	FarmIdleResult,
	FarmLandBuyResult,
	FarmPlantResult,
	FarmSeedBuyResult,
	FarmState,
	FarmWaterResult,
} from "@hype/contracts/farm";
import type { FarmBuildingId } from "@hype/contracts/farm-buildings";
import type { FarmCropId, FarmWaterAmount } from "@hype/contracts/farm-catalog";
import { withTransaction } from "@hype/db/lib/tx";

import { grantArcadePlay } from "../arcade/play-reward";
import { buySeeds, checkIn, plantCrop, waterCrop } from "./actions";
import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import { waterFriend } from "./friends";
import { harvestCrop } from "./harvest";
import { collectIdle } from "./idle";
import { buyBuilding, buyLand, buySoil } from "./land";
import { type Plot, peekPlot, type Session, toObjectId } from "./plot";
import { FAIR_RNG, type FarmRng } from "./rolls";
import { farmState, loadFarmState } from "./state";
import { paidThisWeek } from "./weekly-pay";

export interface FarmOptions {
	/** The bed to plant, water or harvest; the server picks one without it. */
	bed?: number;
	now?: Date;
	rng?: FarmRng;
	/** The player's role: a moderator sees the farms of private profiles. */
	role?: string | null;
}

export function webTx<T>(
	options: FarmOptions,
	fn: (ctx: FarmCtx) => Promise<T>
): Promise<T> {
	return withTransaction((session: Session) =>
		fn({
			now: options.now ?? new Date(),
			rng: options.rng ?? FAIR_RNG,
			session,
			source: "web",
		})
	);
}

/** The per-play reward of a farm action that went through (#989). */
const payPlay = (ctx: FarmCtx, plot: Plot, action: ArcadePlayAction<"farm">) =>
	grantArcadePlay(
		plot.userId,
		{ action, game: "farm", ref: { id: plot._id, type: "FarmPlot" } },
		{ now: ctx.now, session: ctx.session }
	);

/** The player's farm (read only: a player who never farmed sees a fresh plot). */
export async function getFarm(
	userId: string,
	options: FarmOptions = {}
): Promise<FarmState> {
	const now = options.now ?? new Date();
	const id = toObjectId(userId);
	const plot = await peekPlot(id, now);
	if (!plot) {
		throw FARM_ERRORS.profileNotFound();
	}
	return farmState(plot, await paidThisWeek(id, now), now);
}

export const plantFarm = (
	userId: string,
	cropId: FarmCropId,
	options: FarmOptions = {}
): Promise<FarmPlantResult> =>
	webTx(options, async (ctx) => {
		const plot = await plantCrop(ctx, toObjectId(userId), cropId, options.bed);
		return {
			play: await payPlay(ctx, plot, "plant"),
			state: await loadFarmState(plot, ctx.now, ctx.session),
		};
	});

export const waterFarm = (
	userId: string,
	amount: FarmWaterAmount,
	options: FarmOptions = {}
): Promise<FarmWaterResult> =>
	webTx(options, async (ctx) => {
		const { plot, poured } = await waterCrop(
			ctx,
			toObjectId(userId),
			amount,
			options.bed
		);
		return {
			play: await payPlay(ctx, plot, "water"),
			poured,
			state: await loadFarmState(plot, ctx.now, ctx.session),
		};
	});

export const harvestFarm = (
	userId: string,
	options: FarmOptions = {}
): Promise<FarmHarvestResult> =>
	webTx(options, async (ctx) => {
		const { harvest, plot } = await harvestCrop(
			ctx,
			toObjectId(userId),
			options.bed
		);
		return {
			harvest,
			play: await payPlay(ctx, plot, "harvest"),
			state: await loadFarmState(plot, ctx.now, ctx.session),
		};
	});

export const checkInFarm = (
	userId: string,
	options: FarmOptions = {}
): Promise<FarmCheckInResult> =>
	webTx(options, async (ctx) => {
		const { drips, plot, seed } = await checkIn(ctx, toObjectId(userId));
		return {
			drips,
			play: await payPlay(ctx, plot, "checkIn"),
			seed,
			state: await loadFarmState(plot, ctx.now, ctx.session),
		};
	});

export const buyFarmSeeds = (
	userId: string,
	cropId: FarmCropId,
	quantity: number,
	options: FarmOptions = {}
): Promise<FarmSeedBuyResult> =>
	webTx(options, async (ctx) => {
		const { balanceCents, costCents, plot } = await buySeeds(
			ctx,
			toObjectId(userId),
			cropId,
			quantity
		);
		return {
			balanceCents,
			costCents,
			cropId,
			quantity,
			state: await loadFarmState(plot, ctx.now, ctx.session),
		};
	});

/** The idle pay that waits, within the day's and the week's limit. */
export const collectFarmIdle = (
	userId: string,
	options: FarmOptions = {}
): Promise<FarmIdleResult> =>
	webTx(options, async (ctx) => {
		const { plot, ...paid } = await collectIdle(ctx, toObjectId(userId));
		return { ...paid, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

/** The next plot of land, which becomes bed `bed`. */
export const buyFarmLand = (
	userId: string,
	bed: number,
	options: FarmOptions = {}
): Promise<FarmLandBuyResult> =>
	webTx(options, async (ctx) => {
		const { plot, ...paid } = await buyLand(ctx, toObjectId(userId), bed);
		return { ...paid, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

/** A building the farm does not have yet. */
export const buyFarmBuilding = (
	userId: string,
	id: FarmBuildingId,
	options: FarmOptions = {}
): Promise<FarmLandBuyResult> =>
	webTx(options, async (ctx) => {
		const { plot, ...paid } = await buyBuilding(ctx, toObjectId(userId), id);
		return { ...paid, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

/** Soil of `tier` for bed `bed`. */
export const buyFarmSoil = (
	userId: string,
	bed: number,
	tier: number,
	options: FarmOptions = {}
): Promise<FarmLandBuyResult> =>
	webTx(options, async (ctx) => {
		const { plot, ...paid } = await buySoil(ctx, toObjectId(userId), bed, tier);
		return { ...paid, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

export const waterFarmFriend = (
	userId: string,
	steamId: string,
	amount: number,
	options: FarmOptions = {}
): Promise<FarmFriendWaterResult> =>
	webTx(options, async (ctx) => {
		const { friend, giver, poured, thanks } = await waterFriend(
			ctx,
			toObjectId(userId),
			steamId,
			amount,
			options.role
		);
		return {
			friend,
			play: await payPlay(ctx, giver, "friendWater"),
			poured,
			state: await loadFarmState(giver, ctx.now, ctx.session),
			thanks,
		};
	});
