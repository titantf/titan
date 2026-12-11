// Text on the trading board is plain text: no HTML tag and no control
// character is accepted, and the request schemas take no field they do not
// name (so no owner, user or money field can ride along).
import { describe, expect, test } from "bun:test";

import { bookmarkImportSchema, bookmarkInputSchema } from "./bookmarks";
import { classifiedInputSchema, classifiedUpdateSchema } from "./classified";
import { commentInputSchema, MAX_COMMENT_LENGTH } from "./comments";
import {
	listingInputSchema,
	listingUpdateSchema,
	MAX_OFFERS_TEXT,
} from "./listing";
import {
	MAX_MODERATION_REASON,
	MAX_REPORT_DETAILS,
	moderatorDeleteInputSchema,
	reportInputSchema,
	visibilityInputSchema,
} from "./moderation";
import { MAX_NOTE_LENGTH, noteSchema, tradeTextSchema } from "./posts";

const LINK =
	"https://steamcommunity.com/tradeoffer/new/?partner=123&token=AbCd1234";
const ID = "0123456789abcdef01234567";

const accepts = (
	schema: { safeParse: (value: unknown) => { success: boolean } },
	value: unknown
): boolean => schema.safeParse(value).success;

describe("tradeTextSchema", () => {
	test("plain text within its length", () => {
		const schema = tradeTextSchema(20, 1);
		expect(schema.parse("  2 keys, 1.33 ref ")).toBe("2 keys, 1.33 ref");
		expect(accepts(schema, "x".repeat(20))).toBe(true);
		expect(accepts(schema, "x".repeat(21))).toBe(false);
		expect(accepts(schema, " ")).toBe(false);
		expect(accepts(schema, "<i>keys</i>")).toBe(false);
		expect(accepts(schema, "under < 5 keys")).toBe(true);
	});

	test("refuses a forbidden offer, naming its kind", () => {
		const result = tradeTextSchema(100).safeParse("or $20 if you prefer");
		expect(result.success).toBe(false);
		expect(result.error?.issues[0]).toMatchObject({
			code: "custom",
			params: { offer: "real-money" },
		});
		expect(result.error?.issues[0]?.message).toContain("real money");
		for (const [text, offer] of [
			["steam wallet code", "gift-card"],
			["btc ok", "crypto"],
			["will add titan credits", "site-currency"],
			["p@ypal", "real-money"],
		] as const) {
			expect(
				tradeTextSchema(100).safeParse(text).error?.issues[0]
			).toMatchObject({ params: { offer } });
		}
	});

	test("noteSchema is a trade text of MAX_NOTE_LENGTH, empty allowed", () => {
		expect(MAX_NOTE_LENGTH).toBe(1000);
		expect(noteSchema.parse("")).toBe("");
		expect(accepts(noteSchema, "x".repeat(MAX_NOTE_LENGTH))).toBe(true);
		expect(accepts(noteSchema, "x".repeat(MAX_NOTE_LENGTH + 1))).toBe(false);
		expect(accepts(noteSchema, "Clean <b>Scattergun</b>")).toBe(false);
		expect(accepts(noteSchema, "paypal only")).toBe(false);
		expect(accepts(noteSchema, "line one\nline two")).toBe(true);
	});
});

