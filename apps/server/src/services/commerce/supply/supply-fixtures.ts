// Fixtures of the Supply Store test files.
import { LedgerEntryModel, SupplyOfferModel, SupplyOrderModel } from "@hype/db";
import type { Oid } from "../test-helpers";
import { makeItem } from "../test-helpers";

export const HOUR = 3_600_000;
export const key = () => crypto.randomUUID();

export interface OfferFields {
	currency?: "credits" | "gems";
	deliveryHours?: number;
	endsAt?: Date | null;
	exclusive?: boolean;
	items?: { itemId: string; quantity: number }[];
	perPlayerLimit?: number | null;
	price?: number;
	startsAt?: Date;
	/** Counted stock; omit for unlimited. */
	stock?: number;
	title?: string;
	valueItems?: boolean;
}

/** An offer on sale since an hour ago: 500 credits, 2 h delivery, unlimited. */
export async function makeOffer(fields: OfferFields = {}): Promise<string> {
	const { stock, ...rest } = fields;
	const items = fields.items ?? [
		{ itemId: await makeItem({ price: 2000 }), quantity: 1 },
	];
	const offer = await SupplyOfferModel.create({
		currency: "credits",
		deliveryHours: 2,
		price: 500,
		startsAt: new Date(Date.now() - HOUR),
		title: "Test crate",
		...rest,
		items,
		stockRemaining: stock ?? 0,
		stockTotal: stock ?? null,
	});
	return String(offer._id);
}

export const offerOf = (offerId: string) =>
	SupplyOfferModel.findById(offerId).lean();

export const ordersOf = (buyerId: Oid) =>
	SupplyOrderModel.find({ buyerId }).sort({ _id: 1 }).lean();

/**
 * Sum of every ledger delta that refers to one order: the debit of its
 * purchase and the refund of the order itself.
 */
export async function ledgerSumOf(order: {
	_id: unknown;
	purchaseId: unknown;
}): Promise<number> {
	const rows = await LedgerEntryModel.find({
		$or: [
			{ refId: String(order.purchaseId), refType: "ShopPurchase" },
			{ refId: String(order._id), refType: "SupplyOrder" },
		],
	}).lean();
	return rows.reduce((sum, r) => sum + (r.delta ?? 0), 0);
}

/** A thrown value as an object to read fields from (an empty one when it is not). */
const fieldsOf = (error: unknown): object =>
	typeof error === "object" && error !== null ? error : {};

/** True for the error a transaction gives up with after its retries. */
export const isConflict = (error: unknown): boolean =>
	Boolean(
		(
			fieldsOf(error) as { hasErrorLabel?: (label: string) => boolean }
		).hasErrorLabel?.("TransientTransactionError")
	);

export const codeOf = (error: unknown): string =>
	String((fieldsOf(error) as { code?: unknown }).code ?? "");
