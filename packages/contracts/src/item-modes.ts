// Items that work in one game mode only. The API refuses them elsewhere
// (`store.consume` NOT_MVM) and the shop and inventory show an "MvM only" note.

/** MvM Cash Packs (#1074, #1437) and MvM Tour Ticket (#295): MvM servers only. */
export const MVM_ONLY_ITEMS = [
	{ function: "Item_MvMCashPack", legacyId: 4004 },
	{ function: "Item_MvMTourTicket", legacyId: 4005 },
	{ function: "Item_MvMCashPackLarge", legacyId: 4021 },
	{ function: "Item_MvMCashPackHuge", legacyId: 4022 },
	{ function: "Item_MvMCashPackJackpot", legacyId: 4023 },
] as const;

const FUNCTIONS = new Set<string>(MVM_ONLY_ITEMS.map((i) => i.function));
const LEGACY_IDS = new Set<number>(MVM_ONLY_ITEMS.map((i) => i.legacyId));

/** Whether an item works on MvM servers only (by function or legacy id). */
export function isMvmOnlyItem(item: {
	function?: string | null;
	legacyId?: number | string | null;
}): boolean {
	return (
		(typeof item.function === "string" && FUNCTIONS.has(item.function)) ||
		(typeof item.legacyId === "number" && LEGACY_IDS.has(item.legacyId))
	);
}
