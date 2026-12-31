// What the Wardrobe shows for one item, from the API's catalogue entry, the
// viewer's credits and what they own (pure, unit-tested in state.test.ts).
import type { WardrobeEquip, WardrobeItemDto } from "@hype/contracts/wardrobe";
import {
	type WardrobeLoadout,
	wardrobeKindsOff,
} from "@hype/contracts/wardrobe-catalog";

export type UnlockState =
	| { kind: "signed-out" }
	| { kind: "owned" }
	| { kind: "ready" }
	| { kind: "short"; missingCents: number };

/**
 * What is worn after a change, before the server has answered: a pose takes
 * the pose of another kind off, as the server does (services/wardrobe/
 * equip.ts).
 */
export function nowWorn(
	equipped: WardrobeLoadout,
	{ itemId, kind }: WardrobeEquip
): WardrobeLoadout {
	const next: WardrobeLoadout = { ...equipped, [kind]: itemId ?? undefined };
	for (const off of itemId ? wardrobeKindsOff(kind) : []) {
		next[off] = undefined;
	}
	return next;
}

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
