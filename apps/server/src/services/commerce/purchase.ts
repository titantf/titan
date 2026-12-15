// Purchase machinery shared by buy-now, cart checkout and the gift shop.
//
// Every purchase runs in one transaction: balance debit ($gte-guarded wallet
// op, ledger ref = the purchase id) + inventory grants + purchase log. The
// purchase log is unique on (userId, requestId), where requestId is the
// request's Idempotency-Key, so a repeated submit never charges twice.
//
// Replays are detected *before* any validation: a retry after a committed
// purchase must return that purchase, not CART_EMPTY / INSUFFICIENT_FUNDS /
// NOT_PURCHASABLE from re-running the checks. Each purchase also stores a
// fingerprint of what was asked for, so a key reused for a different request
// is rejected instead of replaying someone else's result.
import { createHash } from "node:crypto";
import {
	mongoose,
	ProfileModel,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";
import { ambientSession, withTransaction } from "@hype/db/lib/tx";
import { type Currency, debit } from "@hype/db/lib/wallet";
import { logEvent } from "../../lib/request-log";
import { emailGift } from "../email/triggers";
import { grantItems, type ItemCause } from "../inventory";
import { type FoundNotice, recordFound } from "../inventory/found";
import { assertTransferAllowed } from "../market/transfer-guard";
import { CommerceError, isDuplicateKey } from "./errors";
import { cleanItemName, type StoreItemLean } from "./items";
import type { ClientSession, ObjectId } from "./types";
import type { CommerceProfile } from "./users";

export type Id = string | ObjectId;

export type PurchaseKind =
	| "item"
	| "cart"
	| "giftcard"
	| "plus"
	| "exppack"
	| "supply"
	| "cheatcode";

export interface PurchaseLine {
	item: StoreItemLean;
	price: number;
}

export interface PurchaseResult {
	currency: "credits" | "gems";
	items: { id: string; name: string; price: number; quality: string }[];
	purchaseId: string;
	recipient: { id: string; name: string } | null;
	/** True when this request was already processed (nothing charged again). */
	replayed: boolean;
	total: number;
}

export interface PurchaseSpec {
	/**
	 * Registers work to run once the caller's transaction (`session`)
	 * commits (game events: `ctx.afterCommit`). Without it a nested purchase
	 * bumps the sold counter inside the caller's transaction.
	 */
	afterCommit?: (fn: () => Promise<void>) => void;
	currency: "credits" | "gems";
	/**
	 * Charge and log now, grant nothing: the caller delivers the lines later
	 * (Supply Store orders, `services/commerce/supply`). `onDone` then gets no
	 * inventory rows.
	 */
	deferDelivery?: boolean;
	/**
	 * Gifts: the text of the recipient's one notification. The delivered rows
	 * go to the recipient's found-items inbox (method `gift`, from the buyer).
	 */
	giftNotice?: (total: number) => Omit<FoundNotice, "senderId">;
	kind: PurchaseKind;
	lines: PurchaseLine[];
	/**
	 * Called after debit + grants, inside the transaction, with the granted
	 * inventory rows (one per unit, in line order).
	 */
	onDone?: (
		session: ClientSession,
		total: number,
		inventoryIds: ObjectId[]
	) => Promise<void>;
	/** Extra writes before the debit (e.g. removing cart rows). */
	prepare?: (session: ClientSession) => Promise<void>;
	reason: string;
	recipient: CommerceProfile | null;
	/**
	 * Run inside this caller's transaction instead of a new one (game events:
	 * the GameEvent id is the idempotency key there, so call `executePurchase`
	 * directly, not through `purchaseOnce`).
	 */
	session?: ClientSession;
}

/** The request identity of one purchase attempt. */
export interface PurchaseRequest {
	fingerprint: string;
	requestId: string;
}

/** Stable hash of what a purchase request asked for. */
export function purchaseFingerprint(input: {
	items?: string[];
	kind: PurchaseKind;
	recipientId?: string | null;
}): string {
	return createHash("sha256")
		.update(
			JSON.stringify([
				input.kind,
				[...(input.items ?? [])].sort(),
				input.recipientId ?? null,
			])
		)
		.digest("hex")
		.slice(0, 32);
}

interface PurchaseDoc {
	_id: ObjectId;
	currency: string;
	fingerprint?: string | null;
	items: {
		itemId?: ObjectId | null;
		name?: string | null;
		price?: number | null;
		quality?: string | null;
	}[];
	recipientId?: ObjectId | null;
	total: number;
}

function toResult(
	doc: PurchaseDoc,
	recipient: { id: string; name: string } | null,
	replayed: boolean
): PurchaseResult {
	return {
		currency: doc.currency as "credits" | "gems",
		items: doc.items.map((i) => ({
			id: String(i.itemId),
			name: i.name ?? "",
			price: i.price ?? 0,
			quality: i.quality ?? "",
		})),
		purchaseId: String(doc._id),
		recipient,
		replayed,
		total: doc.total,
	};
}

/** Replay result built only from the stored purchase (incl. its recipient). */
async function replayOf(doc: PurchaseDoc): Promise<PurchaseResult> {
	let recipient: { id: string; name: string } | null = null;
	if (doc.recipientId) {
		const p = await ProfileModel.findOne(
			{ userId: doc.recipientId },
			"name"
		).lean<{ name?: string | null }>();
		recipient = { id: String(doc.recipientId), name: p?.name ?? "" };
	}
	return toResult(doc, recipient, true);
}

/** Stored result of an earlier request with this key, or null. */
async function findReplay(
	userId: Id,
	req: PurchaseRequest
): Promise<PurchaseResult | null> {
	const existing = await ShopPurchaseModel.findOne({
		requestId: req.requestId,
		userId,
	}).lean<PurchaseDoc>();
	if (!existing) {
		return null;
	}
	if (existing.fingerprint && existing.fingerprint !== req.fingerprint) {
		throw new CommerceError(
			422,
			"IDEMPOTENCY_KEY_REUSED",
			"This request id was already used for a different purchase"
		);
	}
	return replayOf(existing);
}

/**
 * Run `attempt` exactly once per (user, requestId): a stored purchase is
 * returned before any validation runs, and a concurrent duplicate that loses
 * the unique-index race gets the winner's result.
 */
export async function purchaseOnce(
	userId: Id,
	req: PurchaseRequest,
	attempt: () => Promise<PurchaseResult>
): Promise<PurchaseResult> {
	const replay = await findReplay(userId, req);
	if (replay) {
		return replay;
	}
	try {
		return await attempt();
	} catch (error) {
		if (isDuplicateKey(error)) {
			const raced = await findReplay(userId, req);
			if (raced) {
				return raced;
			}
		}
		throw error;
	}
}

/**
 * Deliver one inventory row per unit via the inventory service. Credit
 * purchases record the unit price paid, which caps the 60% buy-back.
 */
async function deliverItems(
	owner: { steamId: string; userId: Id },
	lines: PurchaseLine[],
	currency: PurchaseSpec["currency"],
	session: ClientSession,
	cause: ItemCause
): Promise<Delivered[]> {
	const counts = new Map<string, { id: ObjectId; n: number; price: number }>();
	for (const { item, price } of lines) {
		const key = `${String(item._id)}:${price}`;
		const entry = counts.get(key) ?? { id: item._id, n: 0, price };
		entry.n += 1;
		counts.set(key, entry);
	}
	const granted: Delivered[] = [];
	for (const { id, n, price } of counts.values()) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		const ids = await grantItems(owner, id, n, session, {
			cause,
			paidPrice: currency === "credits" ? price : undefined,
		});
		granted.push(...ids.map((inventoryId) => ({ inventoryId, itemId: id })));
	}
	return granted;
}

