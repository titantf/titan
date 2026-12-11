// Every access decision of the trading board as plain functions (access.ts),
// and the rules the services assert again after the request schema: allowed
// text, plain text, size caps and the poster's own trade offer link.
import { describe, expect, test } from "bun:test";
import type { TradingActor } from "./access";
import {
	assertCommentAuthor,
	assertNotOwnContent,
	assertPostOwner,
	authorsComment,
	canSeeComment,
	canSeePost,
	isModerator,
	ownsPost,
	requireModerator,
	requireSignedIn,
	requireSteamActor,
} from "./access";
import {
	assertAllowedText,
	assertPlainText,
	closedError,
	invalidInput,
	notFound,
	Tf2TradingError,
} from "./errors";
import { assertMaxItems, assertMaxLength } from "./limits";
import { assertOwnOfferLink } from "./posts/offer-link";

const OWNER_ID = "64a000000000000000000001";
const OTHER_ID = "64a000000000000000000002";
const MOD_ID = "64a000000000000000000003";
/** Account id 1 and 2 of the public universe. */
const OWNER_STEAM = "76561197960265729";
const OTHER_STEAM = "76561197960265730";

const actor = (
	userId: string,
	role: string | null = "user",
	steamId: string | null = OWNER_STEAM
): TradingActor => ({ role, steamId, userId });

const owner = actor(OWNER_ID);
const stranger = actor(OTHER_ID, "user", OTHER_STEAM);
const moderator = actor(MOD_ID, "mod");

/** The error a refused decision throws, or a failure when it passes. */
function thrown(run: () => unknown): Tf2TradingError {
	try {
		run();
	} catch (error) {
		if (error instanceof Tf2TradingError) {
			return error;
		}
		throw error;
	}
	throw new Error("expected a Tf2TradingError, nothing was thrown");
}

const statusAndCode = (run: () => unknown): [number, string] => {
	const error = thrown(run);
	return [error.status, error.code];
};

describe("who is acting", () => {
	test("requireSignedIn: the actor, or 401 signed out", () => {
		expect(requireSignedIn(owner)).toBe(owner);
		expect(statusAndCode(() => requireSignedIn(null))).toEqual([
			401,
			"UNAUTHORIZED",
		]);
	});

	test("requireSteamActor: 401 signed out, 403 without a Steam account", () => {
		expect(requireSteamActor(owner)).toEqual({
			role: "user",
			steamId: OWNER_STEAM,
			userId: OWNER_ID,
		});
		expect(statusAndCode(() => requireSteamActor(null))).toEqual([
			401,
			"UNAUTHORIZED",
		]);
		expect(
			statusAndCode(() => requireSteamActor(actor(OWNER_ID, "user", null)))
		).toEqual([403, "STEAM_ACCOUNT_REQUIRED"]);
		// A moderator without a linked Steam account cannot post either.
		expect(
			statusAndCode(() => requireSteamActor(actor(MOD_ID, "admin", null)))
		).toEqual([403, "STEAM_ACCOUNT_REQUIRED"]);
	});

	test.each([
		["user", false],
		[null, false],
		["", false],
		["moderator", false],
		["MOD", false],
		["mod", true],
		["admin", true],
		["root", true],
		["user,mod", true],
	] as const)("isModerator with role %p is %p", (role, expected) => {
		expect(isModerator(actor(MOD_ID, role))).toBe(expected);
	});

	test("nobody signed out is a moderator", () => {
		expect(isModerator(null)).toBe(false);
	});

	test("requireModerator: 401 signed out, 403 for a trader", () => {
		expect(requireModerator(moderator)).toBe(moderator);
		expect(requireModerator(actor(MOD_ID, "admin"))).toMatchObject({
			userId: MOD_ID,
		});
		expect(statusAndCode(() => requireModerator(null))).toEqual([
			401,
			"UNAUTHORIZED",
		]);
		expect(statusAndCode(() => requireModerator(owner))).toEqual([
			403,
			"FORBIDDEN",
		]);
		expect(
			statusAndCode(() => requireModerator(actor(OWNER_ID, null)))
		).toEqual([403, "FORBIDDEN"]);
	});
});

