// Friend watering: friends (follows both ways, at least `friendMinAgeDays`
// old) may water each other's crops once per UTC day each, at most
// `friendsPerDay` friends a day. The giver pours their own drips (1 to 10)
// into the friend's crops that need water, in bed order, and gets `friendThanksDrips` bonus drips back.
//
// Alts gain nothing net: the water is the giver's own (spent from their
// meter), the thanks are part of every player's weekly drip bound, and every
// account's payout is capped per week (see farm.test.ts).
//
// The farm of a friend with a private profile is hidden here as in the farm
// world (world.ts): not in the list, and nobody but a moderator waters it.
import { hasRole } from "@hype/auth";
import type { FarmFriend, FarmFriends } from "@hype/contracts/farm";
import {
	addBonusDrips,
	dripsAt,
	FARM_RULES,
	farmDay,
	spendDrips,
} from "@hype/contracts/farm-catalog";
import {
	FRIEND_MIN_AGE_MS,
	isSettledFriendship,
} from "@hype/contracts/friends";
import { FarmFriendWaterModel, FarmPlotModel, ProfileModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { loadProfileCards } from "../core/user-cards";
import { friendsSince, mutualFriends, userBySteamId } from "../social/follows";
import type { FarmCtx } from "./context";
import {
	BED_FIELDS,
	type Beds,
	cropFields,
	cropsOf,
	leadCrop,
	pourInto,
	stillNeeds,
	thirstyCrops,
} from "./crops";
import { FARM_ERRORS } from "./errors";
import {
	clockFields,
	clockOf,
	loadPlot,
	type ObjectId,
	type Plot,
	type Session,
	savePlot,
} from "./plot";
import { cropState } from "./state";

/** The user ids of `friends` whose farm a player with this role may not see. */
async function hiddenFarms(
	friends: readonly ObjectId[],
	role: string | null | undefined,
	session?: Session
): Promise<Set<string>> {
	if (hasRole(role, "mod")) {
		return new Set();
	}
	const profiles = await ProfileModel.find(
		{ "settings.privateProfile": true, userId: { $in: friends } },
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }[]>();
	return new Set(profiles.map((profile) => String(profile.userId)));
}

/** Friends watered today by a plot's owner. */
export const friendsToday = (plot: Plot, now: Date): number =>
	plot.friendDay === farmDay(now) ? plot.friendCount : 0;

/** When a friendship is old enough for watering; null once it is. */
export function wateringFrom(since: Date, now: Date): string | null {
	const from = since.getTime() + FRIEND_MIN_AGE_MS;
	return from > now.getTime() ? new Date(from).toISOString() : null;
}

function friendDto(
	card: { avatar: string; name: string; steamId: string },
	plot: Beds | null,
	since: Date,
	wateredToday: boolean,
	now: Date
): FarmFriend {
	// The crop a watering goes to first, or the ripe one that waits.
	const crop = plot ? (thirstyCrops(plot)[0] ?? leadCrop(plot)) : null;
	const state = plot && crop ? cropState(plot, crop) : null;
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
		eligibleAt: wateringFrom(since, now),
		growing: plot ? cropsOf(plot).length : 0,
		name: card.name,
		steamId: card.steamId,
		wateredToday,
	};
}

/** The player's friends with their crops, and today's watering count. */
export async function listFriends(
	userId: ObjectId,
	now: Date,
	role?: string | null
): Promise<FarmFriends> {
	const friends = await mutualFriends(userId);
	const ids = friends.map((f) => f.userId);
	const [cards, plots, watered, mine, hidden] = await Promise.all([
		loadProfileCards(ids),
		FarmPlotModel.find(
			{ userId: { $in: ids } },
			{ ...BED_FIELDS, userId: 1 }
		).lean<(Beds & Pick<Plot, "userId">)[]>(),
		FarmFriendWaterModel.find(
			{ day: farmDay(now), giverId: userId },
			{ targetId: 1 }
		).lean<{ targetId: ObjectId }[]>(),
		FarmPlotModel.findOne({ userId }, { friendCount: 1, friendDay: 1 }).lean<
			Pick<Plot, "friendCount" | "friendDay">
		>(),
		hiddenFarms(ids, role),
	]);
	const plotOf = new Map(plots.map((p) => [String(p.userId), p]));
	const done = new Set(watered.map((w) => String(w.targetId)));
	const items = friends.flatMap((f) => {
		const card = cards.get(String(f.userId));
		return card && !hidden.has(String(f.userId))
			? [
					friendDto(
						card,
						plotOf.get(String(f.userId)) ?? null,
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

/** Water a friend's crops with the giver's own drips. */
export async function waterFriend(
	ctx: FarmCtx,
	giverId: ObjectId,
	steamId: string,
	amount: number,
	role?: string | null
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
	const hidden = await hiddenFarms([target.userId], role, ctx.session);
	if (hidden.size > 0) {
		throw FARM_ERRORS.playerNotFound();
	}
	if (!isSettledFriendship(since, ctx.now)) {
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
	const thirsty = thirstyCrops(friendPlot);
	if (thirsty.length === 0) {
		throw FARM_ERRORS.friendNoCrop();
	}
	const ms = ctx.now.getTime();
	const clock = dripsAt(clockOf(giver), ms);
	const poured = Math.min(
		amount,
		FARM_RULES.friendWaterMax,
		clock.drips,
		thirsty.reduce((sum, crop) => sum + stillNeeds(friendPlot, crop), 0)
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
		{
			$set: cropFields(
				pourInto(
					friendPlot,
					thirsty.map((crop) => crop.bed),
					poured,
					ctx.now
				)
			),
		},
		ctx.session
	);
	const card = (
		await loadProfileCards([target.userId], { session: ctx.session })
	).get(String(target.userId)) ?? { avatar: "", name: "", steamId };
	return {
		friend: friendDto(card, friendAfter, since, true, ctx.now),
		giver: giverAfter,
		poured,
		thanks,
	};
}
