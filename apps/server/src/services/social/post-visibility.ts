// Which posts the activity feeds may show.
//
// A system post's text is built from stored fields (`describeSystemPost()` in
// ./system-posts.ts). Imported legacy rows can lack them: a row with no
// `payload` reads "The 0th safe currently has $0" or "Lottery # currently
// has $0". Every feed query (Everything, the home Recent and Trending tabs,
// profile timelines, polling for new posts, the latest post id) adds
// `displayablePostFilter()` through `feedFilter()`, so such rows never take a
// page slot and pages stay full.
//
// Counts that score or total activity (the Activity Score, the statistics
// page) still count these posts: they are real events, only their text is
// missing.
//
// A single post page (`GET /posts/:id`) uses `isDisplayablePost()`, the same
// rule on one loaded row, so a direct link never shows that text either.
//
// It is a query over the stored fields, not a list of hidden posts: once the
// import backfills a post's payload, the post matches and shows again with no
// code change.
import type { PostKind } from "@hype/db";

/**
 * Per kind, the stored fields its headline is built from. A post shows when
 * at least one of them holds a value (present, not null, not "", not 0: no
 * safe, lottery, challenge or month count is numbered 0, and 0 is what
 * `describeSystemPost()` falls back to). An empty list: the kind needs none
 * (user text, news items, a new safe).
 */
export const DISPLAY_FIELDS: Readonly<Record<PostKind, readonly string[]>> = {
	blog: ["refId", "payload.blogId", "payload.legacyBlogId"],
	community_challenge_completed: ["payload.challengeId", "payload.name"],
	community_challenge_started: ["payload.challengeId", "payload.name"],
	daily_raid: ["payload.gamemode"],
	giveaway: ["payload.giveawayId", "payload.title", "payload.hostName"],
	lfg: ["payload.partyName"],
	lottery_contribution: ["payload.items"],
	lottery_status: ["payload.lotteryId"],
	lottery_winner: ["payload.lotteryId"],
	marriage: ["payload.accepterSteamId", "payload.accepterName"],
	mystery_box: ["payload.boxId", "payload.name"],
	news: [],
	patch: ["refId", "payload.patchId", "payload.legacyPatchId"],
	plus_donation: ["payload.months"],
	safe_exploded: ["payload.safeNumber"],
	safe_new: [],
	safe_status: ["payload.safeNumber"],
	safe_unlocked: ["payload.safeNumber"],
	user: [],
};

/** The values that count as missing (an absent field matches null). */
const MISSING: readonly unknown[] = [null, "", 0];

/** Matches a field that is missing, null, "" or 0. */
const EMPTY = { $in: MISSING };

/** One clause per kind that needs fields: that kind with every one of them empty. */
const UNDISPLAYABLE = Object.entries(DISPLAY_FIELDS)
	.filter(([, fields]) => fields.length > 0)
	.map(([kind, fields]) => ({
		kind,
		...Object.fromEntries(fields.map((field) => [field, EMPTY])),
	}));

/**
 * Posts whose headline can be built, less the kinds a switched-off feature
 * hides (`hidden`, from `hiddenPostKinds()` in services/core/flag-hidden.ts).
 * Uses `$nor` (no other feed filter does), so spreading it next to a
 * cursor's or poll's `$or`, or the news filter's `kind`, keeps both.
 */
export function displayablePostFilter(hidden: readonly string[] = []): {
	$nor: Record<string, unknown>[];
} {
	return {
		$nor: [
			...UNDISPLAYABLE.map((clause) => ({ ...clause })),
			...(hidden.length > 0 ? [{ kind: { $in: [...hidden] } }] : []),
		],
	};
}

/** Value at a dotted path ("payload.safeNumber"), undefined when absent. */
function valueAt(doc: Record<string, unknown>, path: string): unknown {
	let value: unknown = doc;
	for (const key of path.split(".")) {
		if (value === null || typeof value !== "object") {
			return undefined;
		}
		value = (value as Record<string, unknown>)[key];
	}
	return value;
}

/** `displayablePostFilter(hidden)` for one loaded post. */
export function isDisplayablePost(
	doc: {
		kind?: string | null;
		payload?: unknown;
		refId?: unknown;
	},
	hidden: readonly string[] = []
): boolean {
	if (hidden.includes(doc.kind ?? "user")) {
		return false;
	}
	const fields = DISPLAY_FIELDS[(doc.kind ?? "user") as PostKind] ?? [];
	return (
		fields.length === 0 ||
		fields.some((field) => {
			const value = valueAt(doc as Record<string, unknown>, field);
			return value !== undefined && !MISSING.includes(value);
		})
	);
}