describe("posts", () => {
	const post = { hidden: false, ownerId: OWNER_ID };
	const hiddenPost = { hidden: true, ownerId: OWNER_ID };

	test("ownsPost compares the stored owner with the actor's user id", () => {
		expect(ownsPost(post, owner)).toBe(true);
		expect(ownsPost(post, stranger)).toBe(false);
		expect(ownsPost(post, moderator)).toBe(false);
		expect(ownsPost(post, null)).toBe(false);
		// Stored ids are ObjectIds: anything with toString compares the same.
		expect(ownsPost({ ownerId: { toString: () => OWNER_ID } }, owner)).toBe(
			true
		);
		// The Steam id plays no part: same Steam id, other user, not the owner.
		expect(ownsPost(post, actor(OTHER_ID, "user", OWNER_STEAM))).toBe(false);
	});

	test("a visible post is read by everyone", () => {
		for (const reader of [null, owner, stranger, moderator]) {
			expect(canSeePost(post, reader)).toBe(true);
		}
	});

	test("a hidden post is read by its owner and moderators only", () => {
		expect(canSeePost(hiddenPost, null)).toBe(false);
		expect(canSeePost(hiddenPost, stranger)).toBe(false);
		expect(canSeePost(hiddenPost, owner)).toBe(true);
		expect(canSeePost(hiddenPost, moderator)).toBe(true);
		expect(canSeePost(hiddenPost, actor(MOD_ID, "admin"))).toBe(true);
	});

	test("assertPostOwner: 403 for anyone but the owner, moderators included", () => {
		expect(() => assertPostOwner(post, owner)).not.toThrow();
		expect(statusAndCode(() => assertPostOwner(post, stranger))).toEqual([
			403,
			"FORBIDDEN",
		]);
		expect(statusAndCode(() => assertPostOwner(post, moderator))).toEqual([
			403,
			"FORBIDDEN",
		]);
	});
});

describe("comments", () => {
	const comment = { authorId: OWNER_ID, deleted: false, hidden: false };

	test("authorsComment compares the stored author with the actor", () => {
		expect(authorsComment(comment, owner)).toBe(true);
		expect(authorsComment(comment, stranger)).toBe(false);
		expect(authorsComment(comment, moderator)).toBe(false);
		expect(authorsComment(comment, null)).toBe(false);
	});

	test("a hidden comment is read by moderators only, a deleted one by nobody", () => {
		const hidden = { ...comment, hidden: true };
		const deleted = { ...comment, deleted: true };
		for (const reader of [null, owner, stranger, moderator]) {
			expect(canSeeComment(comment, reader)).toBe(true);
			expect(canSeeComment(deleted, reader)).toBe(false);
			expect(canSeeComment({ ...deleted, hidden: true }, reader)).toBe(false);
		}
		expect(canSeeComment(hidden, null)).toBe(false);
		expect(canSeeComment(hidden, stranger)).toBe(false);
		// Not even its author: the service lets the author reach it to be told it is locked.
		expect(canSeeComment(hidden, owner)).toBe(false);
		expect(canSeeComment(hidden, moderator)).toBe(true);
	});

	test("assertCommentAuthor: 403 for anyone but the author", () => {
		expect(() => assertCommentAuthor(comment, owner)).not.toThrow();
		expect(statusAndCode(() => assertCommentAuthor(comment, stranger))).toEqual(
			[403, "FORBIDDEN"]
		);
		expect(
			statusAndCode(() => assertCommentAuthor(comment, moderator))
		).toEqual([403, "FORBIDDEN"]);
	});

	test("assertNotOwnContent: 400 OWN_CONTENT on one's own post or comment", () => {
		expect(() =>
			assertNotOwnContent(OWNER_ID, stranger, "listing")
		).not.toThrow();
		const error = thrown(() => assertNotOwnContent(OWNER_ID, owner, "listing"));
		expect([error.status, error.code]).toEqual([400, "OWN_CONTENT"]);
		expect(error.message).toBe("You cannot report your own listing");
		expect(
			statusAndCode(() =>
				assertNotOwnContent({ toString: () => MOD_ID }, moderator, "comment")
			)
		).toEqual([400, "OWN_CONTENT"]);
	});
});

