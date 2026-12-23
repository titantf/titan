// Item rewards of an event's campaign (#1496) that a player gives: their own
// copies, held for a number of players when the event is saved. Each contract
// has its own pot and so has finishing the campaign: the first players who
// finish take a share, and what is left goes back when the event is over,
// cancelled, or gets other contracts. Staff rewards come from the catalogue
// and never pass here.
import type { EventCampaignPlan } from "@hype/contracts/event-campaign";
import {
	ITEM_REWARD_LIMITS as I,
	playersPaidBy,
} from "@hype/contracts/item-reward-limits";
import {
	BankItemModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { notify } from "../core/notifications";
import type { HoldRef } from "../inventory/holds";
import { assertTransferAllowed } from "../market/transfer-guard";
import { ItemRewardError } from "./errors";
import { assertGivable, offerableCounts } from "./own";
import { holdPot, type PotLine, returnPot, shortError } from "./pot";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** The player whose items a campaign gives away. */
export interface Giver {
	/** Item names by id. */
	names: Map<string, string>;
	/** How many players can earn each reward. */
	players: number;
	steamId: string;
	userId: Id;
}

const oid = (id: Id | string) => new mongoose.Types.ObjectId(String(id));

/** The items that finishing one contract pays. */
export const taskPot = (challengeId: Id): HoldRef => ({
	refId: challengeId,
	refType: "Challenge",
});

/** The items that finishing the campaign pays. */
export const finishPot = (setId: Id): HoldRef => ({
	refId: setId,
	refType: "ChallengeSet",
});

const POT_TYPES = ["Challenge", "ChallengeSet"];

const invalid = (message: string) =>
	new ItemRewardError(400, "INVALID_REWARD", message);

/** Check the items a player gives, before anything is written. */
export async function prepareGiver(
	actor: { steamId?: string | null; userId: string },
	{ contracts, finish, players }: EventCampaignPlan
): Promise<Giver | null> {
	const rewards = [...contracts.flatMap((c) => c.rewards), ...finish.rewards];
	if (rewards.length === 0) {
		return null;
	}
	if (!actor.steamId) {
		throw invalid("Sign in with Steam to give items as a reward.");
	}
	if (players < 1) {
		throw invalid("Say how many players can earn the rewards.");
	}
	if (rewards.some((r) => r.quantity > I.quantityMax)) {
		throw invalid(`A player can get at most ${I.quantityMax} of one item.`);
	}
	const copies = rewards.reduce((n, r) => n + r.quantity, 0) * players;
	if (copies > I.heldMax) {
		throw invalid(
			`One campaign can hold at most ${I.heldMax} items. Lower the number of items or players.`
		);
	}
	const ids = [...new Set(rewards.map((r) => r.itemId.toLowerCase()))];
	return {
		names: await assertGivable(ids),
		players,
		steamId: actor.steamId,
		userId: oid(actor.userId),
	};
}

/** Hold the copies of every pot, all or nothing. Returns the count. */
export async function holdCampaign(
	{ names, players, steamId, userId }: Giver,
	pots: readonly { lines: readonly PotLine[]; ref: HoldRef }[],
	now: Date,
	session: Session
): Promise<number> {
	await assertTransferAllowed({
		actor: { steamId, userId },
		kind: "gift",
		now,
		session,
	});
	// One item can be in several pots: count it over all of them first, so the
	// author reads what the campaign needs as a whole.
	const needs = new Map<string, number>();
	for (const { itemId, quantity } of pots.flatMap((pot) => pot.lines)) {
		const id = String(itemId);
		needs.set(id, (needs.get(id) ?? 0) + quantity * players);
	}
	const counts = await offerableCounts(userId, [...needs.keys()], session);
	for (const [id, need] of needs) {
		const has = counts.get(id) ?? 0;
		if (has < need) {
			throw shortError(names.get(id) ?? "that item", has, need);
		}
	}
	let held = 0;
	for (const { lines, ref } of pots) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one pot after the other
		held += await holdPot(
			userId,
			lines.map((line) => ({ ...line, quantity: line.quantity * players })),
			names,
			ref,
			session
		);
	}
	return held;
}

