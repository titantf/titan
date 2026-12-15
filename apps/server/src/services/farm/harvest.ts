// Harvest: collect a ripe crop once and pay it out, all in the caller's
// transaction.
//
// Exactly once: the crop leaves the plot in one conditional update (version
// and the crop's runId), and the FarmHarvest row is unique on that runId. The
// weekly cap (shared with every arcade game, ./weekly-pay) is read and raised
// in the same transaction, conditional on the amount read, so concurrent
// payouts can never pass it.
import type { FarmHarvest } from "@hype/contracts/farm";
import { farmCrop, farmWeek } from "@hype/contracts/farm-catalog";
import { FarmHarvestModel, mongoose } from "@hype/db";
import { applyDeltas } from "@hype/db/lib/wallet";

import { grantProfileXp } from "../core/grant-xp";
import { grantItems } from "../inventory/items";
import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import { loadPlot, type ObjectId, type Plot, savePlot } from "./plot";
import { rollDropItem, rollItemDrop, rollSeedBack } from "./rolls";
import { isRipe } from "./state";
import { claimWeeklyCredits } from "./weekly-pay";

async function grantXp(
	ctx: FarmCtx,
	userId: ObjectId,
	xp: number,
	harvest: { cropId: string; id: ObjectId }
): Promise<void> {
	const line = {
		meta: { cropId: harvest.cropId, source: ctx.source },
		reason: "farm.harvest",
		ref: { id: harvest.id, type: "FarmHarvest" },
	};
	if (!(await grantProfileXp(userId, xp, line, ctx.session, ctx.game))) {
		throw FARM_ERRORS.profileNotFound();
	}
}

/**
 * Collect the ripe crop: credits (up to the weekly cap, ledger reason
 * `farm.harvest`), XP, maybe a seed back and maybe an item. Throws NO_CROP
 * or NOT_RIPE and writes nothing then.
 */
export async function harvestCrop(
	ctx: FarmCtx,
	userId: ObjectId
): Promise<{ harvest: FarmHarvest; plot: Plot }> {
	const plot = await loadPlot(userId, ctx.session, ctx.now);
	const { crop } = plot;
	if (!crop) {
		throw FARM_ERRORS.noCrop();
	}
	if (!isRipe(crop)) {
		throw FARM_ERRORS.notRipe();
	}
	const def = farmCrop(crop.cropId);
	const seedBack = rollSeedBack(ctx.rng);
	// The state flip: only the transaction that removes this crop pays it.
	const after = await savePlot(
		plot,
		{
			$inc: {
				harvests: 1,
				...(seedBack ? { [`seeds.${def.id}`]: 1 } : {}),
			},
			$set: { crop: null },
		},
		ctx.session,
		{ "crop.runId": crop.runId }
	);
	const harvestId = new mongoose.Types.ObjectId();
	const creditsCents = await claimWeeklyCredits(
		userId,
		def.creditsCents,
		ctx.now,
		ctx.session
	);
	if (creditsCents === null) {
		throw FARM_ERRORS.busy();
	}
	if (creditsCents > 0) {
		const balances = await applyDeltas(
			userId,
			{ credits: creditsCents },
			{
				meta: { cropId: def.id, source: ctx.source },
				reason: "farm.harvest",
				ref: { id: harvestId, type: "FarmHarvest" },
				session: ctx.session,
			}
		);
		ctx.game?.budget("creditsOutCents", creditsCents);
		ctx.game?.hot("wallet.credits", balances.credits);
	}
	await grantXp(ctx, userId, def.xp, { cropId: def.id, id: harvestId });
	const item = rollItemDrop(ctx.rng, def)
		? await rollDropItem(ctx.rng, ctx.session)
		: null;
	if (item) {
		// Paid price 0: a farm drop sells back for nothing (no credit path past the cap).
		await grantItems(
			{ steamId: plot.steamId, userId },
			item.id,
			1,
			ctx.session,
			{ cause: { activity: "farm", origin: "drop" }, paidPrice: 0 }
		);
		ctx.game?.budget("itemsOut", 1);
		ctx.game?.touch("inventory");
	}
	const harvest: FarmHarvest = {
		cappedCents: def.creditsCents - creditsCents,
		creditsCents,
		cropId: def.id,
		item: item ? { id: String(item.id), name: item.name } : null,
		seedBack,
		xp: def.xp,
	};
	await FarmHarvestModel.create(
		[
			{
				_id: harvestId,
				cappedCents: harvest.cappedCents,
				creditsCents,
				cropId: def.id,
				itemId: item?.id ?? null,
				runId: crop.runId,
				seedBack,
				source: ctx.source,
				userId,
				week: farmWeek(ctx.now),
				xp: def.xp,
			},
		],
		{ session: ctx.session }
	);
	return { harvest, plot: after };
}