describe("errors", () => {
	test("the shapes the services throw", () => {
		expect(
			statusAndCode(() => {
				throw notFound("Listing");
			})
		).toEqual([404, "NOT_FOUND"]);
		expect(notFound("Listing").message).toBe("Listing not found");
		expect(closedError("classified")).toMatchObject({
			code: "POST_CLOSED",
			message: "This order is closed",
			status: 409,
		});
		expect(invalidInput("Too long", "note")).toMatchObject({
			code: "VALIDATION_ERROR",
			details: { issues: [{ message: "Too long", path: "note" }] },
			status: 400,
		});
	});

	test("a wait carries retryAt and a Retry-After of at least a second", () => {
		const retryAt = new Date(Date.now() + 90_000);
		const error = new Tf2TradingError(429, "BUMP_COOLDOWN", "Later", {
			retryAt,
		});
		expect(error.details).toEqual({ retryAt: retryAt.toISOString() });
		expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(89);
		expect(error.retryAfterSeconds).toBeLessThanOrEqual(90);
		const past = new Tf2TradingError(429, "BUMP_COOLDOWN", "Later", {
			retryAt: new Date(Date.now() - 5000),
		});
		expect(past.retryAfterSeconds).toBe(1);
		const plain = new Tf2TradingError(404, "NOT_FOUND", "Gone");
		expect(plain.details).toBeUndefined();
		expect(plain.retryAfterSeconds).toBeUndefined();
	});

	test("assertPlainText: 400 VALIDATION_ERROR naming the field", () => {
		expect(() =>
			assertPlainText("under < 5 keys\nno rush", "note")
		).not.toThrow();
		expect(() => assertPlainText("asked for PayPal", "details")).not.toThrow();
		const markup = thrown(() => assertPlainText("<b>Spam</b>", "reason"));
		expect([markup.status, markup.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(markup.details).toEqual({
			issues: [
				{
					message: "Plain text only: HTML tags are not allowed",
					path: "reason",
				},
			],
		});
		const control = thrown(() => assertPlainText("a\u0000b", "details"));
		expect(control.details).toEqual({
			issues: [
				{ message: "Control characters are not allowed", path: "details" },
			],
		});
	});

	test("assertAllowedText: 400 OFFER_NOT_ALLOWED naming the field", () => {
		expect(() =>
			assertAllowedText("2 keys and 1.33 ref", "note")
		).not.toThrow();
		expect(() => assertAllowedText("", "note")).not.toThrow();
		const error = thrown(() => assertAllowedText("or $20 by paypal", "note"));
		expect([error.status, error.code]).toEqual([400, "OFFER_NOT_ALLOWED"]);
		expect(error.message).toContain("offers of real money are not allowed");
		expect(error.details).toEqual({
			issues: [{ message: error.message, path: "note" }],
		});
		for (const text of ["steam wallet code", "b1tcoin", "titan credits"]) {
			expect(
				statusAndCode(() => assertAllowedText(text, "wants.0.text"))
			).toEqual([400, "OFFER_NOT_ALLOWED"]);
		}
	});

	test("assertAllowedText refuses markup first, as a validation error", () => {
		const error = thrown(() =>
			assertAllowedText("<a href=x>paypal</a>", "body")
		);
		expect([error.status, error.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(error.details).toEqual({
			issues: [
				{ message: "Plain text only: HTML tags are not allowed", path: "body" },
			],
		});
	});
});

describe("limits", () => {
	test("assertMaxItems: 400 past the cap, naming the field", () => {
		expect(() => assertMaxItems([], 2, "haves")).not.toThrow();
		expect(() => assertMaxItems([1, 2], 2, "haves")).not.toThrow();
		const error = thrown(() => assertMaxItems([1, 2, 3], 2, "haves"));
		expect([error.status, error.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(error.details).toEqual({
			issues: [
				{ message: "At most 2 entries are allowed here", path: "haves" },
			],
		});
	});

	test("assertMaxLength: 400 past the cap, naming the field", () => {
		expect(() => assertMaxLength("", 3, "note")).not.toThrow();
		expect(() => assertMaxLength("abc", 3, "note")).not.toThrow();
		const error = thrown(() => assertMaxLength("abcd", 3, "note"));
		expect([error.status, error.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(error.details).toEqual({
			issues: [
				{ message: "At most 3 characters are allowed here", path: "note" },
			],
		});
	});
});

describe("assertOwnOfferLink", () => {
	const link = (partner: string) =>
		`https://steamcommunity.com/tradeoffer/new/?partner=${partner}&token=AbCd1234`;

	test("a link to the poster's own Steam account passes", () => {
		expect(() => assertOwnOfferLink(link("1"), OWNER_STEAM)).not.toThrow();
		expect(() => assertOwnOfferLink(link("2"), OTHER_STEAM)).not.toThrow();
	});

	test("another account's link: 400 naming tradeOfferUrl", () => {
		const error = thrown(() => assertOwnOfferLink(link("2"), OWNER_STEAM));
		expect([error.status, error.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(error.details).toEqual({
			issues: [
				{
					message: "This trade offer link belongs to another Steam account",
					path: "tradeOfferUrl",
				},
			],
		});
		// Leading zeros are another text than the account id: refused.
		expect(
			statusAndCode(() => assertOwnOfferLink(link("01"), OWNER_STEAM))
		).toEqual([400, "VALIDATION_ERROR"]);
	});

	test("anything that is not a trade offer link is refused, at the given path", () => {
		const error = thrown(() =>
			assertOwnOfferLink("https://example.com/?partner=1", OWNER_STEAM, "link")
		);
		expect([error.status, error.code]).toEqual([400, "VALIDATION_ERROR"]);
		expect(error.details).toMatchObject({ issues: [{ path: "link" }] });
	});
});
