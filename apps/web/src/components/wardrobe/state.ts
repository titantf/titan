// What the Wardrobe shows for one item, from the API's catalogue entry, the
// viewer's credits and what they own (pure, unit-tested in state.test.ts).
import type { WardrobeItemDto } from "@hype/contracts/wardrobe";

export type UnlockState =
	| { kind: "signed-out" }
	| { kind: "owned" }
	| { kind: "ready" }
	| { kind: "short"; missingCents: number };

/** How far the balance is toward an item, and what is missing. */
export function progressOf(
	item: Pick<WardrobeItemDto, "priceCents">,
	balanceCents: number
) {
	const missingCents = Math.max(0, item.priceCents - balanceCents);
	return {
		missingCents,
		ready: missingCents === 0,
	};
}

/** The unlock button's state: sign in, owned, ready to hold, or credits missing. */
export function unlockState(
	item: Pick<WardrobeItemDto, "id" | "priceCents">,
	viewer: { balance: number; owned: readonly string[] } | null
): UnlockState {
	if (!viewer) {
		return { kind: "signed-out" };
	}
	if (viewer.owned.includes(item.id)) {
		return { kind: "owned" };
	}
	const p = progressOf(item, viewer.balance);
	return p.ready
		? { kind: "ready" }
		: { kind: "short", missingCents: p.missingCents };
}
