// Trade listings over HTTP (/api/tf2/trading/listings): the public board,
// posting from one's own backpack and editing one's own listing. The routes
// every post shares (close, bump, comments...) are in posts-*.routes.test.ts.
import { describe, expect, test } from "bun:test";
import type { Listing, ListingPage } from "@hype/contracts/tf2-trading/listing";
import {
	listingPageSchema,
	listingSchema,
	MAX_LISTING_HAVES,
	MAX_LISTING_WANTS,
	MAX_LIVE_LISTINGS,
} from "@hype/contracts/tf2-trading/listing";
import { MAX_NOTE_LENGTH } from "@hype/contracts/tf2-trading/posts";
import type { SessionUser } from "./testing/kit";
import {
	board,
	call,
	DEFINDEX,
	db,
	exhaustLimit,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	listingInput,
	makeUser,
	makeUserWithoutSteam,
	nextAssetId,
	offerLink,
	ok,
	postListing,
	registerOutpostSuite,
	resetLimit,
	scattergun,
	setHidden,
} from "./testing/kit";

registerOutpostSuite();

const ids = (page: ListingPage) => page.items.map((item) => item.id);

/** Puts fresh Scattergun assets into the owner's backpack; returns their ids. */
function stock(owner: SessionUser, count = 1): string[] {
	const assetIds = Array.from({ length: count }, nextAssetId);
	board.setBackpack(
		owner.steamId,
		assetIds.map((id) => scattergun(id))
	);
	return assetIds;
}

const createListing = (owner: SessionUser, body: unknown) =>
	call("POST", "/listings", owner, { body });

