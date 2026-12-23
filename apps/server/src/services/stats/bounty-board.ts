// Bounty board (/leaderboards/bounties): the open bounties by target (the
// in-game `!bounty` list), the hunters who collected the most, and the latest
// kills that collected one. Legacy titan bounties count too (imported into
// GameBounty, see packages/migrate repair:bounties).
import type {
	BountyBoard,
	BountyClaimRow,
	BountyHunterRow,
	BountyTargetRow,
	PlayerRef,
} from "@hype/contracts/stats";
import { GameBountyModel, ProfileModel } from "@hype/db";

import {
	headLook,
	headVictims,
	type StoredHeadLook,
} from "../bounty-heads/view";
import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "./player-ref";

export const BOUNTY_BOARD_LIMIT = 25;
export const BOUNTY_RECENT_LIMIT = 15;

const CLAIMED = {
	claimedBySteamId: { $nin: [null, ""] },
	status: "claimed",
} as const;

/** A card for every SteamID; a player without a profile shows their id. */
async function cardsOf(
	steamIds: readonly string[]
): Promise<(steamId: string) => PlayerRef> {
	const unique = [...new Set(steamIds)];
	const profiles = unique.length
		? await ProfileModel.find({ steamId: { $in: unique } })
				.select(PLAYER_PROJECTION)
				.lean<ProfileLean[]>()
		: [];
	const bySteamId = new Map(profiles.map((p) => [p.steamId, p]));
	const cards = new Map(
		unique.map((steamId) => {
			const profile = bySteamId.get(steamId);
			const player: PlayerRef = profile
				? playerRef(profile)
				: { avatar: "", name: steamId, nameColor: "", steamId };
			return [steamId, { player, profile }] as const;
		})
	);
	await addNameTags([...cards.values()]);
	return (steamId) =>
		cards.get(steamId)?.player ?? {
			avatar: "",
			name: steamId,
			nameColor: "",
			steamId,
		};
}

const iso = (date: Date | null | undefined): string =>
	date ? new Date(date).toISOString() : "";

export async function bountyBoard(
	limit = BOUNTY_BOARD_LIMIT,
	recentLimit = BOUNTY_RECENT_LIMIT
): Promise<BountyBoard> {
	const [wanted, hunters, recent, [totals]] = await Promise.all([
		GameBountyModel.aggregate<{
			_id: string;
			bounties: number;
			last: Date;
			total: number;
		}>([
			{ $match: { amountCents: { $gt: 0 }, status: "open" } },
			{
				$group: {
					_id: "$targetSteamId",
					bounties: { $sum: 1 },
					last: { $max: "$placedAt" },
					total: { $sum: "$amountCents" },
				},
			},
			{ $sort: { total: -1, _id: 1 } },
			{ $limit: limit },
		]),
		GameBountyModel.aggregate<{
			_id: string;
			bounties: number;
			heads: number;
			kills: number;
			total: number;
		}>([
			{ $match: CLAIMED },
			{
				$group: {
					_id: {
						at: "$claimedAt",
						h: "$claimedBySteamId",
						t: "$targetSteamId",
					},
					bounties: { $sum: 1 },
					// Every bounty of one kill holds the same head.
					head: { $max: { $cond: [{ $ifNull: ["$head", false] }, 1, 0] } },
					total: { $sum: "$amountCents" },
				},
			},
			{
				$group: {
					_id: "$_id.h",
					bounties: { $sum: "$bounties" },
					heads: { $sum: "$head" },
					kills: { $sum: 1 },
					total: { $sum: "$total" },
				},
			},
			{ $sort: { total: -1, _id: 1 } },
			{ $limit: limit },
		]),
		GameBountyModel.aggregate<{
			_id: { at: Date; h: string; t: string };
			bounties: number;
			head?: StoredHeadLook | null;
			total: number;
		}>([
			{ $match: { ...CLAIMED, claimedAt: { $type: "date" } } },
			{
				$group: {
					_id: {
						at: "$claimedAt",
						h: "$claimedBySteamId",
						t: "$targetSteamId",
					},
					bounties: { $sum: 1 },
					head: { $first: "$head" },
					total: { $sum: "$amountCents" },
				},
			},
			{ $sort: { "_id.at": -1 } },
			{ $limit: recentLimit },
		]),
		GameBountyModel.aggregate<{
			claimed: { bounties: number; cents: number }[];
			hunters: { n: number }[];
			open: { bounties: number; cents: number; targets: string[] }[];
		}>([
			{
				$facet: {
					claimed: [
						{ $match: CLAIMED },
						{
							$group: {
								_id: null,
								bounties: { $sum: 1 },
								cents: { $sum: "$amountCents" },
							},
						},
					],
					hunters: [
						{ $match: CLAIMED },
						{ $group: { _id: "$claimedBySteamId" } },
						{ $count: "n" },
					],
					open: [
						{ $match: { amountCents: { $gt: 0 }, status: "open" } },
						{
							$group: {
								_id: null,
								bounties: { $sum: 1 },
								cents: { $sum: "$amountCents" },
								targets: { $addToSet: "$targetSteamId" },
							},
						},
					],
				},
			},
		]),
	]);

	const [card, victims] = await Promise.all([
		cardsOf([
			...wanted.map((r) => r._id),
			...hunters.map((r) => r._id),
			...recent.flatMap((r) => [r._id.h, r._id.t]),
		]),
		headVictims(recent.flatMap((r) => (r.head ? [r._id.t] : []))),
	]);
	const open = totals?.open[0];
	const claimed = totals?.claimed[0];
	return {
		hunters: hunters.map(
			(r, i): BountyHunterRow => ({
				bounties: r.bounties,
				collectedCents: Math.round(r.total),
				heads: r.heads,
				kills: r.kills,
				player: card(r._id),
				rank: i + 1,
			})
		),
		recent: recent.map(
			(r): BountyClaimRow => ({
				bounties: r.bounties,
				cents: Math.round(r.total),
				claimedAt: iso(r._id.at),
				head: r.head ? headLook(r.head, victims.hidden(r._id.t)) : null,
				hunter: card(r._id.h),
				target: card(r._id.t),
			})
		),
		totals: {
			claimedBounties: claimed?.bounties ?? 0,
			claimedCents: Math.round(claimed?.cents ?? 0),
			hunters: totals?.hunters[0]?.n ?? 0,
			openBounties: open?.bounties ?? 0,
			openCents: Math.round(open?.cents ?? 0),
			targets: open?.targets.length ?? 0,
		},
		wanted: wanted.map(
			(r, i): BountyTargetRow => ({
				bounties: r.bounties,
				lastPlacedAt: iso(r.last),
				player: card(r._id),
				rank: i + 1,
				totalCents: Math.round(r.total),
			})
		),
	};
}
