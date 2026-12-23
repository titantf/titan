// Trade URLs and partner resolution (legacy trade.php?partner=&secret=,
// regenerate_key.php, load_inventory_items_for_sender/recipient.php).
import { timingSafeEqual } from "node:crypto";

import type {
	InventoryEntry,
	PartnerInventory,
	PartnerStatus,
} from "@hype/contracts/market";
import { InventoryItemModel, ProfileModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { getBalances } from "@hype/db/lib/wallet";
import { Effect } from "effect";

import { fromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { staysWithOwner } from "../medals/locked";

import {
	asCopy,
	type Id,
	isObjectIdString,
	loadItemViewsEffect,
	type MarketError,
	marketFail,
	matchesSearch,
	type ObjectId,
	toObjectId,
	toUserSummary,
	type UserSummary,
} from "./common";
import { shareByKind } from "./kind-share";
import { hidesFrom, PRESENT_ITEM } from "./present-items";

export type TradeInventoryItem = InventoryEntry;

const SECRET_ALPHABET =
	"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const SECRET_LENGTH = 8;
const LEGACY_ID_RE = /^\d{1,12}$/;

/* ------------------------------- secret key ------------------------------- */

/** 8 alphanumeric chars (legacy GenerateKey(8)), now from a CSPRNG. */
export function generateSecretKey(): string {
	return Array.from(
		{ length: SECRET_LENGTH },
		() => SECRET_ALPHABET[randomInt(0, SECRET_ALPHABET.length)]
	).join("");
}

/** trade.php — returns the caller's trade secret, generating one when empty. */
export const getOrCreateSecretEffect = (
	userId: Id
): Effect.Effect<string, MarketError> =>
	Effect.gen(function* () {
		const profile = yield* fromPromise(() =>
			ProfileModel.findOne({ userId })
				.select("+secretKey")
				.lean<{ secretKey?: string }>()
		);
		if (!profile) {
			return yield* marketFail(404, "PROFILE_NOT_FOUND", "Profile not found.");
		}
		if (profile.secretKey) {
			return profile.secretKey;
		}
		const key = generateSecretKey();
		const updated = yield* fromPromise(() =>
			ProfileModel.findOneAndUpdate(
				{ $or: [{ secretKey: { $exists: false } }, { secretKey: "" }], userId },
				{ $set: { secretKey: key } },
				{ projection: { secretKey: 1 }, returnDocument: "after" }
			).lean<{ secretKey?: string }>()
		);
		if (updated?.secretKey) {
			return updated.secretKey;
		}
		// Lost a race with a concurrent request: read the winner's key.
		return yield* getOrCreateSecretEffect(userId);
	}).pipe(Effect.withSpan("market.getOrCreateSecret"));

export const getOrCreateSecret = (userId: Id): Promise<string> =>
	runPromise(getOrCreateSecretEffect(userId));

/** regenerate_key.php — new secret; old trade URLs stop working. */
export const regenerateSecretEffect = Effect.fn("market.regenerateSecret")(
	function* (userId: Id) {
		const key = generateSecretKey();
		const res = yield* fromPromise(() =>
			ProfileModel.updateOne({ userId }, { $set: { secretKey: key } })
		);
		if (res.matchedCount === 0) {
			return yield* marketFail(404, "PROFILE_NOT_FOUND", "Profile not found.");
		}
		return key;
	}
);

export const regenerateSecret = (userId: Id): Promise<string> =>
	runPromise(regenerateSecretEffect(userId));

/* --------------------------------- partner -------------------------------- */

export interface PartnerCheck {
	partner: UserSummary;
	status: PartnerStatus;
}

interface PartnerProfile {
	avatar?: string;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	secretKey?: string;
	settings?: { openGifts?: boolean; privateInventory?: boolean };
	steamId: string;
	userId: ObjectId;
}

/** Constant-time comparison of trade URL secrets. */
function secretsMatch(a: string, b: string): boolean {
	const ab = Buffer.from(a);
	const bb = Buffer.from(b);
	return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * trade.php?partner=&secret= — resolve the trade partner (user id, or the
 * legacy numeric user.id) and check the trade URL secret, privacy and self.
 * Returns null when the user does not exist.
 */
export const checkPartnerEffect = Effect.fn("market.checkPartner")(function* (
	partnerRef: string,
	secret: string,
	viewerId: Id
) {
	let filter: Record<string, unknown> | null = null;
	if (isObjectIdString(partnerRef)) {
		filter = { userId: toObjectId(partnerRef) };
	} else if (LEGACY_ID_RE.test(partnerRef)) {
		filter = { legacyId: Number(partnerRef) };
	}
	if (!filter) {
		return null;
	}
	const query = filter;
	const profile = yield* fromPromise(() =>
		ProfileModel.findOne(query).select("+secretKey").lean<PartnerProfile>()
	);
	if (!profile) {
		return null;
	}
	const partner = toUserSummary(profile);
	let status: PartnerStatus = "ok";
	if (String(profile.userId) === String(viewerId)) {
		status = "self";
	} else if (!(profile.secretKey && secretsMatch(profile.secretKey, secret))) {
		status = "mismatch";
	} else if (profile.settings?.privateInventory) {
		status = "private";
	}
	const check: PartnerCheck & { profile: PartnerProfile } = {
		partner,
		profile,
		status,
	};
	return check;
});

export const checkPartner = (
	partnerRef: string,
	secret: string,
	viewerId: Id
): Promise<(PartnerCheck & { profile: PartnerProfile }) | null> =>
	runPromise(checkPartnerEffect(partnerRef, secret, viewerId));

/** `checkPartner`, failing with the matching domain error unless the status is "ok". */
export const requireTradablePartnerEffect = Effect.fn(
	"market.requireTradablePartner"
)(function* (partnerRef: string, secret: string, viewerId: Id) {
	const check = yield* checkPartnerEffect(partnerRef, secret, viewerId);
	if (!check) {
		// Was `PARTNER` (renamed; `details.legacyCode` until 2027-01-31).
		return yield* marketFail(
			404,
			"PARTNER_NOT_FOUND",
			"This partner does not exist.",
			{ legacyCode: "PARTNER" }
		);
	}
	if (check.status === "self") {
		return yield* marketFail(400, "SELF", "You cannot trade with yourself.");
	}
	if (check.status === "mismatch") {
		return yield* marketFail(
			403,
			"SECRET_MISMATCH",
			"The secret key provided does not match."
		);
	}
	if (check.status === "private") {
		return yield* marketFail(
			403,
			"PRIVATE_INVENTORY",
			`${check.partner.name}'s inventory is set to private.`
		);
	}
	return check;
});

export const requireTradablePartner = (
	partnerRef: string,
	secret: string,
	viewerId: Id
) => runPromise(requireTradablePartnerEffect(partnerRef, secret, viewerId));

/* -------------------------------- inventory ------------------------------- */

/** The most items one list sends: a player can own many more. */
const LIST_LIMIT = 5000;

/**
 * load_inventory_items_for_sender/recipient.php — item grid sorted by name.
 * The search runs over everything the player owns, and a list that is too
 * long still holds every kind of item (#937): copies that can be traded come
 * first, then the newest.
 */
export const tradeInventoryEffect = Effect.fn("market.tradeInventory")(
	function* (userId: Id, search?: string, viewerId: Id = userId) {
		const rows = yield* fromPromise(() =>
			InventoryItemModel.find(
				{ userId: toObjectId(userId) },
				{ favourite: 1, itemId: 1, unusual: 1, wrap: 1 }
			)
				.sort({ _id: -1 })
				.lean()
		);
		const items = yield* loadItemViewsEffect(rows.map((r) => r.itemId));
		const found = rows
			.flatMap((r): TradeInventoryItem[] => {
				const view = items.get(String(r.itemId));
				// Medals and earned looks can never be traded, listed or sent.
				if (view && staysWithOwner(view)) {
					return [];
				}
				// Gift Wrap (#1351): a present unless the viewer wrapped it.
				const item =
					view && hidesFrom(r.wrap, viewerId)
						? PRESENT_ITEM
						: asCopy(view, r.unusual);
				return item
					? [
							{
								favourite: Boolean(r.favourite),
								inventoryItemId: String(r._id),
								item,
							},
						]
					: [];
			})
			.filter((r) => matchesSearch(r.item, search))
			.sort((a, b) => Number(a.favourite) - Number(b.favourite));
		// A present's id is empty, so presents share one place in the list and
		// do not tell which items are inside.
		return shareByKind(found, LIST_LIMIT, (r) => r.item.id).sort((a, b) =>
			a.item.name.localeCompare(b.item.name)
		);
	}
);

export const tradeInventory = (
	userId: Id,
	search?: string
): Promise<TradeInventoryItem[]> =>
	runPromise(tradeInventoryEffect(userId, search));

/** Partner inventory for the offer builder (requires a valid trade URL). */
export const partnerInventoryEffect = Effect.fn("market.partnerInventory")(
	function* (
		viewerId: Id,
		partnerRef: string,
		secret: string,
		search?: string
	) {
		const check = yield* requireTradablePartnerEffect(
			partnerRef,
			secret,
			viewerId
		);
		const balances = yield* fromPromise(() =>
			getBalances(check.profile.userId)
		);
		const inventory: PartnerInventory = {
			// Legacy showed the partner's exact balances; only say whether they have any.
			canRequestCredits: (balances?.credits ?? 0) > 0,
			canRequestGems: (balances?.gems ?? 0) > 0,
			items: yield* tradeInventoryEffect(
				check.profile.userId,
				search,
				viewerId
			),
			partner: check.partner,
		};
		return inventory;
	}
);

export const partnerInventory = (
	viewerId: Id,
	partnerRef: string,
	secret: string,
	search?: string
): Promise<PartnerInventory> =>
	runPromise(partnerInventoryEffect(viewerId, partnerRef, secret, search));