describe("GET /listings", () => {
	test("public: live, visible listings of the board, latest bump first", async () => {
		const owner = await makeUser();
		const moderator = await makeUser("mod");
		const first = await postListing(owner);
		const second = await postListing(owner);
		const hidden = await postListing(owner);
		await setHidden(moderator, "posts", hidden.id);
		const closed = await postListing(owner);
		await ok(await call("POST", `/listings/${closed.id}/close`, owner));

		const res = await call("GET", `/listings?ownerId=${owner.id}`);
		const page = expectShape(listingPageSchema, await ok<ListingPage>(res));
		expect(ids(page)).toEqual([second.id, first.id]);
		expect(page.nextCursor).toBeNull();

		const finished = await ok<ListingPage>(
			await call("GET", `/listings?ownerId=${owner.id}&state=closed`)
		);
		expect(ids(finished)).toEqual([closed.id]);
	});

	test("pages on with the cursor without overlap", async () => {
		const owner = await makeUser();
		const a = await postListing(owner);
		const b = await postListing(owner);
		const c = await postListing(owner);
		const one = await ok<ListingPage>(
			await call("GET", `/listings?ownerId=${owner.id}&limit=2`)
		);
		expect(ids(one)).toEqual([c.id, b.id]);
		expect(one.nextCursor).toEqual(expect.any(String));
		const two = await ok<ListingPage>(
			await call(
				"GET",
				`/listings?ownerId=${owner.id}&limit=2&cursor=${encodeURIComponent(one.nextCursor ?? "")}`
			)
		);
		expect(ids(two)).toEqual([a.id]);
		expect(two.nextCursor).toBeNull();
	});

	test("searches the haves by name, and the wants with side=want", async () => {
		const owner = await makeUser();
		const offersScattergun = await postListing(owner);
		const [assetId = ""] = stock(owner);
		const wantsCaptain = await ok<Listing>(
			await createListing(
				owner,
				listingInput(owner, [assetId], {
					wants: [{ kind: "item", spec: { defindex: DEFINDEX.teamCaptain } }],
				})
			),
			201
		);
		const byName = await ok<ListingPage>(
			await call("GET", `/listings?ownerId=${owner.id}&q=scattergun`)
		);
		expect(ids(byName)).toEqual([wantsCaptain.id, offersScattergun.id]);

		const wanting = await ok<ListingPage>(
			await call(
				"GET",
				`/listings?ownerId=${owner.id}&side=want&defindex=${DEFINDEX.teamCaptain}`
			)
		);
		expect(ids(wanting)).toEqual([wantsCaptain.id]);

		const nothing = await ok<ListingPage>(
			await call("GET", `/listings?ownerId=${owner.id}&q=rocket`)
		);
		expect(nothing.items).toEqual([]);
	});

	test("400 on a query outside the contract", async () => {
		for (const query of ["limit=51", "side=up", "ownerId=nope", "usd=5"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/listings?${query}`),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("read", (user, ip) =>
			call("GET", "/listings", user, { ip })
		);
	});
});

describe("POST /listings", () => {
	test("401 signed out", async () => {
		const owner = await makeUser();
		await expectError(
			await call("POST", "/listings", null, {
				body: listingInput(owner, stock(owner)),
			}),
			401,
			"UNAUTHORIZED"
		);
	});

	test("403 without a linked Steam account", async () => {
		const owner = await makeUser();
		const noSteam = await makeUserWithoutSteam();
		await expectError(
			await createListing(noSteam, listingInput(owner, stock(owner))),
			403,
			"STEAM_ACCOUNT_REQUIRED"
		);
	});

	test("201: the caller's own items for keys and metal, exact shape", async () => {
		const owner = await makeUser();
		const [assetId = ""] = stock(owner);
		const res = await createListing(
			owner,
			listingInput(owner, [assetId], {
				note: "Clean Scattergun, under < 2 keys & no low balls",
				wants: [
					{ kind: "currency", price: { keys: 1, scrap: 12 } },
					{ kind: "item", spec: { defindex: DEFINDEX.teamCaptain } },
					{ kind: "offers", text: "any craft hat" },
				],
			})
		);
		const listing = expectShape(listingSchema, await ok<Listing>(res, 201));
		expect(listing).toEqual({
			bumpedAt: listing.createdAt,
			closedAt: null,
			commentCount: 0,
			createdAt: expect.any(String),
			haves: [scattergun(assetId)],
			hidden: false,
			hiddenReason: null,
			id: expect.any(String),
			// Plain text, answered as written (screens print it as text).
			note: "Clean Scattergun, under < 2 keys & no low balls",
			owner: {
				id: owner.id,
				image: null,
				name: owner.name,
				steamId: owner.steamId,
			},
			status: "open",
			tradeOfferUrl: offerLink(owner.steamId),
			wants: [
				{ kind: "currency", price: { keys: 1, scrap: 12 } },
				{
					item: {
						classes: expect.any(Array),
						iconUrl: expect.any(String),
						name: "The Team Captain",
						spec: { defindex: DEFINDEX.teamCaptain },
					},
					kind: "item",
				},
				{ kind: "offers", text: "any craft hat" },
			],
		});
	});

	test("the owner is the session user; a client cannot name one", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await expectError(
			await createListing(
				owner,
				listingInput(owner, stock(owner), { ownerId: other.id })
			),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("400 on the contract's caps and on anything but keys and metal", async () => {
		const owner = await makeUser();
		const assets = stock(owner, MAX_LISTING_HAVES + 1);
		const [one = ""] = assets;
		const bodies: unknown[] = [
			listingInput(owner, assets),
			listingInput(owner, [one, one]),
			listingInput(owner, []),
			listingInput(owner, [one], {
				wants: Array.from({ length: MAX_LISTING_WANTS + 1 }, () => ({
					kind: "offers",
					text: "offers",
				})),
			}),
			listingInput(owner, [one], { note: "x".repeat(MAX_NOTE_LENGTH + 1) }),
			listingInput(owner, [one], {
				wants: [{ kind: "currency", price: { keys: 0, scrap: 0, usd: 20 } }],
			}),
			listingInput(owner, [one], {
				wants: [{ kind: "currency", price: { keys: 0, scrap: 0 } }],
			}),
			listingInput(owner, [one], {
				wants: [{ kind: "offers", text: "paypal only" }],
			}),
			listingInput(owner, [one], { note: "or $20 if you prefer" }),
			listingInput(owner, [one], { note: "will add titan credits" }),
			listingInput(owner, [one], { note: "Clean <b>Scattergun</b>" }),
			listingInput(owner, [one], {
				wants: [{ kind: "offers", text: "<script>alert(1)</script>" }],
			}),
		];
		for (const body of bodies) {
			// A refused body still counts against the hourly create limit (the
			// limit runs before validation, so probing costs the same): start the
			// window over, as there are more bodies than one hour allows.
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await resetLimit("listingCreate", owner);
			await expectError(
				await createListing(owner, body),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("400 for another account's trade link and an item the catalog lacks", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const [assetId = ""] = stock(owner);
		const stolen = await expectError(
			await createListing(
				owner,
				listingInput(owner, [assetId], {
					tradeOfferUrl: offerLink(other.steamId),
				})
			),
			400,
			"VALIDATION_ERROR"
		);
		expect(stolen.details?.issues?.[0]?.path).toBe("tradeOfferUrl");
		await expectError(
			await createListing(
				owner,
				listingInput(owner, [assetId], {
					wants: [{ kind: "item", spec: { defindex: 424_242 } }],
				})
			),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("409 for an item not in the caller's backpack or not tradable", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const theirs = stock(other);
		await expectError(
			await createListing(owner, listingInput(owner, theirs)),
			409,
			"ITEM_UNAVAILABLE"
		);
		const untradable = nextAssetId();
		board.setBackpack(owner.steamId, [
			scattergun(untradable, { tradable: false }),
		]);
		await expectError(
			await createListing(owner, listingInput(owner, [untradable])),
			409,
			"ITEM_UNAVAILABLE"
		);
	});

	test("409 for an item already in another live listing of the caller", async () => {
		const owner = await makeUser();
		const assets = stock(owner);
		await ok(await createListing(owner, listingInput(owner, assets)), 201);
		await expectError(
			await createListing(owner, listingInput(owner, assets)),
			409,
			"ASSET_ALREADY_LISTED"
		);
	});

	test("409 LIMIT_REACHED at the live listing cap", async () => {
		const owner = await makeUser();
		const template = await postListing(owner);
		const stored = await db.Tf2ListingModel.findById(template.id).lean();
		const { _id, ...fields } = stored as NonNullable<typeof stored>;
		await db.Tf2ListingModel.insertMany(
			Array.from({ length: MAX_LIVE_LISTINGS - 1 }, () => ({
				...fields,
				haves: fields.haves.map((have) => ({
					...have,
					assetId: nextAssetId(),
				})),
			}))
		);
		await expectError(
			await createListing(owner, listingInput(owner, stock(owner))),
			409,
			"LIMIT_REACHED"
		);
	});

	test("429 past the caller's hourly listing limit", async () => {
		const owner = await makeUser();
		await exhaustLimit("listingCreate", owner);
		await expectError(
			await createListing(owner, listingInput(owner, stock(owner))),
			429,
			"RATE_LIMITED"
		);
	});
});

describe("PATCH /listings/:id", () => {
	const edit = (user: SessionUser | null, id: string, body: unknown) =>
		call("PATCH", `/listings/${id}`, user, { body });

	test("200: the caller's live listing, edited without a bump, exact shape", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		board.advance(60_000);
		const res = await edit(owner, listing.id, {
			note: "Price lowered",
			wants: [{ kind: "currency", price: { keys: 0, scrap: 27 } }],
		});
		const updated = expectShape(listingSchema, await ok<Listing>(res));
		expect(updated).toEqual({
			...listing,
			note: "Price lowered",
			wants: [{ kind: "currency", price: { keys: 0, scrap: 27 } }],
		});
	});

	test("401 signed out, 403 on someone else's, 404 for an unknown id", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const listing = await postListing(owner);
		await expectError(
			await edit(null, listing.id, { note: "mine now" }),
			401,
			"UNAUTHORIZED"
		);
		await expectError(
			await edit(other, listing.id, { note: "mine now" }),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await edit(owner, "0123456789abcdef01234567", { note: "x" }),
			404,
			"NOT_FOUND"
		);
	});

	test("400 on an empty edit, a field outside the contract or money", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		for (const body of [
			{},
			{ ownerId: owner.id },
			{ note: "x".repeat(MAX_NOTE_LENGTH + 1) },
			{ note: "or 15 usd" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await edit(owner, listing.id, body),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("409 when the new haves are not in the caller's backpack", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		await expectError(
			await edit(owner, listing.id, { haves: [nextAssetId()] }),
			409,
			"ITEM_UNAVAILABLE"
		);
	});

	test("409 POST_CLOSED on a closed listing", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		await ok(await call("POST", `/listings/${listing.id}/close`, owner));
		await expectError(
			await edit(owner, listing.id, { note: "again" }),
			409,
			"POST_CLOSED"
		);
	});

	test("429 past the caller's write limit", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		await exhaustLimit("write", owner);
		await expectError(
			await edit(owner, listing.id, { note: "again" }),
			429,
			"RATE_LIMITED"
		);
	});
});
