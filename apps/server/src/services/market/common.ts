// Shared helpers for the market package (listings, mystery boxes, trades).
// Kept free of HTTP/env imports so the services can be unit-tested directly.
// The package is written in Effect (docs/CONVENTIONS.md "Effect (service
// layer)"): every `xEffect` is the service, `x` its promise wrapper for
// callers that are not Effect code yet. The shared reads and `notify` below
// are single Mongoose calls: `x` is the query, `xEffect` runs it through
// `fromPromise`.

import { colouredName, plainText } from "@hype/contracts/colour-codes";
import { DomainError } from "@hype/contracts/errors";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { itemSearchMatcher, itemSearchText } from "@hype/contracts/item-search";
import type { MarketItem, MarketUser } from "@hype/contracts/market";
import { dollarInputToCents } from "@hype/contracts/money";
import { tagColourCode } from "@hype/contracts/name-tags";
import { titleColourCode } from "@hype/contracts/player-titles";
import { publicEffectFunction } from "@hype/contracts/public-item-function";
import { shinyName } from "@hype/contracts/shiny";
import { unusualName } from "@hype/contracts/unusual-effects";
import {
	mongoose,
	type NotificationCategory,
	NotificationModel,
	StoreItemModel,
} from "@hype/db";
import {
	cursorFilter,
	decodeCursor,
	InvalidCursorError,
} from "@hype/db/lib/pagination";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise, trySync } from "../../lib/effect/promise";
import { loadProfileCards } from "../core/user-cards";
import { copyDetail } from "../inventory/copy-words";
import { withCopy } from "../inventory/item-copies";
import { withoutFiller } from "../inventory/legacy-explanations";
import { hidesItem } from "../inventory/present-view";
import {
	gemPriceValue,
	SHOP_PRICE_FIELDS,
	type ShopPriced,
} from "./shop-value";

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

/** Cursor value of a row without the date it is sorted by: never a date. */
export const NO_DATE = 0;

/**
 * The rest of a list sorted by `field` (a date), newest first, after a cursor.
 * Rows of the old site without that date sort last, by `_id`, and match no
 * range of dates.
 */
export const datedCursorEffect = (cursor: string | undefined, field: string) =>
	Effect.map(
		cursorFilterEffect(cursor, field, -1),
		(after): Record<string, unknown> => {
			const last = decodeCursor(cursor);
			if (!last) {
				return after;
			}
			return last.value === NO_DATE
				? { _id: { $lt: toObjectId(last.id) }, [field]: null }
				: { $or: [after, { [field]: null }] };
		}
	);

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

interface StoreItemLean extends ShopPriced {
	_id: ObjectId;
	description?: string;
	function?: string | null;
	image?: string;
	legacyId?: number | string | null;
	name: string;
	quality?: string;
	type?: string;
}

export const toItemView = (item: StoreItemLean): ItemView => ({
	colouredName: colouredName(item),
	description: displayName(withoutFiller(item.description ?? "")),
	// A title and a name tag carry their own colour too (#517): market tiles
	// and preview cards draw them in it instead of the rarity's.
	effect:
		publicEffectFunction(item) ?? titleColourCode(item) ?? tagColourCode(item),
	id: String(item._id),
	image: item.image ?? "",
	legacyId: item.legacyId ?? null,
	name: displayName(item.name),
	price: item.price ?? 0,
	quality: item.quality ?? "Common",
	shopValue: gemPriceValue(item) ?? undefined,
	type: item.type ?? "",
});

/**
 * `item` as one copy shows it (#1621): with the copy's own fields
 * (../inventory/item-copies.ts), or as the present when the copy is a Gift
 * Wrap somebody else wrapped (#1351). The definition id and the price would
 * tell what is inside, so a present has neither. The views are shared by
 * every copy of an item, so a copy is a new object.
 */
export const asCopy = (
	item: ItemView | null | undefined,
	copy: ItemCopyView | null | undefined
): ItemView | null => {
	if (!item) {
		return null;
	}
	const shown = withCopy(item, copy);
	return hidesItem(copy?.wrap)
		? { ...shown, id: "", price: 0, shopValue: undefined }
		: shown;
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
			...SHOP_PRICE_FIELDS,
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

/** The one item search (@hype/contracts/item-search), "Unusual" included. */
export const matchesSearch = (item: ItemView, search?: string): boolean =>
	!search ||
	itemSearchMatcher(search)(itemSearchText({ name: itemLabel(item) }));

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
	item
		? shinyName(
				item.shiny,
				unusualName(item.unusual, `${item.quality} ${item.name}`)
			)
		: "item";

/**
 * The label with what this copy has, for a notification about it (#1621):
 * "Unusual Rare Title: Boss (Level 42 Title, Unusual Effect: Sunbeams)".
 */
export const copyLabel = (item: ItemView | null | undefined): string => {
	const detail = item ? copyDetail(item) : null;
	return detail ? `${itemLabel(item)} (${detail})` : itemLabel(item);
};
