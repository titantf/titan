// Friend watering: friends (follows both ways, at least `friendMinAgeDays`
// old) may water each other's crop once per UTC day each, at most
// `friendsPerDay` friends a day. The giver pours their own drips (1 to 10)
// into the friend's crop and gets `friendThanksDrips` bonus drips back.
//
// Alts gain nothing net: the water is the giver's own (spent from their
// meter), the thanks are part of every player's weekly drip bound, and every
// account's payout is capped per week (see farm.test.ts).
import type { FarmFriend, FarmFriends } from "@hype/contracts/farm";
import {
	addBonusDrips,
	dripsAt,
	FARM_RULES,
	farmCrop,
	farmDay,
	spendDrips,
} from "@hype/contracts/farm-catalog";
import { FarmFriendWaterModel, FarmPlotModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { loadProfileCards } from "../core/user-cards";
import { friendsSince, mutualFriends, userBySteamId } from "../social/follows";
import type { FarmCtx } from "./context";
import { FARM_ERRORS } from "./errors";
import type { ObjectId, Plot, PlotCrop } from "./plot";
import { clockFields, clockOf, loadPlot, savePlot } from "./plot";
import { cropState, isRipe } from "./state";

const DAY_MS = 86_400_000;
const MIN_AGE_MS = FARM_RULES.friendMinAgeDays * DAY_MS;

/** Friends watered today by a plot's owner. */
export const friendsToday = (plot: Plot, now: Date): number =>
	plot.friendDay === farmDay(now) ? plot.friendCount : 0;

function friendDto(
	card: { avatar: string; name: string; steamId: string },
	crop: PlotCrop | null,
	since: Date,
	wateredToday: boolean,
	now: Date
): FarmFriend {
	const state = crop ? cropState(crop) : null;
	const eligibleAt = since.getTime() + MIN_AGE_MS;
	return {
		avatar: card.avatar,
		crop: state
			? {
					id: state.id,
					name: state.name,
					progress: state.progress,
					stage: state.stage,
					stageName: state.stageName,
				}
			: null,
		eligibleAt:
			eligibleAt > now.getTime() ? new Date(eligibleAt).toISOString() : null,
		name: card.name,
		steamId: card.steamId,
		wateredToday,
	};
}

/** The player's friends with their crops, and today's watering count. */
export async function listFriends(
	userId: ObjectId,
	now: Date
): Promise<FarmFriends> {
	const friends = await mutualFriends(userId);
	const ids = friends.map((f) => f.userId);
	const [cards, plots, watered, mine] = await Promise.all([
		loadProfileCards(ids),
		FarmPlotModel.find({ userId: { $in: ids } }, { crop: 1, userId: 1 }).lean<
			Pick<Plot, "crop" | "userId">[]
		>(),
		FarmFriendWaterModel.find(
			{ day: farmDay(now), giverId: userId },
			{ targetId: 1 }
		).lean<{ targetId: ObjectId }[]>(),
		FarmPlotModel.findOne({ userId }, { friendCount: 1, friendDay: 1 }).lean<
			Pick<Plot, "friendCount" | "friendDay">
		>(),
	]);
	const cropOf = new Map(plots.map((p) => [String(p.userId), p.crop]));
	const done = new Set(watered.map((w) => String(w.targetId)));
	const items = friends.flatMap((f) => {
		const card = cards.get(String(f.userId));
		return card
			? [
					friendDto(
						card,
						cropOf.get(String(f.userId)) ?? null,
						f.since,
						done.has(String(f.userId)),
						now
					),
				]
			: [];
	});
	return {
		items,
		perDay: FARM_RULES.friendsPerDay,
		today: mine?.friendDay === farmDay(now) ? mine.friendCount : 0,
	};
}

/** Water a friend's crop with the giver's own drips. */
export async function waterFriend(
	ctx: FarmCtx,
	giverId: ObjectId,
	steamId: string,
	amount: number
): Promise<{
	friend: FarmFriend;
	giver: Plot;
	poured: number;
	thanks: number;
}> {
	const target = await userBySteamId(steamId, ctx.session);
	if (target.userId.equals(giverId)) {
		throw FARM_ERRORS.cannotWaterSelf();
	}
	const since = await friendsSince(giverId, target.userId, ctx.session);
	if (!since) {
		throw FARM_ERRORS.notFriends();
	}
	if (ctx.now.getTime() - since.getTime() < MIN_AGE_MS) {
		throw FARM_ERRORS.friendTooNew(FARM_RULES.friendMinAgeDays);
	}
	const day = farmDay(ctx.now);
	const giver = await loadPlot(giverId, ctx.session, ctx.now);
	const count = friendsToday(giver, ctx.now);
	if (count >= FARM_RULES.friendsPerDay) {
		throw FARM_ERRORS.friendLimit(FARM_RULES.friendsPerDay);
	}
	if (
		await FarmFriendWaterModel.exists({
			day,
			giverId,
			targetId: target.userId,
		}).session(ctx.session)
	) {
		throw FARM_ERRORS.alreadyWateredFriend();
	}
	const friendPlot = await loadPlot(target.userId, ctx.session, ctx.now);
	const { crop } = friendPlot;
	if (!crop || isRipe(crop)) {
		throw FARM_ERRORS.friendNoCrop();
	}
	const ms = ctx.now.getTime();
	const clock = dripsAt(clockOf(giver), ms);
	const poured = Math.min(
		amount,
		FARM_RULES.friendWaterMax,
		clock.drips,
		farmCrop(crop.cropId).water - crop.water
	);
	if (poured < 1) {
		throw FARM_ERRORS.noDrips();
	}
	const spent = spendDrips(clock, poured, ms);
	const thanked = addBonusDrips(spent, FARM_RULES.friendThanksDrips, ms);
	const thanks = thanked.drips - spent.drips;
	try {
		await FarmFriendWaterModel.create(
			[{ amount: poured, day, giverId, targetId: target.userId, thanks }],
			{ session: ctx.session }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw FARM_ERRORS.alreadyWateredFriend();
		}
		throw error;
	}
	const giverAfter = await savePlot(
		giver,
		{
			$set: {
				...clockFields(thanked),
				friendCount: count + 1,
				friendDay: day,
			},
		},
		ctx.session
	);
	const friendAfter = await savePlot(
		friendPlot,
		{ $set: { "crop.water": crop.water + poured } },
		ctx.session,
		{ "crop.runId": crop.runId }
	);
	const card = (
		await loadProfileCards([target.userId], { session: ctx.session })
	).get(String(target.userId)) ?? { avatar: "", name: "", steamId };
	return {
		friend: friendDto(card, friendAfter.crop, since, true, ctx.now),
		giver: giverAfter,
		poured,
		thanks,
	};
}