/** One delivered inventory row and its item definition. */
interface Delivered {
	inventoryId: ObjectId;
	itemId: ObjectId;
}

/** Gifts: the delivered rows go to the recipient's found-items inbox. */
async function recordGift(
	buyer: CommerceProfile,
	owner: { steamId: string; userId: Id },
	delivered: Delivered[],
	notice: Omit<FoundNotice, "senderId">,
	session: ClientSession
): Promise<void> {
	await recordFound(
		{
			from: { name: buyer.name ?? "Someone", userId: buyer.userId },
			method: "gift",
			notice: () => ({ ...notice, senderId: buyer.userId }),
			recipients: [
				{
					refs: delivered.map((d) => ({
						id: String(d.inventoryId),
						itemId: d.itemId,
						kind: "item" as const,
					})),
					steamId: owner.steamId,
					userId: owner.userId,
				},
			],
		},
		session
	);
}

function soldCounts(lines: PurchaseLine[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const l of lines) {
		const key = String(l.item._id);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return counts;
}

function bumpSold(lines: PurchaseLine[], session?: ClientSession) {
	const counts = soldCounts(lines);
	if (!counts.size) {
		return Promise.resolve();
	}
	return StoreItemModel.bulkWrite(
		[...counts].map(([id, n]) => ({
			updateOne: { filter: { _id: id }, update: { $inc: { sold: n } } },
		})),
		{ ordered: false, ...(session ? { session } : {}) }
	).then(() => undefined);
}

/**
 * The popularity counter (`StoreItem.sold`) is bumped after the money
 * transaction commits, outside it: every buyer of one item would otherwise
 * write the same StoreItem document inside a snapshot transaction, and
 * concurrent purchases of a popular item failed with WriteConflict. The
 * counter is best-effort (a crash between commit and bump loses one bump).
 */
async function bumpSoldAfterCommit(lines: PurchaseLine[]): Promise<void> {
	try {
		await bumpSold(lines);
	} catch (error) {
		// The purchase itself succeeded: a warning on its wide event.
		logEvent("warn", { action: "shop.sold_counter_failed" }, error);
	}
}

/**
 * Charge `buyer`, grant every line to the recipient (or the buyer), log the
 * purchase. Call through `purchaseOnce` so replays are handled.
 */
/**
 * The items of a purchase into the owner's inventory (none while delivery
 * waits), and the gift notice when the buyer paid for somebody else.
 */
async function deliverPurchase(
	buyer: CommerceProfile,
	spec: PurchaseSpec,
	purchaseId: ObjectId,
	total: number,
	session: ClientSession
) {
	const owner = spec.recipient ?? buyer;
	// Item history: a purchase for somebody else is a gift from the buyer.
	const gift =
		spec.recipient && String(spec.recipient.userId) !== String(buyer.userId);
	if (spec.recipient && gift) {
		// Paying for somebody else is a gift between two accounts.
		await assertTransferAllowed({
			actor: buyer,
			kind: "gift",
			receivers: [spec.recipient],
			session,
		});
	}
	const delivered = spec.deferDelivery
		? []
		: await deliverItems(owner, spec.lines, spec.currency, session, {
				...(gift ? { actorId: buyer.userId } : {}),
				origin: gift ? "gift" : "shop",
				ref: { id: purchaseId, type: "ShopPurchase" },
			});
	if (spec.recipient && spec.giftNotice) {
		await recordGift(buyer, owner, delivered, spec.giftNotice(total), session);
	}
	return delivered;
}

export async function executePurchase(
	buyer: CommerceProfile,
	req: PurchaseRequest,
	spec: PurchaseSpec
): Promise<PurchaseResult> {
	const nested = spec.session
		? spec.session.inTransaction()
		: ambientSession() !== null;
	const result = await withTransaction(
		async (session) => {
			await spec.prepare?.(session);
			const purchaseId = new mongoose.Types.ObjectId();
			const total = spec.lines.reduce((sum, l) => sum + l.price, 0);
			if (total > 0) {
				await debit(buyer.userId, spec.currency as Currency, total, {
					meta: { kind: spec.kind, requestId: req.requestId },
					reason: spec.reason,
					ref: { id: purchaseId, type: "ShopPurchase" },
					session,
				});
			}
			const delivered = await deliverPurchase(
				buyer,
				spec,
				purchaseId,
				total,
				session
			);
			const inventoryIds = delivered.map((d) => d.inventoryId);
			if (nested && !spec.afterCommit) {
				await bumpSold(spec.lines, session);
			}
			const [doc] = await ShopPurchaseModel.create(
				[
					{
						_id: purchaseId,
						currency: spec.currency,
						fingerprint: req.fingerprint,
						items: spec.lines.map((l) => ({
							itemId: l.item._id,
							name: cleanItemName(l.item.name),
							price: l.price,
							quality: l.item.quality ?? "",
						})),
						kind: spec.kind,
						recipientId: spec.recipient?.userId,
						requestId: req.requestId,
						total,
						userId: buyer.userId,
					},
				],
				{ session }
			);
			if (!doc) {
				throw new Error("purchase log insert failed");
			}
			await spec.onDone?.(session, total, inventoryIds);
			const recipient = spec.recipient
				? { id: String(spec.recipient.userId), name: spec.recipient.name ?? "" }
				: null;
			return toResult(doc.toObject() as PurchaseDoc, recipient, false);
		},
		{ session: spec.session }
	);
	if (!nested) {
		await bumpSoldAfterCommit(spec.lines);
		emailGift(buyer.userId, result);
	} else if (spec.afterCommit) {
		spec.afterCommit(() => bumpSoldAfterCommit(spec.lines));
	}
	return result;
}
