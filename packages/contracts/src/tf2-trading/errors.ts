// The error codes of the TF2 trading board. Every error leaves as hype's one
// shape, { error: { code, message, details? } }; these are the codes the
// board adds to COMMON_ERROR_CODES (UNAUTHORIZED, FORBIDDEN, NOT_FOUND,
// VALIDATION_ERROR, INVALID_CURSOR). A rule that names a field puts
// { issues: [{ message, path }] } in details; a wait puts { retryAt }.

export const TF2_TRADING_ERROR_CODES = [
	/** The signed-in account has no linked Steam account. */
	"STEAM_ACCOUNT_REQUIRED",
	/** A note, wanted-offers text or comment offers money, gift cards, crypto or site currency. */
	"OFFER_NOT_ALLOWED",
	/** The post is closed: no edits, bumps, comments. */
	"POST_CLOSED",
	/** A moderator hid the post; its owner cannot bump or delete it. */
	"POST_HIDDEN",
	/** The post, or a comment under it, has a report a moderator has not decided yet; it cannot be deleted. */
	"UNDER_REVIEW",
	/** The post was bumped less than BUMP_COOLDOWN_MS ago; see details.retryAt. */
	"BUMP_COOLDOWN",
	/** The trader has the most live posts of this kind allowed. */
	"LIMIT_REACHED",
	/** An asset is already in another live listing of its owner. */
	"ASSET_ALREADY_LISTED",
	/** An asset already has a live sell order. */
	"ASSET_ALREADY_ON_SALE",
	/** An item is no longer in the trader's backpack, or is not tradable. */
	"ITEM_UNAVAILABLE",
	/** The reporter already reported this post or comment. */
	"ALREADY_REPORTED",
	/** Reporting one's own post or comment. */
	"OWN_CONTENT",
	/** The comment was deleted or hidden and cannot be edited. */
	"COMMENT_LOCKED",
	/** The post has the most comments allowed (MAX_POST_COMMENTS). */
	"COMMENT_LIMIT",
	/** The user has the most bookmarks allowed. */
	"BOOKMARK_LIMIT",
	/** Steam answered that the backpack is private. */
	"INVENTORY_PRIVATE",
	/** Steam is limiting the board's requests; see details.retryAt. */
	"STEAM_RATE_LIMITED",
	/** Steam did not answer, or answered with something unreadable. */
	"STEAM_UNAVAILABLE",
	/** The server has no Steam Web API key, or Steam refused it. */
	"STEAM_NOT_CONFIGURED",
] as const;
export type Tf2TradingErrorCode = (typeof TF2_TRADING_ERROR_CODES)[number];

/** details of an error that names fields. */
export interface Tf2TradingIssue {
	message: string;
	/** Dotted path of the field, empty for the whole input. */
	path: string;
}
