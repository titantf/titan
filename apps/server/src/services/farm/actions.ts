// Plant, water, check in and buy seeds: the rules applied to one plot inside
// the caller's transaction (the website's `withTransaction` or a game event's
// session). The server's clock only; nothing from the client but the choice.
import type { FarmCropId, FarmWaterAmount } from "@hype/contracts/farm-catalog";
import {
	addBonusDrips,
	dripsAt,
	FARM_RULES,
	farmCrop,
	farmDay,
	spendDrips,
	waterToPour,
} from "@hype/contracts/farm-catalog";
import { mongoose } from "@hype/db";
import { applyDeltas } from "@hype/db/lib/wallet";

import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import type { ObjectId, Plot } from "./plot";
import { clockFields, clockOf, loadPlot, savePlot, seedCount } from "./plot";
import { rollSeed } from "./rolls";
import { isRipe } from "./state";

/** Plant one seed from the bag in the empty field. */
export async function plantCrop(
	ctx: FarmCtx,
	userId: ObjectId,
	cropId: FarmCropId
): Promise<Plot> {
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	if (plot.crop) {
		throw FARM_ERRORS.fieldInUse();
	}
	const have = seedCount(plot, cropId);
	if (have < 1) {
		throw FARM_ERRORS.noSeed();
	}
	return await savePlot(
		plot,
		{
			$set: {
				crop: {
					cropId,
					plantedAt: ctx.now,
					runId: new mongoose.Types.ObjectId(),
					water: 0,
				},
				[`seeds.${cropId}`]: have - 1,
			},
		},
		ctx.session
	);
}

/** Pour 1, 10 or all the drips the crop still needs (as far as the meter goes). */
export async function waterCrop(
	ctx: FarmCtx,
	userId: ObjectId,
	amount: FarmWaterAmount
): Promise<{ plot: Plot; poured: number }> {
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	const { crop } = plot;
	if (!crop) {
		throw FARM_ERRORS.noCrop();
	}
	if (isRipe(crop)) {
		throw FARM_ERRORS.alreadyRipe();
	}
	const ms = ctx.now.getTime();
	const clock = dripsAt(clockOf(plot), ms);
	const need = farmCrop(crop.cropId).water - crop.water;
	const poured = waterToPour(amount, clock.drips, need);
	if (poured < 1) {
		throw FARM_ERRORS.noDrips();
	}
	const after = await savePlot(
		plot,
		{
			$set: {
				...clockFields(spendDrips(clock, poured, ms)),
				"crop.water": crop.water + poured,
			},
		},
		ctx.session
	);
	return { plot: after, poured };
}

/** Once per UTC day: bonus drips (may pass the regen cap) and one rolled seed. */
export async function checkIn(
	ctx: FarmCtx,
	userId: ObjectId
): Promise<{ drips: number; plot: Plot; seed: FarmCropId }> {
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	const today = farmDay(ctx.now);
	if (plot.checkInDay === today) {
		throw FARM_ERRORS.alreadyCheckedIn();
	}
	const ms = ctx.now.getTime();
	const before = dripsAt(clockOf(plot), ms);
	const clock = addBonusDrips(before, FARM_RULES.checkInDrips, ms);
	const seed = rollSeed(ctx.rng);
	const after = await savePlot(
		plot,
		{
			$inc: { [`seeds.${seed}`]: FARM_RULES.checkInSeeds },
			$set: { ...clockFields(clock), checkInDay: today },
		},
		ctx.session
	);
	return { drips: clock.drips - before.drips, plot: after, seed };
}

/** Seed Shop: credits for seeds (a credit sink; ledger reason `farm.seed_buy`). */
export async function buySeeds(
	ctx: FarmCtx,
	userId: ObjectId,
	cropId: FarmCropId,
	quantity: number
): Promise<{ balanceCents: number; costCents: number; plot: Plot }> {
	if (!(Number.isSafeInteger(quantity) && quantity >= 1)) {
		throw FARM_ERRORS.noSeed();
	}
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	const costCents = farmCrop(cropId).priceCents * quantity;
	const balances = await applyDeltas(
		userId,
		{ credits: -costCents },
		{
			meta: { cropId, quantity },
			reason: "farm.seed_buy",
			ref: { id: String(new mongoose.Types.ObjectId()), type: "FarmSeedBuy" },
			session: ctx.session,
		}
	);
	const after = await savePlot(
		plot,
		{ $inc: { [`seeds.${cropId}`]: quantity } },
		ctx.session
	);
	return { balanceCents: balances.credits, costCents, plot: after };
}
