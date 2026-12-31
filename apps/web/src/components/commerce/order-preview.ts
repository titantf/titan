/**
 * Whether staff can confirm an order action: they have seen which orders it
 * changes, the list is not being loaded again, and there is one at all (#4258).
 */
export const previewReady = ({
	data,
	failed,
	loading,
}: {
	data: { orderIds: readonly string[] } | undefined;
	failed: boolean;
	loading: boolean;
}): boolean =>
	data !== undefined && !failed && !loading && data.orderIds.length > 0;

/** Orders a player pays by card; all others are paid or returned in gems. */
const CARD_PAID: readonly string[] = ["Buy Keys", "Buy Refined"];

/**
 * What staff have to know before they mark card-paid orders as refunded: the
 * site does not return the money, a refund in Polar does and closes the order.
 */
export const cardRefundNote = (types: readonly string[]): string | null =>
	types.some((type) => CARD_PAID.includes(type))
		? "Keys and metal were paid by card, and this does not pay the card back. To return the money, cancel here and refund the payment in Polar: the order then closes by itself."
		: null;
