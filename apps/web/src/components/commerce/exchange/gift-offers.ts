import type { OfferSide, TradeOffer } from "@/components/market/types";

import type { CursorPage } from "./types";

const isEmpty = (side: OfferSide) =>
	side.items.length === 0 && side.credits <= 0 && side.gems <= 0;

/** A pending offer where the receiving side gives nothing: a gift. */
const isGift = (offer: TradeOffer) =>
	offer.status === "pending" && isEmpty(offer.partner);

/**
 * The gifts each way, and how many other pending offers there are. `more`:
 * the first page of a box was not all of it, so these are not all the gifts
 * and `others` is no total.
 */
export function splitOffers(boxes: {
	received: CursorPage<TradeOffer>;
	sent: CursorPage<TradeOffer>;
}) {
	const gifts = boxes.received.items.filter(isGift);
	const sends = boxes.sent.items.filter(isGift);
	const others =
		boxes.received.items.length +
		boxes.sent.items.length -
		gifts.length -
		sends.length;
	const more =
		boxes.received.nextCursor !== null || boxes.sent.nextCursor !== null;
	return { gifts, more, others, sends };
}
