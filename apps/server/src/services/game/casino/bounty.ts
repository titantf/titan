// Bounties (legacy titan/bounty/function.sp, rows 150–155): a player escrows
// credits on a target present on the same server; the target's killer
// collects every open bounty on them and takes their head as a trophy (#52).
// Both moves are player-to-player value and count against the server's p2p
// budget.
import { GameBountyModel, GamePlayerLookModel } from "@hype/db";
import type {
	BountiesTopPage,
	BountyClaimPayload,
	BountyClaimResult,
	BountyPlacePayload,
	BountyPlaceResult,
	BountySection,
} from "@hype/game-contract";

import { giveBountyHead } from "../../bounty-heads/give";
import { headVictims, type StoredHeadItem } from "../../bounty-heads/view";
import { causeServer } from "../core/item-cause";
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

/** The victim's stored look for the class they died as. */
interface LookAtKill {
	items?: StoredHeadItem[];
	team?: "red" | "blu";
}

/**
 * The victim's head for a claim: the class they died as, in the cosmetics of
 * their last look as that class (none stored, or the victim keeps their look
 * to themselves: the bare class head). Null when the plugin did not send the
 * class (an older plugin).
 */
async function headOf(
	ctx: EventCtx,
	p: BountyClaimPayload
): Promise<{
	class: string;
	items: StoredHeadItem[];
	name: string;
	team: "red" | "blu";
} | null> {
	if (!p.victimClass) {
		return null;
	}
	const key = `looks.${p.victimClass}`;
	const doc = await GamePlayerLookModel.findOne(
		{ steamId: p.victimSteamId },
		{ [key]: 1 },
		{ session: ctx.session }
	).lean<{ looks?: Record<string, LookAtKill> }>();
	const look = doc?.looks?.[p.victimClass];
	const victims = await headVictims([p.victimSteamId], ctx.session);
	return {
		class: p.victimClass,
		items: victims.hidden(p.victimSteamId) ? [] : (look?.items ?? []),
		name: victims.name(p.victimSteamId) ?? "",
		team: p.victimTeam ?? look?.team ?? "red",
	};
}

/** Heads a hunter has taken (one per claiming kill). */
async function headCount(
	ctx: EventCtx,
	hunterSteamId: string
): Promise<number> {
	const ids = await GameBountyModel.distinct("claimEventId", {
		claimedBySteamId: hunterSteamId,
		head: { $exists: true },
	}).session(ctx.session);
	return ids.length;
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
	const taken = await headOf(ctx, p);
	const head = taken && {
		class: taken.class,
		items: taken.items,
		team: taken.team,
	};
	const res = await GameBountyModel.updateMany(
		{ _id: { $in: open.map((b) => b._id) }, status: "open" },
		{
			$set: {
				claimedAt: ctx.occurredAt,
				claimedBySteamId: me.steamId,
				claimedByUserId: me.userId,
				claimEventId: ctx.eventId,
				status: "claimed",
				...(head ? { head } : {}),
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
	if (taken && head) {
		await giveBountyHead(
			me,
			{
				...head,
				amountCents: claimedCents,
				claimedAt: ctx.occurredAt,
				claimEventId: ctx.eventId,
				serverId: ctx.server._id,
				serverName: ctx.server.name,
				victimName: taken.name,
				victimSteamId: p.victimSteamId,
			},
			ctx.session,
			{
				ref: { id: ctx.gameEventId, type: "GameEvent" },
				server: await causeServer(ctx),
			}
		);
		ctx.touch(me.steamId, "inventory");
	}
	ctx.budget("p2pTransfersCents", claimedCents);
	ctx.hot(p.victimSteamId, "bounty.openCents", 0);
	ctx.touch(p.victimSteamId, "bounty");
	ctx.audit({
		claimedCents,
		head: head?.class ?? null,
		victimSteamId: p.victimSteamId,
	});
	return {
		balanceCents,
		bounties: open.length,
		claimedCents,
		head: head !== null,
		heads: await headCount(ctx, me.steamId),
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
