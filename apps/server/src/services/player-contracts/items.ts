// Item rewards of a workshop contract (#1496): what each completion pays on
// top of the credits. Two sources, decided by who posts it:
//   author   their own copies, held for every slot when the contract is
//            created, paid at turn-in, and what is left goes back when the
//            contract is settled (./money.ts settleContract)
//   staff    any item of the reward catalogue; nothing is held, the copies
//            are created when a player is paid, and the staff log names them
import type { ItemRewardInput } from "@hype/contracts/item-rewards";
import {
	ITEM_REWARD_LIMITS as I,
	type RewardItems,
} from "@hype/contracts/item-rewards";
import { mongoose } from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import type { StaffActor } from "../admin/logs";
import {
	assertRewardItems,
	describeRewards,
	maxRewardQuantity,
	searchRewardItems,
} from "../challenges/factory-rewards";
import {
	grantResolved,
	resolveRewards,
} from "../game/challenges-contracts/rewards";
import type { EventCtx } from "../game/core/registry";
import { assertGivable, searchOwnItems } from "../item-rewards/own";
import { holdPot, type PotLine, payFromPot } from "../item-rewards/pot";
import { assertTransferAllowed } from "../market/transfer-guard";
import { contractInvalid } from "./errors";
import { potOf } from "./money";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Set when the author is staff: they give catalogue items. */
export interface StaffGiver {
	actor: StaffActor;
	isRoot: boolean;
}

export interface PreparedItems {
	/** The author's own copies (held), not staff items. */
	held: boolean;
	lines: PotLine[];
	names: Map<string, string>;
	/** "3 × Name Tag, 1 × Trail" for the staff log. */
	text: string;
}

interface WithItems {
	itemRewards?: Iterable<{ itemId: Id; quantity: number }> | null;
}

/** The stored reward items of a contract, as plain lines. */
export const linesOf = (pc: WithItems): PotLine[] =>
	Array.from(pc.itemRewards ?? [], (r) => ({
		itemId: r.itemId,
		quantity: r.quantity,
	}));

/** Copies one completion pays. */
export const copiesOf = (lines: readonly PotLine[]): number =>
	lines.reduce((n, line) => n + line.quantity, 0);

/** Check the items an author attaches, before anything is written. */
export async function prepareItems(
	rewards: readonly ItemRewardInput[],
	slots: number,
	staff: StaffGiver | null
): Promise<PreparedItems> {
	const ids = rewards.map((r) => r.itemId);
	if (new Set(ids).size !== ids.length) {
		throw contractInvalid("The same item is there twice.", "itemRewards");
	}
	const lines = rewards.map((r) => ({
		itemId: new mongoose.Types.ObjectId(r.itemId),
		quantity: r.quantity,
	}));
	if (staff) {
		const checked = await assertRewardItems([...rewards], {
			isRoot: staff.isRoot,
		});
		return {
			held: false,
			lines,
			names: new Map(checked.map((c) => [c.itemId, c.name])),
			text: describeRewards(checked),
		};
	}
	if (copiesOf(lines) * slots > I.heldMax) {
		throw contractInvalid(
			`One contract can hold at most ${I.heldMax} items. Lower the number of items or players.`,
			"itemRewards"
		);
	}
	const names = await assertGivable(ids);
	return {
		held: lines.length > 0,
		lines,
		names,
		text: describeRewards(
			rewards.map((r) => ({ ...r, name: names.get(r.itemId) ?? r.itemId }))
		),
	};
}

/** Hold the author's copies for every slot (inside the create transaction). */
export async function holdItemsFor(
	pcId: Id,
	author: { steamId: string; userId: Id },
	items: PreparedItems,
	slots: number,
	now: Date,
	session: Session
): Promise<void> {
	if (!items.held) {
		return;
	}
	await assertTransferAllowed({ actor: author, kind: "gift", now, session });
	await holdPot(
		author.userId,
		items.lines.map((line) => ({ ...line, quantity: line.quantity * slots })),
		items.names,
		potOf(pcId),
		session
	);
}

/** Pay one completion's items (inside the turn-in transaction). */
export async function payItems(
	ctx: EventCtx,
	pc: WithItems & { _id: Id; itemsHeld?: boolean | null },
	winner: { steamId: string; userId: Id }
): Promise<{ rewards: RewardView[]; skipped: string[] }> {
	const lines = linesOf(pc);
	if (lines.length === 0) {
		return { rewards: [], skipped: [] };
	}
	const resolved = await resolveRewards(lines, ctx.session);
	if (!pc.itemsHeld) {
		const { granted, skipped } = await grantResolved(
			ctx,
			winner.userId,
			resolved,
			{ reason: "contracts.turnIn", xpReason: "contract" }
		);
		return { rewards: granted, skipped };
	}
	const paid = await payFromPot(potOf(pc._id), lines, winner, ctx.session);
	if (paid === null) {
		// Every slot was held at create and each completion takes one share, so a
		// free slot without its items means the books are wrong: pay nothing.
		throw new Error(`player contract ${String(pc._id)}: reward items missing`);
	}
	ctx.touch(winner.steamId, "inventory");
	return { rewards: resolved.map((r) => r.view), skipped: [] };
}

/** The items the signed-in author may offer (the designer's picker). */
export async function rewardItemsFor(
	userId: string,
	q: string,
	staff: StaffGiver | null
): Promise<RewardItems> {
	if (!staff) {
		return {
			items: await searchOwnItems(userId, q),
			maxQuantity: I.quantityMax,
			source: "inventory",
		};
	}
	const items = await searchRewardItems(q, { isRoot: staff.isRoot });
	return {
		items: items.map((item) => ({ ...item, available: null })),
		maxQuantity: Math.min(maxRewardQuantity(staff.isRoot), I.quantityMax),
		source: "catalogue",
	};
}
