// Bounties (legacy titan/bounty/function.sp, rows 150–155): a player escrows
// credits on a target present on the same server; the target's killer
// collects every open bounty on them. Both moves are player-to-player value
// and count against the server's p2p budget.
import { GameBountyModel } from "@hype/db";
import type {
	BountiesTopPage,
	BountyClaimPayload,
	BountyClaimResult,
	BountyPlacePayload,
	BountyPlaceResult,
	BountySection,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { ClientSession } from "../core/types";
import {
	actor,
	eventSettlement,
	meterP2pLoss,
	namesOf,
	newObjectId,
	payCredits,
	playerBySteamId,
	takeStake,
	unix,
} from "./common";

/** Open bounty total and count on a target. */
export async function openBounty(
	targetSteamId: string,
	session?: ClientSession | null
): Promise<BountySection> {
	const [row] = await GameBountyModel.aggregate<{
		count: number;
		openCents: number;
	}>([
		{ $match: { status: "open", targetSteamId } },
		{
			$group: {
				_id: null,
				count: { $sum: 1 },
				openCents: { $sum: "$amountCents" },
			},
		},
	]).session(session ?? null);
	return { count: row?.count ?? 0, openCents: row?.openCents ?? 0 };
}

export async function applyBountyPlace(
	ctx: EventCtx,
	p: BountyPlacePayload
): Promise<BountyPlaceResult> {
	const me = actor(ctx);
	if (p.targetSteamId === me.steamId) {
		ctx.reject("CANNOT_TARGET_SELF", "You cannot place a bounty on yourself");
	}
	const target = await playerBySteamId(ctx, p.targetSteamId);
	const bountyId = newObjectId();
	const { credits } = await takeStake(
		eventSettlement(ctx, { bountyId: String(bountyId) }),
		me,
		p.amountCents
	);
	await GameBountyModel.create(
		[
			{
				_id: bountyId,
				amountCents: p.amountCents,
				placedAt: ctx.occurredAt,
				placeEventId: ctx.eventId,
				placerSteamId: me.steamId,
				placerUserId: me.userId,
				serverId: ctx.server._id,
				status: "open",
				targetSteamId: target.steamId,
				targetUserId: target.userId,
			},
		],
		{ session: ctx.session }
	);
	ctx.budget("p2pTransfersCents", p.amountCents);
	await meterP2pLoss(ctx, me.steamId, p.amountCents);
	const open = await openBounty(target.steamId, ctx.session);
	ctx.hot(target.steamId, "bounty.openCents", open.openCents);
	ctx.touch(target.steamId, "bounty");
	ctx.audit({ amountCents: p.amountCents, targetSteamId: target.steamId });
	return {
		amountCents: p.amountCents,
		balanceCents: credits,
		bountyId: String(bountyId),
		targetOpenCents: open.openCents,
		targetSteamId: target.steamId,
	};
}

export async function applyBountyClaim(
	ctx: EventCtx,
	p: BountyClaimPayload
): Promise<BountyClaimResult> {
	const me = actor(ctx);
	if (p.victimSteamId === me.steamId) {
		ctx.reject("CANNOT_TARGET_SELF", "You cannot claim your own bounty");
	}
	const open = await GameBountyModel.find(
		{ status: "open", targetSteamId: p.victimSteamId },
		{ _id: 1, amountCents: 1 },
		{ session: ctx.session }
	).lean();
	if (open.length === 0) {
		return ctx.reject("NO_BOUNTY", "There is no open bounty on this player");
	}
	const res = await GameBountyModel.updateMany(
		{ _id: { $in: open.map((b) => b._id) }, status: "open" },
		{
			$set: {
				claimedAt: ctx.occurredAt,
				claimedBySteamId: me.steamId,
				claimedByUserId: me.userId,
				claimEventId: ctx.eventId,
				status: "claimed",
			},
		},
		{ session: ctx.session }
	);
	if (res.modifiedCount !== open.length) {
		return ctx.retry("BOUNTY_CHANGED", 500);
	}
	const claimedCents = open.reduce((sum, b) => sum + b.amountCents, 0);
	const balanceCents = await payCredits(
		eventSettlement(ctx, { victimSteamId: p.victimSteamId }),
		me,
		claimedCents
	);
	ctx.budget("p2pTransfersCents", claimedCents);
	ctx.hot(p.victimSteamId, "bounty.openCents", 0);
	ctx.touch(p.victimSteamId, "bounty");
	ctx.audit({ claimedCents, victimSteamId: p.victimSteamId });
	return {
		balanceCents,
		bounties: open.length,
		claimedCents,
		victimSteamId: p.victimSteamId,
	};
}

/** `GET /bounties/top`: open bounties grouped by target, biggest total first. */
export async function topBounties(
	page: number,
	limit: number
): Promise<BountiesTopPage> {
	const rows = await GameBountyModel.aggregate<{
		_id: string;
		last: Date;
		total: number;
	}>([
		{ $match: { amountCents: { $gt: 0 }, status: "open" } },
		{
			$group: {
				_id: "$targetSteamId",
				last: { $max: "$placedAt" },
				total: { $sum: "$amountCents" },
			},
		},
		{ $sort: { total: -1, _id: 1 } },
		{ $skip: page * limit },
		{ $limit: limit + 1 },
	]);
	const items = rows.slice(0, limit);
	const nameOf = await namesOf(items.map((r) => r._id));
	return {
		hasMore: rows.length > limit,
		items: items.map((r, i) => ({
			lastPlacedAt: unix(r.last),
			name: nameOf.get(r._id) ?? "",
			rank: page * limit + i + 1,
			steamId: r._id,
			totalCents: r.total,
		})),
		page,
	};
}
