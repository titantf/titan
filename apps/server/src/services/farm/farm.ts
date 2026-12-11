// The website's farm: each action in its own transaction (the idempotency
// layer marks its record committed inside it), answered with the new state.
import type {
	FarmCheckInResult,
	FarmFriendWaterResult,
	FarmHarvestResult,
	FarmPlantResult,
	FarmSeedBuyResult,
	FarmState,
	FarmWaterResult,
} from "@hype/contracts/farm";
import type { FarmCropId, FarmWaterAmount } from "@hype/contracts/farm-catalog";
import { withTransaction } from "@hype/db/lib/tx";

import { buySeeds, checkIn, plantCrop, waterCrop } from "./actions";
import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import { waterFriend } from "./friends";
import { harvestCrop } from "./harvest";
import type { Session } from "./plot";
import { peekPlot, toObjectId } from "./plot";
import type { FarmRng } from "./rolls";
import { FAIR_RNG } from "./rolls";
import { farmState, loadFarmState } from "./state";
import { paidThisWeek } from "./weekly-pay";

export interface FarmOptions {
	now?: Date;
	rng?: FarmRng;
}

function webTx<T>(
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
		const plot = await plantCrop(ctx, toObjectId(userId), cropId);
		return { state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

export const waterFarm = (
	userId: string,
	amount: FarmWaterAmount,
	options: FarmOptions = {}
): Promise<FarmWaterResult> =>
	webTx(options, async (ctx) => {
		const { plot, poured } = await waterCrop(ctx, toObjectId(userId), amount);
		return { poured, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

export const harvestFarm = (
	userId: string,
	options: FarmOptions = {}
): Promise<FarmHarvestResult> =>
	webTx(options, async (ctx) => {
		const { harvest, plot } = await harvestCrop(ctx, toObjectId(userId));
		return { harvest, state: await loadFarmState(plot, ctx.now, ctx.session) };
	});

export const checkInFarm = (
	userId: string,
	options: FarmOptions = {}
): Promise<FarmCheckInResult> =>
	webTx(options, async (ctx) => {
		const { drips, plot, seed } = await checkIn(ctx, toObjectId(userId));
		return {
			drips,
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
			amount
		);
		return {
			friend,
			poured,
			state: await loadFarmState(giver, ctx.now, ctx.session),
			thanks,
		};
	});
