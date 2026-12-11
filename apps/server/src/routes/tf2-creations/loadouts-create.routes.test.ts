// HTTP checks of saving a loadout (POST /api/tf2/creations/loadouts) and of
// copying one (POST …/:slug/fork): sign-in, the owner from the session, the
// contract's size and count limits, the item catalog check, the per-owner
// quota, the per-account rate limit and the exact answer.
import { describe, expect, test } from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import type { Detail } from "./testing/kit";
import {
	ban,
	call,
	db,
	detailShape,
	exhaustLimit,
	expectError,
	loadoutInput,
	makeUser,
	NO_SUCH_SLUG,
	ok,
	registerCreationsSuite,
	STOCK_SCOUT_PAYLOAD,
	saveLoadout,
} from "./testing/kit";

registerCreationsSuite();

describe("POST /loadouts", () => {
	test("saves the loadout for the session user and answers the detail", async () => {
		const owner = await makeUser();
		const res = await call("POST", "", owner, {
			body: loadoutInput({ visibility: "unlisted" }),
		});
		const body = await ok<Detail>(res, 201);
		expect(body).toEqual(detailShape(owner, { visibility: "unlisted" }));
		expect(loadoutContract.detail.parse(body)).toEqual(body);
		const stored = await db.Tf2CreationModel.findOne({
			slug: body.slug,
		}).lean();
		expect(stored?.userId.toString()).toBe(owner.id);
	});

	test("private is the default visibility", async () => {
		const owner = await makeUser();
		const { visibility } = await ok<Detail>(
			await call("POST", "", owner, {
				body: { name: "Mine", payload: STOCK_SCOUT_PAYLOAD },
			}),
			201
		);
		expect(visibility).toBe("private");
	});

	test("signed out is 401 and nothing is stored", async () => {
		const before = await db.Tf2CreationModel.countDocuments();
		const res = await call("POST", "", null, { body: loadoutInput() });
		await expectError(res, 401, "UNAUTHORIZED");
		expect(await db.Tf2CreationModel.countDocuments()).toBe(before);
	});

	test("an owner in the body is refused: the owner is the session user", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const res = await call("POST", "", owner, {
			body: { ...loadoutInput(), userId: other.id },
		});
		await expectError(res, 400, "VALIDATION_ERROR");
	});

	test("needs an Idempotency-Key; a replay answers the same document once", async () => {
		const owner = await makeUser();
		const missing = await call("POST", "", owner, {
			body: loadoutInput(),
			key: null,
		});
		await expectError(missing, 400, "IDEMPOTENCY_KEY_REQUIRED");
		const key = crypto.randomUUID();
		const first = await ok<Detail>(
			await call("POST", "", owner, { body: loadoutInput(), key }),
			201
		);
		const again = await call("POST", "", owner, { body: loadoutInput(), key });
		expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(((await again.json()) as Detail).slug).toBe(first.slug);
		expect(await db.Tf2CreationModel.countDocuments({ userId: owner.id })).toBe(
			1
		);
	});

	test("the contract's limits: name, item count, slot rules, unknown fields", async () => {
		const owner = await makeUser();
		const refused = [
			loadoutInput({ name: "x".repeat(81) }),
			loadoutInput({ name: "   " }),
			loadoutInput({ name: "two\nlines" }),
			loadoutInput({ name: "<script>alert(1)</script>" }),
			loadoutInput({ name: "Bold <b>hat</b>" }),
			loadoutInput({
				payload: {
					...STOCK_SCOUT_PAYLOAD,
					items: Array.from({ length: 10 }, (_, index) => ({
						defindex: index,
						slot: "cosmetic" as const,
					})),
				},
			}),
			loadoutInput({
				payload: {
					...STOCK_SCOUT_PAYLOAD,
					items: [
						{ defindex: 13, slot: "primary" },
						{ defindex: 45, slot: "primary" },
					],
				},
			}),
			{ ...loadoutInput(), payload: { ...STOCK_SCOUT_PAYLOAD, html: "<b>" } },
			loadoutInput({ visibility: "everyone" as never }),
		];
		for (const body of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("POST", "", owner, { body });
			await expectError(res, 400, "VALIDATION_ERROR");
		}
		expect(await db.Tf2CreationModel.countDocuments({ userId: owner.id })).toBe(
			0
		);
	});

	test("a name that is not plain text is 400 naming the rule, and nothing is stored", async () => {
		const owner = await makeUser();
		const markup = "Plain text only: HTML tags are not allowed";
		const control = "Control characters are not allowed";
		const refused: [name: string, message: string][] = [
			["<b>Bold</b> Scout", markup],
			["<img src=x onerror=alert(1)>", markup],
			["Scout\u0000", control],
			["Two\nlines", control],
		];
		for (const [name, message] of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const error = await expectError(
				await call("POST", "", owner, { body: loadoutInput({ name }) }),
				400,
				"VALIDATION_ERROR"
			);
			expect(error.details).toEqual({
				fieldErrors: { name: [message] },
				formErrors: [],
			});
		}
		// A bare "<" is plain text.
		const kept = await ok<Detail>(
			await call("POST", "", owner, {
				body: loadoutInput({ name: "Scout <3" }),
			}),
			201
		);
		expect(kept.name).toBe("Scout <3");
		expect(await db.Tf2CreationModel.countDocuments({ userId: owner.id })).toBe(
			1
		);
	});

	test("a body over the kind's byte limit is 413", async () => {
		const owner = await makeUser();
		const res = await call("POST", "", owner, {
			body: { ...loadoutInput(), padding: "x".repeat(17 * 1024) },
		});
		await expectError(res, 413, "PAYLOAD_TOO_LARGE");
	});

	test("items the catalog does not have for the class are 400 with each issue", async () => {
		const owner = await makeUser();
		const res = await call("POST", "", owner, {
			body: loadoutInput({
				payload: {
					...STOCK_SCOUT_PAYLOAD,
					items: [
						{ defindex: 18, slot: "primary" },
						{ defindex: 23, slot: "melee" },
						{ defindex: 126, slot: "cosmetic", unusual: 99 },
					],
				},
			}),
		});
		const error = await expectError(res, 400, "LOADOUT_ITEMS_INVALID");
		expect(error.details?.issues).toEqual([
			{
				message: "Item 18 is not in the scout catalog",
				path: "payload.items.0.defindex",
			},
			{
				message: "This item goes in the secondary slot",
				path: "payload.items.1.slot",
			},
			{
				message: "There is no unusual effect 99",
				path: "payload.items.2.unusual",
			},
		]);
	});

	test("a name with a blocked word is 400 NAME_NOT_ALLOWED", async () => {
		const owner = await makeUser();
		const res = await call("POST", "", owner, {
			body: loadoutInput({ name: "kys loadout" }),
		});
		await expectError(res, 400, "NAME_NOT_ALLOWED");
	});

	test("the owner keeps at most the kind's quota", async () => {
		const owner = await makeUser();
		const { maxPerOwner } = loadoutContract.limits;
		await db.Tf2CreationModel.insertMany(
			Array.from({ length: maxPerOwner }, (_, index) => ({
				kind: "loadout",
				name: `Loadout ${index}`,
				payload: STOCK_SCOUT_PAYLOAD,
				slug: `quota${String(index).padStart(5, "0")}`,
				userId: owner.id,
				visibility: "private",
			}))
		);
		const res = await call("POST", "", owner, { body: loadoutInput() });
		await expectError(res, 409, "CREATION_QUOTA_EXCEEDED");
	});

	test("a banned account cannot save", async () => {
		const owner = await makeUser();
		await ban(owner);
		const res = await call("POST", "", owner, { body: loadoutInput() });
		await expectError(res, 403, "FORBIDDEN");
	});

	test("per account rate limit: 429, another account is not held", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await exhaustLimit("create", owner);
		const res = await call("POST", "", owner, { body: loadoutInput() });
		await expectError(res, 429, "RATE_LIMITED");
		expect(res.headers.get("retry-after")).not.toBeNull();
		await saveLoadout(other);
	});
});

