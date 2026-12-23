/**
 * The Bounty Head store item (#52) and its limits, without zod: client bundles
 * import these. The head on a copy is in ./bounty-head.
 */
export const BOUNTY_HEAD_ITEM_TYPE = "Bounty Head";
/** Legacy id of the one store item, clear of the released items. */
export const BOUNTY_HEAD_LEGACY_ID = 4035;
export const BOUNTY_HEAD_FUNCTION = "bounty-head";

/** Whether an item type is the bounty head type. */
export const isBountyHeadType = (type: string | null | undefined): boolean =>
	(type ?? "").trim() === BOUNTY_HEAD_ITEM_TYPE;

/** Heads a trophy shelf shows, newest first. */
export const TROPHY_SHELF_LIMIT = 60;
