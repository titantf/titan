// Every access decision of the TF2 trading board, in one place. Services call
// these with the acting user as plain data (never a Hono context); the
// security pass reviews this module and wires sign-in, roles and rate limits
// around the services. Each decision is marked SECURITY PASS.
//
// The board treats every signed-in trader the same: no fees, no paid bumps,
// no Titan+ perks. Moderators (hype role mod and up) may read hidden posts
// and comments and decide on reports.

import { hasRole } from "@hype/auth";

import { Tf2TradingError } from "./errors";

/** The acting user: who is signed in, their linked Steam account and role. */
export interface TradingActor {
	role: string | null;
	/** SteamID64 of the linked Steam account; null when none is linked. */
	steamId: string | null;
	userId: string;
}

/** An actor with a linked Steam account. */
export type SteamActor = TradingActor & { steamId: string };

/** Ownership as stored: posts carry ownerId, comments authorId. */
interface Owned {
	ownerId: { toString: () => string };
}

interface Authored {
	authorId: { toString: () => string };
}

interface Hideable {
	hidden: boolean;
}

/** SECURITY PASS: a signed-in user, else 401. */
export function requireSignedIn(actor: TradingActor | null): TradingActor {
	if (!actor) {
		throw new Tf2TradingError(401, "UNAUTHORIZED", "Sign in first");
	}
	return actor;
}

/**
 * SECURITY PASS: a signed-in user with a linked Steam account, else 401
 * (signed out) or 403. Posts, sell orders and the own backpack use this
 * Steam id, never one from the client.
 */
export function requireSteamActor(actor: TradingActor | null): SteamActor {
	const signedIn = requireSignedIn(actor);
	if (!signedIn.steamId) {
		throw new Tf2TradingError(
			403,
			"STEAM_ACCOUNT_REQUIRED",
			"Link a Steam account to trade"
		);
	}
	return { ...signedIn, steamId: signedIn.steamId };
}

/** SECURITY PASS: board moderators are hype's mod role and up. */
export function isModerator(actor: TradingActor | null): boolean {
	return actor !== null && hasRole(actor.role, "mod");
}

/** SECURITY PASS: moderator-only actions, else 401 (signed out) or 403. */
export function requireModerator(actor: TradingActor | null): TradingActor {
	const signedIn = requireSignedIn(actor);
	if (!isModerator(signedIn)) {
		throw new Tf2TradingError(403, "FORBIDDEN", "Moderators only");
	}
	return signedIn;
}

/** SECURITY PASS: does `actor` own this post? */
export function ownsPost(post: Owned, actor: TradingActor | null): boolean {
	return actor !== null && post.ownerId.toString() === actor.userId;
}

/**
 * SECURITY PASS: may `actor` read this post? Hidden posts are shown only to
 * their owner and to moderators; to everyone else they do not exist (the
 * caller answers 404, so a hidden post does not leak).
 */
export function canSeePost(
	post: Owned & Hideable,
	actor: TradingActor | null
): boolean {
	return !post.hidden || ownsPost(post, actor) || isModerator(actor);
}

/** SECURITY PASS: every write to a post (edit, close, bump) is the owner's; else 403. */
export function assertPostOwner(post: Owned, actor: TradingActor): void {
	if (!ownsPost(post, actor)) {
		throw new Tf2TradingError(403, "FORBIDDEN", "This post is not yours");
	}
}

/** SECURITY PASS: does `actor` author this comment? */
export function authorsComment(
	comment: Authored,
	actor: TradingActor | null
): boolean {
	return actor !== null && comment.authorId.toString() === actor.userId;
}

/**
 * SECURITY PASS: may `actor` read this comment? Hidden comments are shown to
 * moderators only; deleted ones to nobody.
 */
export function canSeeComment(
	comment: Hideable & { deleted: boolean },
	actor: TradingActor | null
): boolean {
	return !comment.deleted && (!comment.hidden || isModerator(actor));
}

/** SECURITY PASS: an author edits or deletes only their own comment; else 403. */
export function assertCommentAuthor(
	comment: Authored,
	actor: TradingActor
): void {
	if (!authorsComment(comment, actor)) {
		throw new Tf2TradingError(403, "FORBIDDEN", "This comment is not yours");
	}
}

/**
 * SECURITY PASS: reports are about someone else's content. Reporting one's
 * own post or comment is refused (400), as the source board did.
 */
export function assertNotOwnContent(
	ownerId: { toString: () => string },
	actor: TradingActor,
	what: string
): void {
	if (ownerId.toString() === actor.userId) {
		throw new Tf2TradingError(
			400,
			"OWN_CONTENT",
			`You cannot report your own ${what}`
		);
	}
}
