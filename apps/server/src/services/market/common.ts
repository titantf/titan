// Shared helpers for the market package (listings, mystery boxes, trades).
// Kept free of HTTP/env imports so the services can be unit-tested directly.
// The package is written in Effect (docs/CONVENTIONS.md "Effect (service
// layer)"): every `xEffect` is the service, `x` its promise wrapper for
// callers that are not Effect code yet. The shared reads and `notify` below
// are single Mongoose calls: `x` is the query, `xEffect` runs it through
// `fromPromise`.

import { plainText } from "@hype/contracts/colour-codes";
import { DomainError } from "@hype/contracts/errors";
import { publicEffectFunction } from "@hype/contracts/item-effect-functions";
import { itemTypeSearchTexts } from "@hype/contracts/item-type-names";
import type { MarketItem, MarketUser } from "@hype/contracts/market";
import { dollarInputToCents } from "@hype/contracts/money";
import { titleColourCode } from "@hype/contracts/player-titles";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { unusualName } from "@hype/contracts/unusual-effects";
import {
	mongoose,
	type NotificationCategory,
	NotificationModel,
	StoreItemModel,
} from "@hype/db";
import { cursorFilter, InvalidCursorError } from "@hype/db/lib/pagination";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, trySync } from "../../lib/effect/promise";
import { loadProfileCards } from "../core/user-cards";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** Domain error thrown by market services; the global `onError` renders it. */
export class MarketError extends DomainError {
	declare readonly status: 400 | 403 | 404 | 409;
	constructor(
		status: MarketError["status"],
		code: string,
		message: string,
		details?: unknown
	) {
		super(status, code, message, details);
		this.name = "MarketError";
	}
}

/** Fail with a `MarketError` (typed: `Effect<never, MarketError>`). */
export const marketFail = (
	status: MarketError["status"],
	code: string,
	message: string,
	details?: unknown
): Effect.Effect<never, MarketError> =>
	Effect.fail(new MarketError(status, code, message, details));

/** `cursorFilter` with its `400 INVALID_CURSOR` as a typed failure. */
export const cursorFilterEffect = (
	cursor: string | undefined,
	field: string,
	direction: 1 | -1
): Effect.Effect<Record<string, unknown>, InvalidCursorError> =>
	trySync(
		() => cursorFilter(cursor, field, direction),
		(error): error is InvalidCursorError => error instanceof InvalidCursorError
	);

/** Promise code of the package that throws `MarketError` declares it (`tryFromPromise`). */
export const isMarketError = (error: unknown): error is MarketError =>
	error instanceof MarketError;

/** Wallet calls (`transfer`, `applyDeltas`) declare this failure (`tryFromPromise`). */
export const isInsufficientFunds = (
	error: unknown
): error is InsufficientFunds => error instanceof InsufficientFunds;

export type Id = string | ObjectId;

export const toObjectId = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export { isObjectIdString } from "@hype/db/lib/text";

/** Actor of a market operation (the signed-in user). */
export interface Actor {
	name: string;
	steamId: string | null;
	userId: Id;
}

/* ------------------------------- item views ------------------------------- */

/** Legacy item names embed `#RRGGBB` colour codes and `''` escapes; strip for display. */
export const displayName = (name: string): string => plainText(name).trim();

export type ItemView = MarketItem;

interface StoreItemLean {
	_id: ObjectId;
	description?: string;
	function?: string | null;
	image?: string;
	legacyId?: number | string | null;
	name: string;
	price?: number;
	quality?: string;
	type?: string;
}

export const toItemView = (item: StoreItemLean): ItemView => ({
	description: displayName(item.description ?? ""),
	// A title carries its own colour too (#517): market tiles and preview
	// cards draw its tag in it instead of its rarity's.
	effect: publicEffectFunction(item) ?? titleColourCode(item),
	id: String(item._id),
	image: item.image ?? "",
	legacyId: item.legacyId ?? null,
	name: displayName(item.name),
	price: item.price ?? 0,
	quality: item.quality ?? "Common",
	type: item.type ?? "",
});

/**
 * `item` as one copy shows it: with the effect of an Unusual title (#1449,
 * `InventoryItem.unusual`), else the item itself. The views are shared by
 * every copy of an item, so the effect goes on a new object.
 */
export const asCopy = (
	item: ItemView | null | undefined,
	effectId: unknown
): ItemView | null => {
	const unusual = unusualView(effectId);
	return item && unusual ? { ...item, unusual } : (item ?? null);
};

