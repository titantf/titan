// HTTP checks of the art jigsaws (#301): the page's numbers, and that a finish
// takes one of each piece, gives one artwork and pays its XP once, however
// often and however fast the button is pressed.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/inventory-art.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import {
	ART_FINISH_XP,
	ART_PIECE_NUMBERS,
	ARTWORKS,
	type ArtFinishResult,
	type ArtState,
	type Artwork,
	pieceLegacyId,
} from "@hype/contracts/art-pieces";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	ArtFinishModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
const { auth } = await import("../services");
const { ensureArtItems } = await import("../services/inventory/art-items");
const { invalidateStoreCatalog } = await import(
	"../services/inventory/catalog-cache"
);
const { grantItems } = await import("../services/inventory/items");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const [ART] = ARTWORKS as [Artwork];
const FINISH = `/api/inventory/art/${ART.id}/finish`;

interface User {
	cookie: string;
	steamId: string;
	userId: string;
}

let n = 76_561_198_358_700_000n;

/** A signed-in player with a profile. */
async function makeUser(): Promise<User> {
	n += 1n;
	const steamId = String(n);
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `painter-${steamId.slice(-5)}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `Painter ${steamId.slice(-5)}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		steamId,
		userId: user.id,
	};
}

async function call(user: User | null, path: string, body?: object) {
	const res = await app.request(path, {
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(body ? { "idempotency-key": randomUUID() } : {}),
			...(user ? { cookie: user.cookie } : {}),
		},
		...(body ? { body: JSON.stringify(body), method: "POST" } : {}),
	});
	const text = await res.text();
	return { json: text ? JSON.parse(text) : null, status: res.status };
}

const itemId = async (legacyId: number) => {
	const def = await StoreItemModel.findOne({ legacyId }).lean();
	if (!def) {
		throw new Error(`no item ${legacyId}`);
	}
	return def._id;
};

/** `copies` of piece `number` for the player. */
const give = async (user: User, number: number, copies = 1) =>
	await grantItems(
		user,
		await itemId(pieceLegacyId(ART, number)),
		copies,
		undefined,
		{ cause: { origin: "drop" } }
	);

const giveSet = async (user: User, copies = 1) => {
	for (const number of ART_PIECE_NUMBERS) {
		// biome-ignore lint/performance/noAwaitInLoops: one grant at a time
		await give(user, number, copies);
	}
};

/** The player's framed artworks. */
const artworkOf = async (user: User) =>
	await InventoryItemModel.find({
		itemId: await itemId(ART.legacyId),
		userId: user.userId,
	}).lean();

const finishedCopies = async (user: User) =>
	await InventoryItemModel.countDocuments({
		itemId: await itemId(ART.legacyId),
		userId: user.userId,
	});

const scoreOf = async (user: User) =>
	(await ProfileModel.findOne({ userId: user.userId }).lean())?.score ?? 0;

const copiesOf = (state: { pieces: { copies: number }[] } | undefined) =>
	state?.pieces.map(({ copies }) => copies);

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
	await ensureArtItems();
	invalidateStoreCatalog();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("the art page", () => {
	test("counts the pieces of the signed-in player", async () => {
		expect((await call(null, "/api/inventory/art")).status).toBe(401);
		const ann = await makeUser();
		await give(ann, 2, 3);
		const [kept] = await give(ann, 5);
		await InventoryItemModel.updateOne(
			{ _id: kept },
			{ $set: { favourite: true } }
		);
		const { json, status } = await call(ann, "/api/inventory/art");
		expect(status).toBe(200);
		const state = json as ArtState;
		expect(state.artworks.map(({ id }) => id)).toEqual(
			ARTWORKS.map(({ id }) => id)
		);
		expect(copiesOf(state.artworks[0])).toEqual([0, 3, 0, 0, 1, 0, 0, 0, 0]);
		expect(state.artworks[0]?.pieces[4]).toEqual({
			copies: 1,
			free: 0,
			number: 5,
		});
		expect(copiesOf(state.artworks[1])).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
	});
});

