// Public surface of the inventory services (also for other packages:
// grantItems for rewards/purchases, the holds games use, pruneLoadout
// for any path that removes inventory rows, consumeAndRelease = remove one
// owned row + pruneLoadout).
export { listCardSeries } from "./card-list";
export * from "./catalog";
export { STARTER_BUBBLES, starterItemFields } from "./chat-bubbles";
export { listChests, nextChestIds } from "./chest-list";
export {
	CHEST_UPGRADE_CHANCE_PCT,
	chestReel,
	REEL_TILES,
} from "./chest-reel";
export { chestDropFilter, craftSet, openChest } from "./chests";
export {
	assertNotCollectable,
	collectableClauses,
	collectableMessage,
	isCollectableTier,
	isUsableItem,
	logCollectableRefused,
	usableClauses,
} from "./collectables";
export { slotIntoCollection } from "./collection";
export * from "./collection-book";
export * from "./collection-data";
export {
	COLLECTION_SECTIONS,
	type CollectionSectionDef,
	collectionSetCounts,
} from "./collection-sections";
export { InventoryError } from "./errors";
export {
	armGoldenKey,
	GOLDEN_KEY_ARMED_MESSAGE,
	GOLDEN_KEY_FUNCTION,
} from "./golden-key";
// Holds: how a game takes inventory items and hands them out again.
export {
	awardHeldItems,
	type HeldAward,
	type HeldAwardFound,
	type HeldItem,
	type HoldRef,
	type HoldScope,
	holdItems,
	reholdItems,
	releaseHeldItems,
	returnBankedItems,
} from "./holds";
export {
	ensureItemCounter,
	type ItemCount,
	readItemCount,
	resetItemCounterCache,
} from "./item-counter";
// The item gateway: the only code that creates, removes or re-owns item rows.
export {
	endCopies,
	endCopy,
	handOver,
	type ListingForReturn,
	moveFromMarket,
	moveToMarket,
	spendFromStack,
} from "./item-gateway";
export type { CauseServer, ItemCause, ItemEnd } from "./item-history";
export { reserveSerials } from "./item-history";
export {
	assertEquippableEffect,
	clearItemText,
	effectFunctionsFor,
	getItemText,
	type ItemTextView,
	setItemText,
	withEffectFunctions,
} from "./item-text";
export {
	consumeAndRelease,
	deleteItem,
	type GrantOptions,
	grantItems,
	grantItemToMany,
	type Owner,
	pickRandomItem,
	sellItem,
	setFavourite,
	setFavouriteForItem,
} from "./items";
export { copyLevelsOf, keptLevel, rollItemLevel } from "./levels";
export {
	clearPreset,
	equipItem,
	getLoadout,
	getLoadoutSlot,
	type LoadoutSlotView,
	loadoutOptions,
	pruneLoadout,
	randomizeSlot,
	setActivePreset,
	unequipSlot,
} from "./loadout";
export {
	type FavouriteRow,
	favouritePool,
	poolFor,
	poolSizeOf,
	type RandomSlotDetail,
	randomSlotDetails,
	rollSlotId,
} from "./loadout-random";
export {
	activeLoadoutPreset,
	loadNameTags,
	NAME_TAG_PROFILE_FIELD,
	type NameTagOwner,
} from "./name-tags";
export { markCopiesSeen, newCopyCount } from "./new-copies";
export * from "./queries";
export { type SortDir, sortSpec } from "./sort";
export { STAKE_LIST_MAX, type StakeableRow, stakeableRows } from "./stakeable";
export { grantTitanium } from "./titanium";
export { applyItem, type UseOrigin } from "./use";