/** Load catalog items by id → Map(id → ItemView). */
export async function loadItemViews(
	ids: Iterable<Id>,
	session?: Session | null
): Promise<Map<string, ItemView>> {
	const unique = [...new Set([...ids].map(String))];
	if (unique.length === 0) {
		return new Map();
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: unique } },
		{
			description: 1,
			function: 1,
			image: 1,
			legacyId: 1,
			name: 1,
			price: 1,
			quality: 1,
			type: 1,
		},
		{ session }
	).lean<StoreItemLean[]>();
	return new Map(items.map((i) => [String(i._id), toItemView(i)]));
}

/** `loadItemViews` for Effect code. */
export const loadItemViewsEffect = (
	ids: Iterable<Id>,
	session?: Session | null
): Effect.Effect<Map<string, ItemView>> =>
	fromPromise(() => loadItemViews(ids, session));

/** Case-insensitive "quality name" search (legacy UPPER(CONCAT(quality,' ',name)) LIKE). */
export const matchesSearch = (item: ItemView, search?: string): boolean => {
	if (!search) {
		return true;
	}
	// A new type name also finds the stored one (#846).
	const text = itemLabel(item).toUpperCase();
	return itemTypeSearchTexts(search.trim()).some((s) =>
		text.includes(s.toUpperCase())
	);
};

/* ------------------------------ user summaries ---------------------------- */

export type UserSummary = MarketUser;

interface ProfileLean {
	avatar?: string;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	steamId: string;
	userId: ObjectId;
}

export const toUserSummary = (p: ProfileLean): UserSummary => ({
	avatar: p.avatar ?? "",
	legacyId: p.legacyId ?? null,
	name: p.name || "Unknown",
	nameColor: p.nameColor ?? "",
	steamId: p.steamId,
	userId: String(p.userId),
});

export async function loadUserSummaries(
	userIds: Iterable<Id>
): Promise<Map<string, UserSummary>> {
	const cards = await loadProfileCards(userIds);
	return new Map(
		[...cards].map(([id, p]) => [id, { ...p, name: p.name || "Unknown" }])
	);
}

/** `loadUserSummaries` for Effect code. */
export const loadUserSummariesEffect = (
	userIds: Iterable<Id>
): Effect.Effect<Map<string, UserSummary>> =>
	fromPromise(() => loadUserSummaries(userIds));

export const unknownUser = (userId: Id): UserSummary => ({
	avatar: "",
	legacyId: null,
	name: "Unknown",
	nameColor: "",
	steamId: "",
	userId: String(userId),
});

/* ------------------------------ notifications ----------------------------- */

export interface NotifyInput {
	category: NotificationCategory;
	message: string;
	payload?: Record<string, unknown>;
	recipientId: Id;
	senderId?: Id;
	title: string;
	type: string;
}

/** Insert notifications (inside the caller's transaction when `session` is given). */
export async function notify(
	inputs: NotifyInput[],
	session?: Session | null
): Promise<void> {
	if (inputs.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		inputs.map((n) => ({
			...n,
			recipientId: toObjectId(n.recipientId),
			senderId: n.senderId ? toObjectId(n.senderId) : undefined,
		})),
		{ session: session ?? undefined }
	);
}

/** `notify` for Effect code. */
export const notifyEffect = (
	inputs: NotifyInput[],
	session?: Session | null
): Effect.Effect<void> =>
	inputs.length === 0
		? Effect.void
		: fromPromise(() => notify(inputs, session));

/** "$12.34" from cents (legacy notification copy). */
export const dollars = (cents: number): string =>
	`$${(cents / 100).toFixed(2)}`;

/**
 * Dollar input → integer cents ≥ 0, or 400 `INVALID_AMOUNT`. Uses the
 * contracts grammar (`dollarInputToCents`): "1e2", "0x10" and 12.345 are
 * rejected instead of silently becoming 10000 / 1600 / 1235 cents.
 */
export function parseDollars(value: unknown): number {
	const cents =
		typeof value === "string" || typeof value === "number"
			? dollarInputToCents(value)
			: null;
	if (cents === null) {
		throw new MarketError(
			400,
			"INVALID_AMOUNT",
			"Enter a valid dollar amount."
		);
	}
	return cents;
}

/** "Rare Cool Hat", "Unusual Rare Title: Boss" (notification / toast copy). */
export const itemLabel = (item: ItemView | null | undefined): string =>
	item ? unusualName(item.unusual, `${item.quality} ${item.name}`) : "item";
