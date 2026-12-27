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
import { BLOCKED_TEXT } from "@hype/contracts/blocks";
import type { OtherTotal, ShopCurrency } from "@hype/contracts/shop-currency";
import { mongoose, ProfileModel, ShopPurchaseModel } from "@hype/db";
import { ambientSession, withTransaction } from "@hype/db/lib/tx";
import { emailGift } from "../email/triggers";
import { copyLevelsOf, grantItems, type ItemCause } from "../inventory";
import { type FoundNotice, recordFound } from "../inventory/found";
import { gemHoldUntil } from "../market/item-hold";
import { assertTransferAllowed } from "../market/transfer-guard";
import { eitherBlocked } from "../social/block-checks";
import { recordCreatorSale } from "./creator-sales";
import { CommerceError, isDuplicateKey } from "./errors";
import { cleanItemName, type StoreItemLean } from "./items";
import {
	chargeAmounts,
	creatorCents,
	creditGivers,
	type PaidAmount,
	paidAmounts,
	paidCents,
} from "./purchase-amounts";
import { takeSaleRules } from "./sale-rules";
import { bumpSold, bumpSoldAfterCommit } from "./sold-counter";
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
	| "cheatcode"
	| "bundle";

export interface PurchaseLine {
	/** What `price` is in; the purchase's own currency when unset (#233). */
	currency?: ShopCurrency;
	item: StoreItemLean;
	price: number;
}

export interface PurchaseResult {
	currency: ShopCurrency;
	items: {
		currency?: ShopCurrency;
		id: string;
		/** The level the delivered copy rolled (null: none; absent on replays, #852). */
		level?: number | null;
		name: string;
		price: number;
		quality: string;
	}[];
	/** What a mixed cart cost besides `total` (#233). */
	otherTotals?: OtherTotal[];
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
	currency: ShopCurrency;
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
	giftNotice?: (
		total: number,
		paid: readonly PaidAmount[]
	) => Omit<FoundNotice, "senderId">;
	kind: PurchaseKind;
	lines: PurchaseLine[];
	/** A gift kept off the drops feed by the buyer (#1061). */
	offFeed?: boolean;
	/**
	 * Called after debit + grants, inside the transaction, with the granted
	 * inventory rows (one per unit, in line order) and the purchase's id.
	 */
	onDone?: (
		session: ClientSession,
		total: number,
		inventoryIds: ObjectId[],
		purchaseId: ObjectId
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
		currency?: string | null;
		itemId?: ObjectId | null;
		name?: string | null;
		price?: number | null;
		quality?: string | null;
	}[];
	otherTotals?: { amount?: number | null; currency?: string | null }[] | null;
	recipientId?: ObjectId | null;
	total: number;
}

