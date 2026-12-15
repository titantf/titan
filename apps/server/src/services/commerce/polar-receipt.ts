// Receipt mail for a Polar order (./polar handleOrderPaid), kept out of that
// file so the fulfilment code stays one call long.
import type { PolarOrder } from "@hype/auth/lib/polar-hooks";
import { emailReceipt } from "../email/triggers";

/**
 * Queue the receipt once the fulfilment transaction committed. `userId` is
 * null when nothing was fulfilled (replay, failed order): no mail then.
 */
export function emailOrderReceipt(
	order: PolarOrder,
	userId: string | null
): void {
	if (!userId) {
		return;
	}
	emailReceipt({
		amountCents: order.totalAmount,
		currency: order.currency,
		paidAt: new Date(),
		polarOrderId: order.id,
		productName: order.product?.name ?? order.description,
		userId,
	});
}
