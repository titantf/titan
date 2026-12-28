// Staff change what the exchange has in stock (TF2 keys, refined) and its price.
import { StockModel, type StockType } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { CommerceError } from "./errors";
import { getStock } from "./exchange";

interface StockRow {
	priceCents?: number;
	quantity?: number;
}

/**
 * Set the price, the quantity or both. Orders change the quantity all the time,
 * so staff send the one they saw with a new one: when it is not that any more,
 * nothing is saved (#4259).
 */
export async function setStock(
	type: StockType,
	patch: { priceCents?: number; quantity?: number },
	actor?: StaffActor,
	seenQuantity?: number
) {
	await withTransaction(async (session) => {
		// A type that was never set is shown as 0, so it starts as that.
		await StockModel.updateOne(
			{ type },
			{ $setOnInsert: { type } },
			{ session, upsert: true }
		);
		const checked = patch.quantity !== undefined && seenQuantity !== undefined;
		const filter: Record<string, unknown> = { type };
		if (checked) {
			filter.quantity = seenQuantity === 0 ? { $in: [0, null] } : seenQuantity;
		}
		const before = await StockModel.findOneAndUpdate(
			filter,
			{ $set: patch },
			{ session }
		).lean<StockRow | null>();
		if (!before) {
			const now = await StockModel.findOne({ type }, "quantity", {
				session,
			}).lean<StockRow | null>();
			throw new CommerceError(
				409,
				"STOCK_CHANGED",
				`There are ${now?.quantity ?? 0} in stock now, not ${seenQuantity}. Nothing was saved. Check the number and save again.`
			);
		}
		if (actor) {
			const changes = (["priceCents", "quantity"] as const)
				.filter((k) => patch[k] !== undefined)
				.map((k) => `${k} ${before[k] ?? "unset"} → ${patch[k]}`);
			await logStaffAction(
				actor,
				`set ${type} stock: ${changes.join(", ") || "no change"}`,
				{ session }
			);
		}
	});
	return getStock();
}