describe("moderation texts", () => {
	test("report details: a reporter's words, plain, within the cap", () => {
		expect(
			reportInputSchema.parse({
				details: "  asked for PayPal  ",
				reason: "real-money",
			})
		).toEqual({ details: "asked for PayPal", reason: "real-money" });
		expect(accepts(reportInputSchema, { reason: "spam" })).toBe(true);
		expect(
			accepts(reportInputSchema, { details: "<img src=x>", reason: "spam" })
		).toBe(false);
		expect(
			accepts(reportInputSchema, {
				details: "x".repeat(MAX_REPORT_DETAILS),
				reason: "spam",
			})
		).toBe(true);
		expect(
			accepts(reportInputSchema, {
				details: "x".repeat(MAX_REPORT_DETAILS + 1),
				reason: "spam",
			})
		).toBe(false);
		expect(accepts(reportInputSchema, { reason: "boring" })).toBe(false);
		expect(accepts(reportInputSchema, {})).toBe(false);
		expect(accepts(reportInputSchema, { reason: "spam", reporterId: ID })).toBe(
			false
		);
	});

	test("a hide or restore, with a plain reason within the cap", () => {
		expect(accepts(visibilityInputSchema, { hidden: false })).toBe(true);
		expect(
			visibilityInputSchema.parse({ hidden: true, reason: " Sells for cash " })
		).toEqual({ hidden: true, reason: "Sells for cash" });
		expect(
			accepts(visibilityInputSchema, { hidden: true, reason: "<b>Spam</b>" })
		).toBe(false);
		expect(
			accepts(visibilityInputSchema, {
				hidden: true,
				reason: "x".repeat(MAX_MODERATION_REASON + 1),
			})
		).toBe(false);
		expect(accepts(visibilityInputSchema, { hidden: "yes" })).toBe(false);
		expect(accepts(visibilityInputSchema, { reason: "Spam" })).toBe(false);
		expect(accepts(visibilityInputSchema, { hidden: true, hiddenBy: ID })).toBe(
			false
		);
	});

	test("a moderator's delete needs a plain reason", () => {
		expect(moderatorDeleteInputSchema.parse({ reason: " Scam link " })).toEqual(
			{
				reason: "Scam link",
			}
		);
		expect(accepts(moderatorDeleteInputSchema, {})).toBe(false);
		expect(accepts(moderatorDeleteInputSchema, { reason: "  " })).toBe(false);
		expect(
			accepts(moderatorDeleteInputSchema, { reason: "<script>x</script>" })
		).toBe(false);
		expect(
			accepts(moderatorDeleteInputSchema, {
				reason: "x".repeat(MAX_MODERATION_REASON + 1),
			})
		).toBe(false);
		expect(
			accepts(moderatorDeleteInputSchema, { reason: "Spam", userId: ID })
		).toBe(false);
	});
});

