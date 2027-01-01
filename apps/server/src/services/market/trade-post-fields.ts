// What a trade post stores, built from a validated request and checked
// against the poster's inventory and wallet (create and edit share it).
// Nothing is locked or moved: the checks only make sure a post starts true.
import {
	CREDITS_FOR_GEMS_MESSAGE,
	tradesCreditsForGems,
} from "@hype/contracts/market-limits";
import {
	TRADE_POST_MAX_CREDITS,
	TRADE_POST_MAX_GEMS,
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_WANTS,
	type TradePostWantKind,
} from "@hype/contracts/trade-post-limits";
import { InventoryItemModel } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { assertNotBroken } from "../inventory/broken";
import { storeCatalog } from "../inventory/catalog-cache";
import {
	type Actor,
	MarketError,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import { assertCopiesMayLeave } from "./item-hold";
import { assertAskable } from "./tradable";
import { cleanPostNotes } from "./trade-post-text";

export type PostWantInput =
	| { itemId: string; kind: "item" }
	| { amount: number; kind: "credits" | "gems" }
	| { kind: "offers" };

/** A validated request body: credits already in cents. */
export interface PostInput {
	allowOffers: boolean;
	/** A new post is for the poster's guild alone (#6340); an edit ignores it. */
	guildOnly?: boolean;
	hasCredits: number;
	hasGems: number;
	hasItems: string[];
	notes: string;
	/** False keeps a new post out of the activity feed (#1369); not stored. */
	shareToFeed?: boolean;
	wants: PostWantInput[];
}

const validAmount = (value: number, max: number): boolean =>
	Number.isSafeInteger(value) && value >= 0 && value <= max;

interface StoredWant {
	amount?: number;
	itemId?: ObjectId;
	kind: TradePostWantKind;
}

/** Wants without repeats: each item once, one credits, one gems, one "offers". */
function cleanWants(wants: PostWantInput[]): StoredWant[] {
	const seen = new Set<string>();
	const out: StoredWant[] = [];
	for (const want of wants) {
		const key =
			want.kind === "item" ? `item:${want.itemId.toLowerCase()}` : want.kind;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		if (want.kind === "item") {
			out.push({ itemId: toObjectId(want.itemId), kind: "item" });
		} else if (want.kind === "offers") {
			out.push({ kind: "offers" });
		} else {
			const max =
				want.kind === "credits" ? TRADE_POST_MAX_CREDITS : TRADE_POST_MAX_GEMS;
			if (!validAmount(want.amount, max) || want.amount === 0) {
				throw new MarketError(
					400,
					"INVALID_AMOUNT",
					`Enter a ${want.kind} amount above zero.`
				);
			}
			out.push({ amount: want.amount, kind: want.kind });
		}
	}
	if (out.length === 0 || out.length > TRADE_POST_MAX_WANTS) {
		throw new MarketError(
			400,
			"INVALID_WANTS",
			`Add between 1 and ${TRADE_POST_MAX_WANTS} things you want.`
		);
	}
	return out;
}

function assertHasSide(input: PostInput, itemCount: number) {
	if (
		!(
			validAmount(input.hasCredits, TRADE_POST_MAX_CREDITS) &&
			validAmount(input.hasGems, TRADE_POST_MAX_GEMS)
		)
	) {
		throw new MarketError(400, "INVALID_AMOUNT", "Invalid amount.");
	}
	if (itemCount > TRADE_POST_MAX_HAS) {
		throw new MarketError(
			400,
			"TOO_MANY_ITEMS",
			`At most ${TRADE_POST_MAX_HAS} items on one post.`
		);
	}
	if (itemCount === 0 && input.hasCredits === 0 && input.hasGems === 0) {
		throw new MarketError(
			400,
			"EMPTY",
			"Add at least one item, credits or gems you have."
		);
	}
}

/** Credits on one side and gems on the other would sell gems for credits. */
function assertNoCreditsForGems(input: PostInput, wants: StoredWant[]) {
	const wanted = (kind: "credits" | "gems") =>
		wants.find((w) => w.kind === kind)?.amount ?? 0;
	if (
		tradesCreditsForGems({
			myCredits: input.hasCredits,
			myGems: input.hasGems,
			theirCredits: wanted("credits"),
			theirGems: wanted("gems"),
		})
	) {
		throw new MarketError(400, "CREDITS_FOR_GEMS", CREDITS_FOR_GEMS_MESSAGE);
	}
}

/** The poster has at least the credits and gems the post shows. */
async function assertBalances(
	userId: ObjectId,
	input: PostInput,
	session: Session
) {
	if (input.hasCredits === 0 && input.hasGems === 0) {
		return;
	}
	const balances = await getBalances(userId, session);
	if (
		(balances?.credits ?? 0) < input.hasCredits ||
		(balances?.gems ?? 0) < input.hasGems
	) {
		throw new MarketError(
			400,
			"INSUFFICIENT",
			"You cannot post more credits or gems than you have."
		);
	}
}

/** Everything a post document stores, checked against the poster's inventory and wallet. */
export async function postFields(
	actor: Actor,
	input: PostInput,
	session: Session
) {
	const userId = toObjectId(actor.userId);
	// Lower case: ids are compared with `String(row._id)` below.
	const hasIds = [...new Set(input.hasItems.map((id) => id.toLowerCase()))];
	assertHasSide(input, hasIds.length);
	const wants = cleanWants(input.wants);
	assertNoCreditsForGems(input, wants);
	const notes = cleanPostNotes(input.notes);
	// Ownership: every Has item is an inventory row of the poster, right now.
	const rows = await InventoryItemModel.find(
		{ _id: { $in: hasIds.map(toObjectId) }, userId },
		{ heldUntil: 1, itemId: 1, "weapon.brokenAt": 1 },
		{ session }
	).lean();
	if (rows.length !== hasIds.length) {
		throw new MarketError(
			409,
			"ITEM_UNAVAILABLE",
			"One or more of these items is not in your inventory."
		);
	}
	for (const row of rows) {
		assertNotBroken(row, "traded");
	}
	await assertCopiesMayLeave(
		rows,
		{ actorId: userId, move: "trade", ownerId: userId },
		session
	);
	await assertBalances(userId, input, session);
	const byId = new Map(rows.map((r) => [String(r._id), r.itemId]));
	const has = hasIds.map((id) => ({
		inventoryItemId: toObjectId(id),
		itemId: byId.get(id) as ObjectId,
	}));
	const wantItemIds = wants.flatMap((w) => (w.itemId ? [w.itemId] : []));
	const hasItemIds = [...new Set(has.map((h) => String(h.itemId)))];
	const catalog = await storeCatalog([
		...hasItemIds,
		...wantItemIds.map(String),
	]);
	if (wantItemIds.some((id) => !catalog.has(String(id)))) {
		throw new MarketError(
			400,
			"UNKNOWN_ITEM",
			"One of the wanted items is not in the catalogue."
		);
	}
	for (const id of wantItemIds) {
		assertAskable(catalog.get(String(id)) ?? {});
	}
	const hasQualities = [
		...new Set(
			hasItemIds.flatMap((id) => {
				const quality = catalog.get(id)?.quality;
				return quality ? [quality] : [];
			})
		),
	];
	return {
		allowOffers: input.allowOffers,
		has,
		hasCredits: input.hasCredits,
		hasGems: input.hasGems,
		hasItemIds: hasItemIds.map(toObjectId),
		hasQualities,
		itemIds: [...new Set([...hasItemIds, ...wantItemIds.map(String)])].map(
			toObjectId
		),
		notes,
		wantItemIds,
		wants,
	};
}
