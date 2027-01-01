// The board's error codes in the trader's words. Anything it does not name
// falls back to what the caller was doing.

import { isApiError } from "@hype/contracts/http-client";

/** By the board's error code (TF2_TRADING_ERROR_CODES in the contracts). */
const WORDS: Readonly<Record<string, string | undefined>> = {
	ALREADY_REPORTED: "You already reported this.",
	ASSET_ALREADY_LISTED: "One of these items is already in another open trade.",
	ASSET_ALREADY_ON_SALE: "One of these items already has a sell order.",
	BOOKMARK_LIMIT: "Your bookmarks are full. Remove one first.",
	BUMP_COOLDOWN: "This trade was bumped a moment ago. Try again later.",
	INVENTORY_PRIVATE:
		"Your Steam backpack is private. Set it to public in Steam, then try again.",
	ITEM_UNAVAILABLE:
		"One of these items left your backpack or cannot be traded.",
	LIMIT_REACHED: "You have the most open trades allowed. Close one first.",
	OFFER_NOT_ALLOWED:
		"Trades here are items, keys and metal only. Take out money, gift cards, crypto and site currency.",
	OWN_CONTENT: "You can't report your own post.",
	PLUS_REQUIRED: "Auto-bump needs Titan+.",
	POST_CLOSED: "This trade is closed.",
	POST_HIDDEN: "A moderator hid this trade.",
	RATE_LIMITED: "You did this too often. Wait a while, then try again.",
	STEAM_ACCOUNT_REQUIRED: "Link your Steam account to trade here.",
	STEAM_NOT_CONFIGURED: "Steam backpacks can't be read right now.",
	STEAM_RATE_LIMITED: "Steam is busy. Try again in a minute.",
	STEAM_UNAVAILABLE: "Steam didn't answer. Try again in a minute.",
	TRADE_BANNED:
		"You have a trade ban. See why and until when on titan.tf/trade-ban.",
};

/** The first field problem a refused input names, if it names any. */
function firstIssue(details: unknown): string | undefined {
	if (typeof details !== "object" || details === null) {
		return;
	}
	const { issues } = details as { issues?: unknown };
	const first: unknown = Array.isArray(issues) ? issues[0] : undefined;
	if (typeof first !== "object" || first === null) {
		return;
	}
	const { message } = first as { message?: unknown };
	return typeof message === "string" ? message : undefined;
}

export function tradeErrorCode(error: unknown): string | undefined {
	return isApiError(error) ? error.code : undefined;
}

export function tradeError(error: unknown, fallback: string): string {
	if (!isApiError(error)) {
		return fallback;
	}
	const known = WORDS[error.code];
	if (known) {
		return known;
	}
	if (error.code === "VALIDATION_ERROR") {
		return firstIssue(error.details) ?? fallback;
	}
	return fallback;
}