describe("the catalog's art items", () => {
	test("a changed text reaches an item that is already there, once", async () => {
		const legacyId = pieceLegacyId(ART, 1);
		const before = await StoreItemModel.findOne({ legacyId }).lean();
		expect(before?.description).toContain(ART.credit);
		await StoreItemModel.updateOne(
			{ legacyId },
			{ $set: { description: "an old credit", price: 5 } }
		);
		expect(await ensureArtItems()).toBe(1);
		expect(await ensureArtItems()).toBe(0);
		const after = await StoreItemModel.findOne({ legacyId }).lean();
		expect(after?._id).toEqual(before?._id);
		expect(after?.description).toBe(before?.description);
		expect(after?.quality).toBe(before?.quality);
		expect(after?.price).toBe(5);
	});
});

describe("finishing an artwork", () => {
	test("takes one of each piece, keeps the spares and pays XP once", async () => {
		const ann = await makeUser();
		await giveSet(ann, 2);
		await give(ann, 3);
		const first = await call(ann, FINISH, { finished: 0 });
		expect(first.status).toBe(200);
		expect(first.json).toMatchObject({
			finished: 1,
			repeated: false,
			xp: ART_FINISH_XP,
		});
		expect(copiesOf(first.json as ArtFinishResult)).toEqual([
			1, 1, 2, 1, 1, 1, 1, 1, 1,
		]);
		expect(await finishedCopies(ann)).toBe(1);
		expect(await scoreOf(ann)).toBe(ART_FINISH_XP);
		const { item } = first.json as ArtFinishResult;
		expect(item).toEqual({
			copyId: String((await artworkOf(ann))[0]?._id),
			itemId: String(await itemId(ART.legacyId)),
		});

		// A second one, on purpose: another artwork, no more XP.
		const second = await call(ann, FINISH, { finished: 1 });
		expect(second.json).toMatchObject({ finished: 2, repeated: false, xp: 0 });
		expect(copiesOf(second.json as ArtFinishResult)).toEqual([
			0, 0, 1, 0, 0, 0, 0, 0, 0,
		]);
		expect(await finishedCopies(ann)).toBe(2);
		// Its answer names the new one, not the one from before (#2058).
		const made = (second.json as ArtFinishResult).item.copyId;
		expect((await artworkOf(ann)).map(({ _id }) => String(_id))).toContain(
			made as string
		);
		expect(made).not.toBe(item.copyId);
		expect(await scoreOf(ann)).toBe(ART_FINISH_XP);
	});

	test("a press that comes twice makes one, also at the same moment", async () => {
		const ann = await makeUser();
		await giveSet(ann, 3);
		const presses = await Promise.all(
			[1, 2, 3].map(() => call(ann, FINISH, { finished: 0 }))
		);
		expect(presses.map(({ status }) => status)).toEqual([200, 200, 200]);
		expect(
			presses.filter(({ json }) => (json as ArtFinishResult).repeated)
		).toHaveLength(2);
		const late = await call(ann, FINISH, { finished: 0 });
		expect(late.json).toMatchObject({ finished: 1, repeated: true, xp: 0 });
		expect(copiesOf(late.json as ArtFinishResult)).toEqual(
			ART_PIECE_NUMBERS.map(() => 2)
		);
		expect(await finishedCopies(ann)).toBe(1);
		expect(await scoreOf(ann)).toBe(ART_FINISH_XP);
		// Every answer names the one artwork, until it has left the player.
		const [made] = await artworkOf(ann);
		for (const { json } of [...presses, late]) {
			expect((json as ArtFinishResult).item.copyId).toBe(String(made?._id));
		}
		await InventoryItemModel.deleteOne({ _id: made?._id });
		const gone = await call(ann, FINISH, { finished: 0 });
		expect((gone.json as ArtFinishResult).item.copyId).toBeNull();
	});

	test("takes nothing when a piece is missing or a favourite", async () => {
		const ann = await makeUser();
		await giveSet(ann);
		const piece = await itemId(pieceLegacyId(ART, 9));
		await InventoryItemModel.updateOne(
			{ itemId: piece, userId: ann.userId },
			{ $set: { favourite: true } }
		);
		const kept = await call(ann, FINISH, { finished: 0 });
		expect(kept.status).toBe(409);
		expect(kept.json.error.code).toBe("ART_PIECES_MISSING");
		expect(
			await InventoryItemModel.countDocuments({ userId: ann.userId })
		).toBe(9);
		expect(await ArtFinishModel.countDocuments({})).toBe(0);
		expect(await scoreOf(ann)).toBe(0);
		expect(
			(await call(ann, "/api/inventory/art/nothing/finish", { finished: 0 }))
				.status
		).toBe(404);
	});
});
