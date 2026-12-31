// What players do on guild land: buy a plot, pay its upkeep, plant, water and
// collect. Each is one transaction; the rules are in
// @hype/contracts/farm-guild-land-rules.
//
// No credits move between members: the one who buys or pays does it from
// their own wallet, and a crop pays each player for the drips they poured
// themselves. Those come from the same tank as on their own farm, and the
// credits count in the same weekly limit, so a second account or a guild
// brings nobody more than their own farm could.

import {
	dripsAt,
	type FarmWaterAmount,
	spendDrips,
	waterToPour,
} from "@hype/contracts/farm-catalog";
import type {
	GuildLandCollected,
	GuildLandMine,
	GuildLandPaid,
	GuildLandPlanted,
	GuildLandWatered,
} from "@hype/contracts/farm-guild-land";
import {
	canPayGuildUpkeep,
	GUILD_LAND,
	GUILD_UPKEEP_MS,
	type GuildCropId,
	guildCrop,
} from "@hype/contracts/farm-guild-land-rules";
import { FarmGuildPlotModel, FarmGuildShareModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { applyDeltas } from "@hype/db/lib/wallet";

import { grantProfileXp } from "../core/grant-xp";
import type { GuildLean } from "../guilds/dto";
import { notifyAll, requireRank } from "../guilds/guards";
import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import { type FarmOptions, webTx } from "./farm";
import {
	type GuildShareRow,
	guildOfPlayer,
	myGuildLand,
	ripeShares,
	shareLeft,
	sumLeft,
} from "./guild-land-state";
import {
	freeLapsedPlots,
	GUILD_LAND_PAGE,
	type GuildPlot,
	guildPlotOf,
	isGuildCropRipe,
	saveGuildPlot,
} from "./guild-plots";
import { pay } from "./land";
import {
	clockFields,
	clockOf,
	loadPlot,
	type ObjectId,
	savePlot,
	toObjectId,
} from "./plot";
import { claimWeeklyCredits } from "./weekly-pay";

/** One action in its transaction, answered with the land as it is after. */
async function act<T extends object>(
	userId: string,
	options: FarmOptions,
	fn: (ctx: FarmCtx, id: ObjectId) => Promise<T>
): Promise<T & { state: GuildLandMine }> {
	const now = options.now ?? new Date();
	const id = toObjectId(userId);
	const done = await webTx({ ...options, now }, (ctx) => fn(ctx, id));
	return { ...done, state: await myGuildLand(id, now) };
}

async function guildFor(ctx: FarmCtx, userId: ObjectId): Promise<GuildLean> {
	const mine = await guildOfPlayer(userId, ctx.session);
	if (!mine) {
		throw FARM_ERRORS.noGuild();
	}
	return mine.guild;
}

async function landFor(
	ctx: FarmCtx,
	userId: ObjectId
): Promise<{ guild: GuildLean; plot: GuildPlot }> {
	const guild = await guildFor(ctx, userId);
	const plot = await guildPlotOf(guild._id, ctx.now, ctx.session);
	if (!plot) {
		throw FARM_ERRORS.noGuildLand();
	}
	return { guild, plot };
}

/** Buy the free plot `number` for the guild (`farm.guild_plot_buy`). */
export const buyGuildPlot = (
	userId: string,
	number: number,
	options: FarmOptions = {}
): Promise<GuildLandPaid> =>
	act(userId, options, async (ctx, id) => {
		const guild = await guildFor(ctx, id);
		await requireRank(guild, userId, "land", ctx.session);
		await freeLapsedPlots(
			{ $or: [{ number }, { guildId: guild._id }] },
			ctx.now,
			ctx.session
		);
		const held = await FarmGuildPlotModel.find(
			{ $or: [{ number }, { guildId: guild._id }] },
			null,
			{ session: ctx.session }
		).lean<GuildPlot[]>();
		if (held.some((plot) => plot.guildId.equals(guild._id))) {
			throw FARM_ERRORS.guildLandOwned();
		}
		if (held.length > 0) {
			throw FARM_ERRORS.guildPlotTaken();
		}
		try {
			await FarmGuildPlotModel.create(
				[
					{
						boughtAt: ctx.now,
						guildId: guild._id,
						number,
						paidUntil: new Date(ctx.now.getTime() + GUILD_UPKEEP_MS),
					},
				],
				{ session: ctx.session }
			);
		} catch (error) {
			throw isDuplicateKeyError(error) ? FARM_ERRORS.guildPlotTaken() : error;
		}
		const costCents = GUILD_LAND.priceCents;
		const balanceCents = await pay(ctx, id, costCents, {
			meta: { guildId: String(guild._id), plot: number },
			reason: "farm.guild_plot_buy",
			type: "FarmGuildPlotBuy",
		});
		return { balanceCents, costCents };
	});

/** Pay one more week (`farm.guild_upkeep`); every member may. */
export const payGuildUpkeep = (
	userId: string,
	/** The end of the paid time the player saw. */
	paidUntil: string,
	options: FarmOptions = {}
): Promise<GuildLandPaid> =>
	act(userId, options, async (ctx, id) => {
		const { guild, plot } = await landFor(ctx, id);
		const end = plot.paidUntil.getTime();
		if (end !== Date.parse(paidUntil)) {
			throw FARM_ERRORS.guildLandChanged();
		}
		if (!canPayGuildUpkeep(end, ctx.now.getTime())) {
			throw FARM_ERRORS.guildUpkeepPaid(GUILD_LAND.maxWeeksAhead);
		}
		const costCents = GUILD_LAND.upkeepCents;
		const balanceCents = await pay(ctx, id, costCents, {
			meta: { guildId: String(guild._id), plot: plot.number },
			reason: "farm.guild_upkeep",
			type: "FarmGuildUpkeep",
		});
		await saveGuildPlot(
			plot,
			{ $set: { paidUntil: new Date(end + GUILD_UPKEEP_MS) } },
			ctx.session
		);
		return { balanceCents, costCents };
	});

/** Plant the next big crop. The last one makes room once it is ripe. */
export const plantGuildCrop = (
	userId: string,
	cropId: GuildCropId,
	options: FarmOptions = {}
): Promise<GuildLandPlanted> =>
	act(userId, options, async (ctx, id) => {
		const { guild, plot } = await landFor(ctx, id);
		await requireRank(guild, userId, "land", ctx.session);
		if (plot.crop && !isGuildCropRipe(plot.crop)) {
			throw FARM_ERRORS.guildCropGrowing();
		}
		await saveGuildPlot(
			plot,
			{
				$set: {
					crop: {
						cropId,
						plantedAt: ctx.now,
						ripeAt: null,
						runId: new mongoose.Types.ObjectId(),
						water: 0,
					},
				},
			},
			ctx.session
		);
		return {};
	});

/** Tells the others who watered it that their share can be collected. */
async function tellRipe(
	ctx: FarmCtx,
	guild: GuildLean,
	runId: ObjectId,
	cropName: string,
	pouredLast: ObjectId
): Promise<void> {
	const rows = await FarmGuildShareModel.find(
		{ runId, userId: { $ne: pouredLast } },
		"userId",
		{ session: ctx.session }
	).lean<{ userId: ObjectId }[]>();
	await notifyAll(
		rows.map(({ userId }) => ({
			href: GUILD_LAND_PAGE,
			message: `The ${cropName} on your guild's land is ripe. Collect your share.`,
			recipientId: userId,
			tag: guild.tag,
			title: "Guild crop is ripe",
			type: "guild.land_ripe",
		})),
		ctx.session
	);
}

/** Pour the player's own drips into the guild's crop. */
export const waterGuildCrop = (
	userId: string,
	amount: FarmWaterAmount,
	options: FarmOptions = {}
): Promise<GuildLandWatered> =>
	act(userId, options, async (ctx, id) => {
		const { guild, plot } = await landFor(ctx, id);
		const { crop } = plot;
		if (!crop) {
			throw FARM_ERRORS.guildNoCrop();
		}
		if (isGuildCropRipe(crop)) {
			throw FARM_ERRORS.guildCropRipe();
		}
		const { name, water: need } = guildCrop(crop.cropId);
		const farm = await loadPlot(id, ctx.session, ctx.now);
		const ms = ctx.now.getTime();
		const clock = dripsAt(clockOf(farm), ms);
		const poured = waterToPour(amount, clock.drips, need - crop.water);
		if (poured < 1) {
			throw FARM_ERRORS.noDrips();
		}
		await savePlot(
			farm,
			{ $set: clockFields(spendDrips(clock, poured, ms)) },
			ctx.session
		);
		const water = crop.water + poured;
		const ripe = water >= need;
		await saveGuildPlot(
			plot,
			{
				$set: {
					"crop.water": water,
					...(ripe ? { "crop.ripeAt": ctx.now } : {}),
				},
				...(ripe ? { $inc: { harvests: 1 } } : {}),
			},
			ctx.session
		);
		const { runId } = crop;
		await FarmGuildShareModel.updateOne(
			{ runId, userId: id },
			{
				$inc: { drips: poured },
				$setOnInsert: { cropId: crop.cropId, guildId: guild._id },
			},
			{ session: ctx.session, upsert: true }
		);
		if (ripe) {
			await FarmGuildShareModel.updateMany(
				{ runId },
				{ $set: { ripeAt: ctx.now } },
				{ session: ctx.session }
			);
			await tellRipe(ctx, guild, runId, name, id);
		}
		return { poured, ripe };
	});

/** Splits what is paid now over the shares, oldest first. */
async function markShares(
	ctx: FarmCtx,
	rows: readonly GuildShareRow[],
	creditsCents: number
): Promise<void> {
	let left = creditsCents;
	for (const row of rows) {
		const share = shareLeft(row);
		const cents = Math.min(left, share.cents);
		left -= cents;
		if (cents === 0 && share.cents > 0 && share.xp === 0) {
			// The week's limit is reached: this share goes on waiting as it is.
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one session runs one operation at a time
		const paid = await FarmGuildShareModel.updateOne(
			{
				_id: row._id,
				collected: false,
				paidCents: row.paidCents,
				paidXp: row.paidXp,
			},
			{
				$inc: { paidCents: cents, paidXp: share.xp },
				$set: { collected: cents === share.cents },
			},
			{ session: ctx.session }
		);
		if (paid.modifiedCount !== 1) {
			throw FARM_ERRORS.busy();
		}
	}
}

/**
 * Collect the player's shares of ripe crops (`farm.guild_harvest`), oldest
 * first: all the XP, and credits up to the week's limit. What the limit holds
 * back goes on waiting. Works without a guild too: a share stays with the
 * player who poured the water.
 */
export const collectGuildShares = (
	userId: string,
	options: FarmOptions = {}
): Promise<GuildLandCollected> =>
	act(userId, options, async (ctx, id) => {
		const rows = await ripeShares(id, ctx.session);
		const due = sumLeft(rows);
		const creditsCents =
			due.cents > 0
				? await claimWeeklyCredits(id, due.cents, ctx.now, ctx.session)
				: 0;
		if (creditsCents === null) {
			throw FARM_ERRORS.busy();
		}
		if (creditsCents === 0 && due.xp === 0) {
			throw FARM_ERRORS.guildNothingToCollect();
		}
		await markShares(ctx, rows, creditsCents);
		const line = {
			meta: { source: ctx.source },
			reason: "farm.guild_harvest",
			ref: { id: new mongoose.Types.ObjectId(), type: "FarmGuildHarvest" },
		};
		if (creditsCents > 0) {
			await applyDeltas(
				id,
				{ credits: creditsCents },
				{ ...line, session: ctx.session }
			);
		}
		const xp =
			due.xp > 0 ? await grantProfileXp(id, due.xp, line, ctx.session) : 0;
		if (xp === null) {
			throw FARM_ERRORS.profileNotFound();
		}
		return { creditsCents, xp };
	});