function toResult(
	doc: PurchaseDoc,
	recipient: { id: string; name: string } | null,
	replayed: boolean,
	/** Levels of the delivered copies by item id, in delivery order. */
	levels?: Map<string, (number | null)[]>
): PurchaseResult {
	return {
		currency: doc.currency as ShopCurrency,
		items: doc.items.map((i) => ({
			...(i.currency ? { currency: i.currency as ShopCurrency } : {}),
			id: String(i.itemId),
			...(levels
				? { level: levels.get(String(i.itemId))?.shift() ?? null }
				: {}),
			name: i.name ?? "",
			price: i.price ?? 0,
			quality: i.quality ?? "",
		})),
		...(doc.otherTotals?.length
			? { otherTotals: doc.otherTotals as OtherTotal[] }
			: {}),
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
 * returned before any validation runs, and a concurrent duplicate that fails,
 * on the unique index or on what the winner changed, gets the winner's result.
 * A caller's transaction may be gone after any failure but the index race.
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
		if (isDuplicateKey(error) || ambientSession() === null) {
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
 * purchases record the unit price paid, which caps the 60% buy-back; a shop
 * item paid in another currency (#233) records 0, as no credits came in.
 */
async function deliverItems(
	owner: { steamId: string; userId: Id },
	lines: PurchaseLine[],
	currency: PurchaseSpec["currency"],
	session: ClientSession,
	{ cause, heldUntil }: { cause: ItemCause; heldUntil?: Date }
): Promise<Delivered[]> {
	const counts = new Map<string, PurchaseLine & { id: ObjectId; n: number }>();
	for (const line of lines) {
		const { item, price } = line;
		const key = `${String(item._id)}:${line.currency ?? ""}:${price}`;
		const entry = counts.get(key) ?? { ...line, id: item._id, n: 0 };
		entry.n += 1;
		counts.set(key, entry);
	}
	const granted: Delivered[] = [];
	for (const { currency: own, id, n, price } of counts.values()) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		const ids = await grantItems(owner, id, n, session, {
			cause,
			heldUntil: (own ?? currency) === "gems" ? heldUntil : undefined,
			paidPrice: paidCents({ currency: own, price }, currency),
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

/** The level each delivered copy rolled, per item id in delivery order (#852). */
async function deliveredLevels(
	delivered: Delivered[],
	session: ClientSession
): Promise<Map<string, (number | null)[]>> {
	const levels = await copyLevelsOf(
		delivered.map((d) => d.inventoryId),
		session
	);
	const byItem = new Map<string, (number | null)[]>();
	for (const d of delivered) {
		const key = String(d.itemId);
		const list = byItem.get(key) ?? [];
		list.push(levels.get(String(d.inventoryId)) ?? null);
		byItem.set(key, list);
	}
	return byItem;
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

/**
 * The items of a purchase into the owner's inventory (none while delivery
 * waits), and the gift notice when the buyer paid for somebody else.
 */
async function deliverPurchase(
	buyer: CommerceProfile,
	spec: PurchaseSpec,
	purchaseId: ObjectId,
	paid: readonly [PaidAmount, ...PaidAmount[]],
	session: ClientSession
) {
	const owner = spec.recipient ?? buyer;
	// Item history: a purchase for somebody else is a gift from the buyer.
	const gift =
		spec.recipient && String(spec.recipient.userId) !== String(buyer.userId);
	if (spec.recipient && gift) {
		// No gifts across a block, either way (#216).
		if (await eitherBlocked(buyer.userId, spec.recipient.userId)) {
			throw new CommerceError(403, "BLOCKED", BLOCKED_TEXT);
		}
		// Paying for somebody else is a gift between two accounts.
		await assertTransferAllowed({
			actor: buyer,
			creditsFrom: creditGivers(buyer, paid),
			kind: "gift",
			receivers: [spec.recipient],
			session,
		});
	}
	const heldUntil =
		!spec.deferDelivery &&
		(spec.currency === "gems" || paid.some((p) => p.currency === "gems"))
			? await gemHoldUntil(buyer.userId, new Date(), session)
			: undefined;
	const delivered = spec.deferDelivery
		? []
		: await deliverItems(owner, spec.lines, spec.currency, session, {
				cause: {
					...(gift ? { actorId: buyer.userId } : {}),
					...(gift && spec.offFeed ? { feed: false } : {}),
					origin: gift ? "gift" : "shop",
					ref: { id: purchaseId, type: "ShopPurchase" },
				},
				heldUntil,
			});
	if (spec.recipient && spec.giftNotice) {
		const notice = spec.giftNotice(paid[0].amount, paid);
		await recordGift(buyer, owner, delivered, notice, session);
	}
	return delivered;
}

/**
 * Charge `buyer`, grant every line to the recipient (or the buyer), log the
 * purchase. Call through `purchaseOnce` so replays are handled.
 */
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
			await takeSaleRules(buyer, spec.lines, session);
			const purchaseId = new mongoose.Types.ObjectId();
			const paid = paidAmounts(spec.lines, spec.currency);
			const [{ amount: total, currency }, ...others] = paid;
			await chargeAmounts(buyer.userId, paid, {
				meta: { kind: spec.kind, requestId: req.requestId },
				reason: spec.reason,
				ref: { id: purchaseId, type: "ShopPurchase" },
				session,
			});
			const delivered = await deliverPurchase(
				buyer,
				spec,
				purchaseId,
				paid,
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
						currency,
						fingerprint: req.fingerprint,
						items: spec.lines.map((l) => ({
							...(l.currency && l.currency !== currency
								? { currency: l.currency }
								: {}),
							itemId: l.item._id,
							name: cleanItemName(l.item.name),
							price: l.price,
							quality: l.item.quality ?? "",
						})),
						kind: spec.kind,
						...(others.length > 0 ? { otherTotals: others } : {}),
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
			await spec.onDone?.(session, total, inventoryIds, purchaseId);
			await recordCreatorSale(
				{
					buyerId: buyer.userId,
					currency: "credits",
					kind: spec.kind,
					purchaseId,
					total: creatorCents(paid),
				},
				session
			);
			const recipient = spec.recipient
				? { id: String(spec.recipient.userId), name: spec.recipient.name ?? "" }
				: null;
			return toResult(
				doc.toObject() as PurchaseDoc,
				recipient,
				false,
				await deliveredLevels(delivered, session)
			);
		},
		// Buyers of a limited item write one document: they take turns (#1811).
		{ maxRetries: 20, session: spec.session }
	);
	if (!nested) {
		await bumpSoldAfterCommit(spec.lines);
		emailGift(buyer.userId, result);
	} else if (spec.afterCommit) {
		spec.afterCommit(() => bumpSoldAfterCommit(spec.lines));
	}
	return result;
}
