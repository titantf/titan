// Moving a player to another Steam account (#246), root only:
//
//   GET  /api/admin/users/:id/move/preview?to=<SteamID64>
//   POST /api/admin/users/:id/move          { toSteamId, confirm, reason, removeSignIns? }
//   POST /api/admin/users/:id/move/resume   goes on with a move that stopped
//
// The player keeps the same user id; the two accounts swap their Steam
// account and the one left with the old SteamID64 is locked. What moves, what
// stays and what is refused: apps/server/src/services/admin/account-moves.
import { z } from "zod";

import { ACCOUNT_DELETE_BLOCKERS, BLOCKER_TEXT } from "./account-data";
import { steamId64Schema } from "./tf2-shared/ids";

export const ACCOUNT_MOVE_STATUS_VALUES = [
	"switched",
	"done",
	"failed",
] as const;
export type AccountMoveStatusValue =
	(typeof ACCOUNT_MOVE_STATUS_VALUES)[number];

/** Open things that refuse a move, besides those that stop a deletion. */
const MOVE_ONLY_BLOCKERS = [
	"already-moved",
	"banned",
	"bot-donation",
	"in-game",
	"ip-banned",
	"key-offers",
	"pending-deletion",
	"shadow-banned",
	"trade-banned",
	"trade-posts",
] as const;

export const ACCOUNT_MOVE_BLOCKERS = [
	...ACCOUNT_DELETE_BLOCKERS,
	...MOVE_ONLY_BLOCKERS,
] as const;
export type AccountMoveBlocker = (typeof ACCOUNT_MOVE_BLOCKERS)[number];

/** What staff read next to a blocker, about the account it is on. */
export const ACCOUNT_MOVE_BLOCKER_TEXT: Record<AccountMoveBlocker, string> = {
	...BLOCKER_TEXT,
	"already-moved":
		"Was left behind by an earlier move, or an earlier move is not finished.",
	banned: "Has an active ban. A move must not get around it.",
	"bot-donation": "The trade bot is accepting a donation right now.",
	"buy-orders": "Has open buy orders on the market.",
	coinflips: "Hosts an open coinflip.",
	"exchange-orders": "Has an exchange order in progress.",
	giveaways: "Hosts a running giveaway.",
	"hire-jobs": "Has a running hire job.",
	"in-game": "Is on a game server right now.",
	"ip-banned": "Is named on an active IP ban.",
	jackpots: "Is in a running jackpot round.",
	"key-offers": "Has a trade with the trade bot in progress.",
	"key-orders": "Has a key payment in progress.",
	"market-listings": "Has items on the market.",
	"mystery-boxes": "Has bundles on sale.",
	"pending-deletion": "Is waiting to be deleted.",
	"shadow-banned": "Has an active shadow ban.",
	"staff-role": "Has a staff role. Remove it first.",
	"trade-banned": "Has an active trade ban.",
	"trade-offers": "Has pending trade offers.",
	"trade-posts": "Has open TF2 trade posts.",
};

const steamIdParam = z.string().trim().pipe(steamId64Schema);

export const accountMovePreviewQuerySchema = z.object({ to: steamIdParam });

/**
 * `confirm`: the new SteamID64 typed a second time. `removeSignIns`: also take
 * the email address, the linked accounts and the connected sites off the
 * player and close their own apps, for an old Steam account that somebody else
 * got into.
 */
export const accountMoveInputSchema = z
	.object({
		confirm: z.string().trim(),
		reason: z.string().trim().min(3).max(500),
		removeSignIns: z.boolean().default(false),
		toSteamId: steamIdParam,
	})
	.refine((input) => input.confirm === input.toSteamId, {
		message: "Type the new SteamID64 again to confirm",
		path: ["confirm"],
	});
export type AccountMoveInput = z.input<typeof accountMoveInputSchema>;

const partySchema = z.object({
	id: z.string(),
	image: z.string().nullable(),
	name: z.string(),
	steamId: z.string(),
});

const countSchema = z.object({
	/** True when there are more rows than were counted. */
	capped: z.boolean(),
	collection: z.string(),
	count: z.number().int(),
});
export type AccountMoveCount = z.infer<typeof countSchema>;

const moveBlockerSchema = z.object({
	code: z.enum(ACCOUNT_MOVE_BLOCKERS),
	count: z.number().int(),
	/** The player's account, or the new Steam account's. */
	side: z.enum(["from", "to"]),
});
export type AccountMoveBlockerRow = z.infer<typeof moveBlockerSchema>;

const signInsSchema = z.object({
	/** Names of the apps the player registered for Login with Titan. */
	apps: z.array(z.string()),
	/** The confirmed email address: it can be sent a sign-in link. */
	email: z.string().nullable(),
	/** Linked Discord and GitHub accounts. */
	links: z.array(
		z.object({ provider: z.string(), username: z.string().nullable() })
	),
	/** Sites the player signed in to with Login with Titan. */
	sites: z.number().int(),
});
export type AccountMoveSignIns = z.infer<typeof signInsSchema>;

export const accountMovePreviewSchema = z.object({
	/** The player's wallets, by currency. */
	balances: z.record(z.string(), z.number()),
	blockers: z.array(moveBlockerSchema),
	/** What the new Steam account's own account already has: refuses the move. */
	clashes: z.array(countSchema),
	/** Records that keep the old SteamID64 (payments, staff logs). */
	kept: z.array(countSchema),
	/** Traces of the new account's first sign-in; they stay on the locked one. */
	leftBehind: z.array(countSchema),
	/** The player's rows, which stay theirs. */
	moves: z.array(countSchema),
	player: partySchema,
	/** False while there is a blocker or a clash. */
	ready: z.boolean(),
	/** What stays on the player's account besides Steam, unless it is removed. */
	signIns: signInsSchema,
	target: partySchema,
});
export type AccountMovePreview = z.infer<typeof accountMovePreviewSchema>;

/** A move as staff see it on the player's page and on the locked account's. */
export const accountMoveViewSchema = z.object({
	/** Rows left with the old SteamID64, per collection. */
	clashes: z.record(z.string(), z.number()),
	createdAt: z.string(),
	finishedAt: z.string().nullable(),
	fromSteamId: z.string(),
	id: z.string(),
	/** Why the last run stopped. */
	lastError: z.string().nullable(),
	/** True on the page of the account the move locked. */
	locked: z.boolean(),
	reason: z.string(),
	shellUserId: z.string(),
	status: z.enum(ACCOUNT_MOVE_STATUS_VALUES),
	toSteamId: z.string(),
	userId: z.string(),
});
export type AccountMoveView = z.infer<typeof accountMoveViewSchema>;

export const accountMoveResultSchema = z.object({
	move: accountMoveViewSchema,
	/** True when this move had already been made: nothing was done again. */
	repeated: z.boolean(),
});
export type AccountMoveResult = z.infer<typeof accountMoveResultSchema>;