/** The held copies of a campaign's pots. */
const heldRows = (refIds: readonly (Id | string)[]) => ({
	deleted: false,
	locked: true,
	"lockRef.refId": { $in: refIds.map(oid) },
	"lockRef.refType": { $in: POT_TYPES },
});

const challengeIds = async (setId: Id, session?: Session) =>
	(
		await ChallengeModel.find(
			{ setId },
			{ _id: 1 },
			session ? { session } : {}
		).lean()
	).map((c) => c._id);

/** Give back what the pots of a campaign still hold. Returns the count. */
export async function returnCampaign(
	setId: Id,
	session: Session
): Promise<number> {
	const pots = [
		finishPot(setId),
		...(await challengeIds(setId, session)).map(taskPot),
	];
	let returned = 0;
	for (const pot of pots) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one pot after the other
		returned += await returnPot(pot, session);
	}
	return returned;
}

/** The copies a campaign holds now, by item. */
export async function heldByCampaign(
	setId: Id
): Promise<{ copies: number; itemId: string }[]> {
	const rows = await BankItemModel.aggregate<{ _id: Id; copies: number }>([
		{ $match: heldRows([setId, ...(await challengeIds(setId))]) },
		{ $group: { _id: "$itemId", copies: { $sum: 1 } } },
	]);
	return rows.map((r) => ({ copies: r.copies, itemId: String(r._id) }));
}

type Lines = readonly { itemId: string; quantity: number }[];

/**
 * How many more players each pot can pay: `rewards` has the items of one share
 * by the id of its contract or campaign. Those without a reward are left out.
 */
export async function sharesLeft(
	rewards: ReadonlyMap<string, Lines>
): Promise<Map<string, number>> {
	const pots = [...rewards].filter(([, lines]) => lines.length > 0);
	if (pots.length === 0) {
		return new Map();
	}
	const rows = await BankItemModel.aggregate<{
		_id: { item: Id; pot: Id };
		n: number;
	}>([
		{ $match: heldRows(pots.map(([id]) => id)) },
		{
			$group: {
				_id: { item: "$itemId", pot: "$lockRef.refId" },
				n: { $sum: 1 },
			},
		},
	]);
	const held = new Map(rows.map((r) => [`${r._id.pot}:${r._id.item}`, r.n]));
	return new Map(
		pots.map(([id, lines]) => [
			id,
			Math.min(
				...lines.map((line) =>
					playersPaidBy(held.get(`${id}:${line.itemId}`) ?? 0, line.quantity)
				)
			),
		])
	);
}

/** Take the rewards that have run out off what a page is about to show. */
export async function dropSpent(
	shown: readonly Map<string, Lines>[],
	potIds: readonly string[]
): Promise<void> {
	const rewards = new Map<string, Lines>();
	for (const id of potIds) {
		const lines = shown.map((map) => map.get(id)).find(Boolean);
		if (lines) {
			rewards.set(id, lines);
		}
	}
	for (const [id, left] of await sharesLeft(rewards)) {
		if (left === 0) {
			for (const map of shown) {
				map.delete(id);
			}
		}
	}
}

const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/**
 * The campaign is over or off: give the host back what nobody earned and tell
 * them. Happens once: the pack is marked in the same transaction. A campaign
 * without a player's items is left alone.
 */
export const closeCampaign = (
	setId: Id,
	now: Date,
	session?: Session
): Promise<void> =>
	withTransaction(
		async (tx) => {
			const set = await ChallengeSetModel.findOneAndUpdate(
				{
					_id: setId,
					rewardsFrom: { $type: "objectId" },
					rewardsReturnedAt: null,
				},
				{ $set: { rewardsReturnedAt: now } },
				{ session: tx }
			).lean<{ eventId?: Id | null; name: string; rewardsFrom: Id }>();
			if (!set) {
				return;
			}
			const returned = await returnCampaign(setId, tx);
			if (returned > 0) {
				await notify(
					{
						href: `/events/${set.eventId}`,
						message: `${items(returned)} that nobody earned in your event campaign "${set.name}" went back to your inventory.`,
						recipientId: set.rewardsFrom,
						title: "Reward items returned",
						type: "event.items_returned",
					},
					tx
				);
			}
			logEvent("info", {
				action: "event_campaigns.items_returned",
				campaign: { copies: returned, id: String(setId) },
			});
		},
		{ session }
	);