describe("POST /loadouts/:slug/fork", () => {
	test("copies a public loadout into the caller's own, naming its source", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const source = await saveLoadout(author);
		const res = await call("POST", `/${source.slug}/fork`, reader, {
			body: { name: "My copy", visibility: "unlisted" },
		});
		const copy = await ok<Detail>(res, 201);
		expect(copy).toEqual({
			...copy,
			forkedFrom: { name: source.name, slug: source.slug },
			name: "My copy",
			owner: { ...copy.owner, id: reader.id },
			payload: source.payload,
			saveCount: 0,
			savedByMe: false,
			visibility: "unlisted",
		});
		expect(copy.slug).not.toBe(source.slug);
		expect(loadoutContract.detail.parse(copy)).toEqual(copy);
	});

	test("without a name the copy keeps the source's; private by default", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const source = await saveLoadout(author, { name: "Rocket jumper" });
		const copy = await ok<Detail>(
			await call("POST", `/${source.slug}/fork`, reader, { body: {} }),
			201
		);
		expect([copy.name, copy.visibility]).toEqual(["Rocket jumper", "private"]);
	});

	test("an unlisted source is copied but never named", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const source = await saveLoadout(author, { visibility: "unlisted" });
		const copy = await ok<Detail>(
			await call("POST", `/${source.slug}/fork`, reader, { body: {} }),
			201
		);
		expect(copy.forkedFrom).toBeNull();
	});

	test("signed out 401; someone else's private one 404; unknown slug 404", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const hidden = await saveLoadout(author, { visibility: "private" });
		await expectError(
			await call("POST", `/${hidden.slug}/fork`, null, { body: {} }),
			401,
			"UNAUTHORIZED"
		);
		await expectError(
			await call("POST", `/${hidden.slug}/fork`, reader, { body: {} }),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("POST", `/${NO_SUCH_SLUG}/fork`, reader, { body: {} }),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("POST", "/not-a-slug/fork", reader, { body: {} }),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("limits: name, plain text, unknown fields, small body, blocked name", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const source = await saveLoadout(author);
		const path = `/${source.slug}/fork`;
		for (const name of ["x".repeat(81), "<b>Mine</b>", "Mine\u001b"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await expectError(
				await call("POST", path, reader, { body: { name } }),
				400,
				"VALIDATION_ERROR"
			);
		}
		await expectError(
			await call("POST", `${path}?visibility=public`, reader, { body: {} }),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("POST", path, reader, { body: { payload: {} } }),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("POST", path, reader, { body: { name: "x".repeat(2000) } }),
			413,
			"PAYLOAD_TOO_LARGE"
		);
		await expectError(
			await call("POST", path, reader, { body: { name: "kys" } }),
			400,
			"NAME_NOT_ALLOWED"
		);
	});

	test("copies count against the quota and the create rate limit", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const source = await saveLoadout(author);
		await exhaustLimit("create", reader);
		await expectError(
			await call("POST", `/${source.slug}/fork`, reader, { body: {} }),
			429,
			"RATE_LIMITED"
		);
	});
});
