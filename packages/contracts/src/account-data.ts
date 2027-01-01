// Account data contracts: the self-service export and deletion of a signed-in
// player (/settings/data). Security and CEO decisions, 7 Dec 2026: a deletion
// runs 14 days after it is confirmed and can be cancelled until then; asking
// for an export or a deletion needs a Steam sign-in from the last 10 minutes;
// payment records and the record of a deletion are kept 5 years.

import { z } from "zod";

/** The word typed to confirm a deletion. */
export const ACCOUNT_DELETE_CONFIRM = "DELETE";

/**
 * Days between confirming a deletion and the run. Decision 2: this floor is
 * never lowered (a test pins it at 14).
 */
export const ACCOUNT_DELETION_WAIT_DAYS = 14;

/** A sign-in younger than this counts as fresh for export and deletion. */
export const FRESH_SIGNIN_SECONDS = 600;

/** Years payment records and the deletion record are kept after a deletion. */
export const DELETION_RECORD_YEARS = 5;

/** One export request per this many minutes per player. */
export const EXPORT_WINDOW_MINUTES = 10;

/** How long the download link of an export works. */
export const EXPORT_LINK_MINUTES = 15;

/** What stops a self-service deletion until the player settles it. */
export const ACCOUNT_DELETE_BLOCKERS = [
	"staff-role",
	"market-listings",
	"auctions",
	"mystery-boxes",
	"trade-offers",
	"buy-orders",
	"titan-plus",
	"guild-owner",
	"faction-owner",
	"coinflips",
	"jackpots",
	"roulette",
	"blackjack",
	"poker",
	"bingo",
	"crash",
	"vote-bets",
	"rhythm",
	"mines",
	"giveaways",
	"hire-jobs",
	"sponsored-quests",
	"player-contracts",
	"lottery",
	"event-rewards",
	"exchange-orders",
	"key-orders",
] as const;
export type AccountDeleteBlocker = (typeof ACCOUNT_DELETE_BLOCKERS)[number];

/** What the player has to do for each blocker. */
export const BLOCKER_TEXT: Record<AccountDeleteBlocker, string> = {
	auctions:
		"Wait for the auctions you started or lead to end. One without bids can be cancelled.",
	bingo: "Wait for the bingo draw you have cards in to end.",
	blackjack: "Wait for the blackjack round you bet on to end.",
	"buy-orders": "Cancel your open buy orders on the market.",
	coinflips: "Wait for your open coinflips to finish or cancel them.",
	crash: "Wait for the crash round you bet on to end.",
	"event-rewards":
		"Wait for your event to end or cancel it, so its reward items come back to you.",
	"exchange-orders":
		"Wait for your open orders at the Bank to finish or cancel them.",
	"faction-owner": "Hand your faction to another member or disband it.",
	giveaways: "Wait for the giveaways you host to end.",
	"guild-owner": "Hand your guild to another member or disband it.",
	"hire-jobs": "End your running hire job first.",
	jackpots: "Wait for the jackpot round you joined to end.",
	"key-orders": "Finish or cancel your open trade with the trade bot.",
	lottery: "Wait for the lottery you are in to be drawn.",
	"market-listings": "Remove your market listings.",
	mines: "Cash out your open round of Mines.",
	"mystery-boxes": "Remove your bundles from sale.",
	"player-contracts":
		"Cancel your workshop contracts, or wait until they are over and paid out.",
	poker: "Leave the poker table and wait for your hand to end.",
	rhythm: "Wait for your round of Hold the Beat to end.",
	roulette: "Wait for the roulette round you bet on to end.",
	"sponsored-quests":
		"Cancel your sponsored quests. Credits for players who still have one come back within 48 hours.",
	"staff-role":
		"Staff accounts cannot be deleted here. Ask a root admin to remove your staff role first.",
	"titan-plus":
		"Cancel your Titan+ subscription so it does not renew. Paid time left is lost when the account is deleted.",
	"trade-offers": "Accept, decline or cancel your pending trade offers.",
	"vote-bets": "Wait for the votes you bet on to end.",
};

export const accountBlockerSchema = z.object({
	code: z.enum(ACCOUNT_DELETE_BLOCKERS),
	count: z.number().int(),
});
export type AccountBlocker = z.infer<typeof accountBlockerSchema>;

/** A deletion that is waiting for its run. */
export const pendingDeletionSchema = z.object({
	id: z.string(),
	/** ISO time it was confirmed. */
	requestedAt: z.string(),
	/** ISO time from which the deletion runs (it can be cancelled until then). */
	runAfter: z.string(),
	/** It began to erase: parts may be gone, so it cannot be cancelled. */
	started: z.boolean(),
});
export type PendingDeletion = z.infer<typeof pendingDeletionSchema>;

/** GET /api/core/account */
export const accountDataStatusSchema = z.object({
	/** Empty: nothing stops a deletion now. */
	blockers: z.array(accountBlockerSchema),
	/** True when this sign-in may ask for an export or a deletion now. */
	freshSignIn: z.boolean(),
	/** Years payment records and the deletion record are kept. */
	keepYears: z.number().int(),
	pending: pendingDeletionSchema.nullable(),
	/** Days between confirming a deletion and the run. */
	waitDays: z.number().int(),
});
export type AccountDataStatus = z.infer<typeof accountDataStatusSchema>;

/** POST /api/core/account/deletion body */
export const accountDeleteRequestSchema = z.object({
	confirm: z.literal(ACCOUNT_DELETE_CONFIRM),
});

/** POST /api/core/account/deletion answer */
export const accountDeleteResultSchema = pendingDeletionSchema;
export type AccountDeleteResult = z.infer<typeof accountDeleteResultSchema>;

/** DELETE /api/core/account/deletion answer */
export const accountDeleteCancelSchema = z.object({
	cancelled: z.literal(true),
});

/** POST /api/core/account/export answer */
export const accountExportLinkSchema = z.object({
	/** ISO time the link stops working. */
	expiresAt: z.string(),
	id: z.string(),
	/** Same-site path of the download (GET with the session cookie). */
	url: z.string(),
});
export type AccountExportLink = z.infer<typeof accountExportLinkSchema>;

/** Rows of one collection in an export. */
export const exportCollectionSchema = z.object({
	count: z.number().int(),
	rows: z.array(z.record(z.string(), z.unknown())),
	/** More rows exist than an export carries (see `rowLimit`). */
	truncated: z.boolean(),
});

/** GET /api/core/account/export/:id (sent as a JSON file download) */
export const accountExportSchema = z.object({
	account: z.object({
		createdAt: z.string().nullable(),
		id: z.string(),
		name: z.string(),
		role: z.string(),
		steamId: z.string().nullable(),
	}),
	/** Rows by collection name; collections with no rows are left out. */
	collections: z.record(z.string(), exportCollectionSchema),
	exportedAt: z.string(),
	/** Collections that could not be read in time, to ask staff about. */
	failed: z.array(z.string()),
	format: z.literal(1),
	notes: z.array(z.string()),
	rowLimit: z.number().int(),
});
export type AccountExport = z.infer<typeof accountExportSchema>;