describe("request schemas take only their own fields", () => {
	const listing = {
		haves: ["1001"],
		tradeOfferUrl: LINK,
		wants: [{ kind: "currency", price: { keys: 1, scrap: 0 } }],
	};
	const buy = {
		intent: "buy",
		price: { keys: 10, scrap: 0 },
		spec: { defindex: 378 },
	};
	const sell = {
		assetId: "1001",
		intent: "sell",
		price: { keys: 10, scrap: 0 },
	};

	test("the bodies themselves are accepted", () => {
		expect(accepts(listingInputSchema, listing)).toBe(true);
		expect(accepts(classifiedInputSchema, buy)).toBe(true);
		expect(accepts(classifiedInputSchema, sell)).toBe(true);
		expect(accepts(commentInputSchema, { body: "2 keys?" })).toBe(true);
		expect(accepts(bookmarkInputSchema, { bookmarked: true })).toBe(true);
		expect(accepts(bookmarkImportSchema, { ids: [ID] })).toBe(true);
	});

	test.each([
		"ownerId",
		"userId",
		"ownerSteamId",
		"steamId",
		"usd",
		"cents",
		"price",
		"hidden",
		"status",
	])("a listing with %p is refused", (field) => {
		expect(accepts(listingInputSchema, { ...listing, [field]: ID })).toBe(
			false
		);
		expect(accepts(listingUpdateSchema, { note: "x", [field]: ID })).toBe(
			false
		);
	});

	test.each(["ownerId", "userId", "steamId", "usd", "cents", "hidden", "item"])(
		"an order with %p is refused",
		(field) => {
			expect(accepts(classifiedInputSchema, { ...buy, [field]: ID })).toBe(
				false
			);
			expect(accepts(classifiedInputSchema, { ...sell, [field]: ID })).toBe(
				false
			);
			expect(accepts(classifiedUpdateSchema, { note: "x", [field]: ID })).toBe(
				false
			);
		}
	);

	test("a sell order names no spec and a buy order no asset", () => {
		expect(
			accepts(classifiedInputSchema, { ...sell, spec: { defindex: 378 } })
		).toBe(false);
		expect(accepts(classifiedInputSchema, { ...buy, assetId: "1001" })).toBe(
			false
		);
		expect(accepts(classifiedUpdateSchema, { intent: "sell" })).toBe(false);
	});

	test("wants and prices inside a body are strict too", () => {
		const withWant = (want: unknown) => ({ ...listing, wants: [want] });
		expect(
			accepts(
				listingInputSchema,
				withWant({ kind: "currency", price: { keys: 0, scrap: 0, usd: 20 } })
			)
		).toBe(false);
		expect(
			accepts(
				listingInputSchema,
				withWant({ kind: "currency", price: { keys: 1, scrap: 0 }, usd: 20 })
			)
		).toBe(false);
		expect(
			accepts(listingInputSchema, withWant({ kind: "cash", amount: 20 }))
		).toBe(false);
		expect(
			accepts(
				listingInputSchema,
				withWant({ kind: "item", spec: { defindex: 378, price: 5 } })
			)
		).toBe(false);
		expect(
			accepts(classifiedInputSchema, {
				...buy,
				price: { cents: 500, keys: 1, scrap: 0 },
			})
		).toBe(false);
	});

	test("the texts inside a body are trade texts", () => {
		const offers = (text: string) => ({
			...listing,
			wants: [{ kind: "offers", text }],
		});
		expect(accepts(listingInputSchema, offers("any craft hat"))).toBe(true);
		expect(accepts(listingInputSchema, offers("paypal only"))).toBe(false);
		expect(accepts(listingInputSchema, offers("<b>offers</b>"))).toBe(false);
		expect(accepts(listingInputSchema, offers(""))).toBe(false);
		expect(
			accepts(listingInputSchema, offers("x".repeat(MAX_OFFERS_TEXT + 1)))
		).toBe(false);
		expect(accepts(listingInputSchema, { ...listing, note: "<u>hi</u>" })).toBe(
			false
		);
		expect(accepts(classifiedInputSchema, { ...buy, note: "or 15 usd" })).toBe(
			false
		);
		expect(accepts(classifiedInputSchema, { ...buy, note: "<u>hi</u>" })).toBe(
			false
		);
	});

	test("a comment is one plain body", () => {
		expect(commentInputSchema.parse({ body: "  2 keys?  " })).toEqual({
			body: "2 keys?",
		});
		expect(accepts(commentInputSchema, { body: " " })).toBe(false);
		expect(
			accepts(commentInputSchema, { body: "x".repeat(MAX_COMMENT_LENGTH) })
		).toBe(true);
		expect(
			accepts(commentInputSchema, { body: "x".repeat(MAX_COMMENT_LENGTH + 1) })
		).toBe(false);
		expect(accepts(commentInputSchema, { body: "<b>2 keys</b>" })).toBe(false);
		expect(accepts(commentInputSchema, { body: "add me, I pay cash" })).toBe(
			false
		);
		for (const field of ["authorId", "userId", "postId", "byOwner", "hidden"]) {
			expect(accepts(commentInputSchema, { body: "hi", [field]: ID })).toBe(
				false
			);
		}
	});

	test("a bookmark is one boolean, an import a list of ids", () => {
		expect(accepts(bookmarkInputSchema, { bookmarked: "true" })).toBe(false);
		expect(accepts(bookmarkInputSchema, {})).toBe(false);
		expect(accepts(bookmarkInputSchema, { bookmarked: true, userId: ID })).toBe(
			false
		);
		expect(accepts(bookmarkImportSchema, { ids: [] })).toBe(false);
		expect(accepts(bookmarkImportSchema, { ids: ["nope"] })).toBe(false);
		expect(accepts(bookmarkImportSchema, { ids: [ID], userId: ID })).toBe(
			false
		);
	});
});
