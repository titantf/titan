// Why an Outpost listing closed and where its items went (#1373). Shared by
// titan trade posts and TF2 listings. No zod here so client bundles can use
// it; `@hype/contracts/trade-close-schema` has the request schema.

/** One-tap answers to "Where did it sell?" when an owner closes a listing. */
export const SOLD_VIA = [
	"titan_servers",
	"tf2_servers",
	"titan_outpost",
	"backpack_tf",
	"scrap_tf",
	"marketplace_tf",
	"steam_market",
	"other_community",
	"not_sold",
	"other",
] as const;
export type SoldVia = (typeof SOLD_VIA)[number];

export const SOLD_VIA_LABELS: Readonly<Record<SoldVia, string>> = {
	backpack_tf: "backpack.tf",
	marketplace_tf: "marketplace.tf",
	not_sold: "Not sold",
	other: "Other",
	other_community: "Another community",
	scrap_tf: "scrap.tf",
	steam_market: "Steam Community Market",
	tf2_servers: "Other TF2 servers",
	titan_outpost: "Titan Outpost",
	titan_servers: "Titan servers",
};

/** Longest "Other" answer, one line. */
export const SOLD_VIA_TEXT_MAX = 60;

/** What a closed card says when the sweep closed it. */
export const ITEMS_GONE_LABEL = "Items no longer in inventory";

export interface CloseAnswer {
	soldVia?: SoldVia;
	soldViaText?: string;
}

/**
 * The fields a manual close stores. The text is kept only with "other" and
 * when something is left after trimming; no answer stores nothing.
 */
export function closeAnswerFields(answer: CloseAnswer): CloseAnswer {
	if (!answer.soldVia) {
		return {};
	}
	const text = answer.soldViaText?.trim();
	return answer.soldVia === "other" && text
		? { soldVia: "other", soldViaText: text }
		: { soldVia: answer.soldVia };
}

/** Admin count columns: every answer, a skipped question and auto-closes. */
export const CLOSE_STAT_KEYS = [
	...SOLD_VIA,
	"skipped",
	"items_gone",
	"expired",
] as const;
export type CloseStatKey = (typeof CLOSE_STAT_KEYS)[number];

export const CLOSE_STAT_LABELS: Readonly<Record<CloseStatKey, string>> = {
	...SOLD_VIA_LABELS,
	expired: "Expired",
	items_gone: "Auto-closed: items gone",
	skipped: "No answer",
};

/** Weeks the admin view can show. */
export const CLOSE_STATS_MAX_WEEKS = 26;
export const CLOSE_STATS_DEFAULT_WEEKS = 12;
