// What the Wardrobe shows for one item, from the API's catalogue entry, the
// viewer's credits and what they own (pure, unit-tested in state.test.ts).
import type { WardrobeItemDto } from "@hype/contracts/wardrobe";

export type UnlockState =
	| { kind: "signed-out" }
	| { kind: "owned" }
	| { kind: "ready" }
	| { hoursLeft: number; kind: "short" };

/** How far the balance is toward an item, and the play left. */
export function progressOf(
	item: Pick<WardrobeItemDto, "priceCents">,
	balanceCents: number,
	centsPerHour: number
) {
	const left = Math.max(0, item.priceCents - balanceCents);
	return {
		hoursLeft: left / centsPerHour,
		percent:
			item.priceCents > 0
				? Math.min(100, (balanceCents / item.priceCents) * 100)
				: 100,
		ready: left === 0,
	};
}

/** The unlock button's state: sign in, owned, ready to hold, or play left. */
export function unlockState(
	item: Pick<WardrobeItemDto, "id" | "priceCents">,
	viewer: { balance: number; owned: readonly string[] } | null,
	centsPerHour: number
): UnlockState {
	if (!viewer) {
		return { kind: "signed-out" };
	}
	if (viewer.owned.includes(item.id)) {
		return { kind: "owned" };
	}
	const p = progressOf(item, viewer.balance, centsPerHour);
	return p.ready
		? { kind: "ready" }
		: { hoursLeft: p.hoursLeft, kind: "short" };
}
