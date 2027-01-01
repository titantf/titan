// The new/edit trade post form as data: the draft the form edits, the request
// body it sends and the card it previews. Pure functions (unit-tested), no
// React.
import { CREDITS_FOR_GEMS_MESSAGE } from "@hype/contracts/market-limits";
import { dollarInputToCents } from "@hype/contracts/money";
import {
	TRADE_POST_MAX_CREDITS,
	TRADE_POST_MAX_GEMS,
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_WANTS,
	TRADE_POST_NOTES_MAX,
} from "@hype/contracts/trade-post-limits";

import type { InventoryEntry, MarketItem } from "../types";
import type {
	TradePost,
	TradePostBody,
	TradePostUsage,
	TradePostUser,
	TradePostWant,
} from "./types";

export interface PostDraft {
	allowOffers: boolean;
	/** For the poster's guild alone (#6340); chosen for a new post only. */
	guildOnly: boolean;
	/** Dollars as typed ("12.50"); empty = none. */
	hasCredits: string;
	/** Whole gems as typed; empty = none. */
	hasGems: string;
	/** Inventory item ids, in the order they were picked. */
	hasItems: string[];
	notes: string;
	/** Tell the activity feed about it (#1369); for a new post only. */
	shareToFeed: boolean;
	wantCredits: string;
	wantGems: string;
	wantItems: MarketItem[];
	/** "Open to offers". */
	wantOffers: boolean;
}

export const EMPTY_DRAFT: PostDraft = {
	allowOffers: true,
	guildOnly: false,
	hasCredits: "",
	hasGems: "",
	hasItems: [],
	notes: "",
	shareToFeed: true,
	wantCredits: "",
	wantGems: "",
	wantItems: [],
	wantOffers: true,
};

/** The field keeps a typed point and drops what follows it: "12." is 12. */
const DIGITS_RE = /^\d+\.?$/;

const dollars = (cents: number): string =>
	cents > 0 ? (cents / 100).toFixed(2) : "";

/** Cents of a typed dollar amount; 0 when empty, null when it is not an amount. */
export function centsOf(text: string): number | null {
	return text.trim() === "" ? 0 : dollarInputToCents(text);
}

/** A typed whole number of gems; 0 when empty, null when it is not one. */
export function gemsOf(text: string): number | null {
	const trimmed = text.trim();
	if (trimmed === "") {
		return 0;
	}
	const value = Number(trimmed);
	return DIGITS_RE.test(trimmed) && Number.isSafeInteger(value) ? value : null;
}

/** An existing post as a draft (edit). Items that left the inventory are dropped: they cannot be posted again. */
export function draftFromPost(post: TradePost): PostDraft {
	const amount = (kind: "credits" | "gems") =>
		post.wants.find((w) => w.kind === kind)?.amount ?? 0;
	return {
		allowOffers: post.allowOffers,
		guildOnly: post.guildOnly === true,
		hasCredits: dollars(post.has.credits),
		hasGems: post.has.gems > 0 ? String(post.has.gems) : "",
		hasItems: post.has.items
			.filter((entry) => !(entry.gone || entry.stopped))
			.map((entry) => entry.inventoryItemId),
		notes: post.notes,
		shareToFeed: true,
		wantCredits: dollars(amount("credits")),
		wantGems: amount("gems") > 0 ? String(amount("gems")) : "",
		wantItems: post.wants.flatMap((w) =>
			w.kind === "item" && w.item ? [w.item] : []
		),
		wantOffers: post.wants.some((w) => w.kind === "offers"),
	};
}

/** What the form starts with: the post to edit, or a new one. */
export const startDraft = (
	post: TradePost | undefined,
	startItem: string | undefined,
	guildOnly: boolean
): PostDraft =>
	post
		? draftFromPost(post)
		: {
				...EMPTY_DRAFT,
				guildOnly,
				hasItems: startItem ? [startItem] : [],
			};

/** What the kept draft of a new post is told apart by. */
export const newDraftName = (
	startItem: string | undefined,
	guildOnly: boolean
): string => startItem ?? (guildOnly ? "guild" : "");

/**
 * Items on the most posts allowed. The post being edited does not count
 * against itself.
 */
export function fullItems(
	usage: Pick<TradePostUsage, "itemUse" | "maxPostsPerItem"> | undefined,
	edited: TradePost | undefined
): Set<string> {
	if (!usage) {
		return new Set();
	}
	const own = new Set(edited?.has.items.map((entry) => entry.inventoryItemId));
	return new Set(
		usage.itemUse
			.filter(
				({ inventoryItemId, posts }) =>
					posts - (own.has(inventoryItemId) ? 1 : 0) >= usage.maxPostsPerItem
			)
			.map((use) => use.inventoryItemId)
	);
}

/**
 * The draft without the items its player no longer owns. A post being edited
 * says so itself for its own items: a very long inventory is not listed whole.
 */
export function withoutGone(
	draft: PostDraft,
	owned: { has: (inventoryItemId: string) => boolean },
	post?: TradePost
): PostDraft {
	const posted = new Map(
		post?.has.items.map((entry) => [
			entry.inventoryItemId,
			!(entry.gone || entry.stopped),
		])
	);
	return {
		...draft,
		hasItems: draft.hasItems.filter((id) => posted.get(id) ?? owned.has(id)),
	};
}

/** Wanted things in the draft: items + credits + gems + "offers". */
export const wantCount = (draft: PostDraft): number =>
	draft.wantItems.length +
	((centsOf(draft.wantCredits) ?? 0) > 0 ? 1 : 0) +
	((gemsOf(draft.wantGems) ?? 0) > 0 ? 1 : 0) +
	(draft.wantOffers ? 1 : 0);

