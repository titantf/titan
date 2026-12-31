// Why a copy cannot go on the Market, as the windows that sell say it before
// the player picks it. The server refuses the same (services/market/listings.ts).
import type { MoveRefusals } from "@hype/contracts/market";

interface MarketCopy {
	favourite: boolean;
	/** `wrap`: a present, until it is unwrapped (#5321). */
	item: { wrap?: unknown };
	refusals?: MoveRefusals | undefined;
}

/** The reason in one sentence, or null when the copy can go. */
export function copyRefusal(
	{ favourite, item, refusals }: MarketCopy,
	action: "auctioned" | "listed"
): string | null {
	if (favourite) {
		return `Favourited items cannot be ${action}. Unfavourite it first.`;
	}
	return item.wrap
		? `A wrapped present cannot be ${action}. Unwrap it first.`
		: (refusals?.market ?? null);
}