export interface DraftErrors {
	has: string | null;
	hasCredits: string | null;
	hasGems: string | null;
	notes: string | null;
	wantCredits: string | null;
	wantGems: string | null;
	wants: string | null;
}

const amountError = (
	value: number | null,
	max: number,
	balance: number | null,
	unit: "credits" | "gems"
): string | null => {
	if (value === null) {
		return unit === "credits"
			? "Enter an amount like 12.50."
			: "Enter a whole number of gems.";
	}
	if (value > max) {
		return "That amount is above the limit for a post.";
	}
	if (balance !== null && value > balance) {
		return `You cannot post more ${unit} than you have.`;
	}
	return null;
};

/** What stops the draft from being posted (null per field when fine). The server checks all of it again. */
export function draftErrors(
	draft: PostDraft,
	balances: { credits: number; gems: number } | null
): DraftErrors {
	const hasCredits = centsOf(draft.hasCredits);
	const hasGems = gemsOf(draft.hasGems);
	const wantCredits = centsOf(draft.wantCredits);
	const wantGems = gemsOf(draft.wantGems);
	const hasNothing = draft.hasItems.length === 0 && !hasCredits && !hasGems;
	const wants = wantCount(draft);
	let wantsError: string | null = null;
	if (wants === 0) {
		wantsError = 'Add something you want, or switch on "Open to offers".';
	} else if (wants > TRADE_POST_MAX_WANTS) {
		wantsError = `A post can want at most ${TRADE_POST_MAX_WANTS} things.`;
	}
	let hasError: string | null = null;
	if (hasNothing) {
		hasError = "Pick at least one item, or enter credits or gems you have.";
	} else if (draft.hasItems.length > TRADE_POST_MAX_HAS) {
		hasError = `A post can show at most ${TRADE_POST_MAX_HAS} items.`;
	}
	return {
		has: hasError,
		hasCredits: amountError(
			hasCredits,
			TRADE_POST_MAX_CREDITS,
			balances?.credits ?? null,
			"credits"
		),
		hasGems: amountError(
			hasGems,
			TRADE_POST_MAX_GEMS,
			balances?.gems ?? null,
			"gems"
		),
		notes:
			draft.notes.length > TRADE_POST_NOTES_MAX
				? `Notes can be at most ${TRADE_POST_NOTES_MAX} characters.`
				: null,
		// Credits never buy gems (the server refuses CREDITS_FOR_GEMS).
		wantCredits:
			amountError(wantCredits, TRADE_POST_MAX_CREDITS, null, "credits") ??
			(wantCredits && hasGems ? CREDITS_FOR_GEMS_MESSAGE : null),
		wantGems:
			amountError(wantGems, TRADE_POST_MAX_GEMS, null, "gems") ??
			(wantGems && hasCredits ? CREDITS_FOR_GEMS_MESSAGE : null),
		wants: wantsError,
	};
}

/** The request body of POST /api/market/posts and PATCH /api/market/posts/:id. */
export function draftToBody(draft: PostDraft): TradePostBody {
	const wants: TradePostBody["wants"] = draft.wantItems.map((item) => ({
		itemId: item.id,
		kind: "item" as const,
	}));
	if ((centsOf(draft.wantCredits) ?? 0) > 0) {
		wants.push({ amount: draft.wantCredits.trim(), kind: "credits" });
	}
	const gems = gemsOf(draft.wantGems) ?? 0;
	if (gems > 0) {
		wants.push({ amount: gems, kind: "gems" });
	}
	if (draft.wantOffers) {
		wants.push({ kind: "offers" });
	}
	return {
		allowOffers: draft.allowOffers,
		...(draft.guildOnly ? { guildOnly: true } : {}),
		hasCredits: draft.hasCredits.trim() || 0,
		hasGems: gemsOf(draft.hasGems) ?? 0,
		hasItems: draft.hasItems,
		notes: draft.notes.trim(),
		...(draft.shareToFeed ? {} : { shareToFeed: false }),
		wants,
	};
}

/** The card the draft will become, for the live preview. */
export function draftToPreview(
	draft: PostDraft,
	inventory: ReadonlyMap<string, InventoryEntry>,
	user: TradePostUser
): TradePost {
	const wants: TradePostWant[] = draft.wantItems.map((item) => ({
		amount: null,
		item,
		kind: "item",
	}));
	const credits = centsOf(draft.wantCredits) ?? 0;
	if (credits > 0) {
		wants.push({ amount: credits, item: null, kind: "credits" });
	}
	const gems = gemsOf(draft.wantGems) ?? 0;
	if (gems > 0) {
		wants.push({ amount: gems, item: null, kind: "gems" });
	}
	if (draft.wantOffers) {
		wants.push({ amount: null, item: null, kind: "offers" });
	}
	return {
		allowOffers: draft.allowOffers,
		bumpedAt: "",
		closedAt: null,
		closedReason: null,
		code: "",
		createdAt: "",
		expiresAt: "",
		...(draft.guildOnly ? { guildOnly: true } : {}),
		has: {
			credits: centsOf(draft.hasCredits) ?? 0,
			gems: gemsOf(draft.hasGems) ?? 0,
			items: draft.hasItems.map((id) => ({
				gone: false,
				inventoryItemId: id,
				item: inventory.get(id)?.item ?? null,
			})),
		},
		id: "preview",
		isOwner: true,
		nextBumpAt: "",
		notes: draft.notes.trim(),
		offerCount: null,
		status: "open",
		user,
		wants,
	};
}
